import {
  type EventBoundary,
  type ReconcilerRoot,
  type Scheduler,
  createMicrotaskScheduler,
  createReconciler,
} from "@reactant/core";
import { type SecurityPolicy, createSecuritySink } from "@reactant/security";
import { registerDevToolsRoot } from "./devtools.ts";
import { createDomHostConfig } from "./dom-host.ts";
import { createDomEventBridge } from "./events.ts";
import { insertStylesheetByPrecedence } from "./resources.ts";

export interface CreateRootOptions {
  readonly securityPolicy?: SecurityPolicy;
  readonly scheduler?: Scheduler;
  readonly identifierPrefix?: string;
  readonly deferHydration?: boolean;
  readonly onHydrated?: (node: unknown) => void;
  readonly onDeleted?: (node: unknown) => void;
  readonly onRecoverableError?: (error: unknown, info?: unknown) => void;
  readonly onCaughtError?: (error: unknown, info?: unknown) => void;
  readonly onUncaughtError?: (error: unknown, info?: unknown) => void;
}

export const version: string = "19.0.0";

export interface DomRoot {
  render(element: unknown): void;
  unmount(): void;
  unstable_scheduleHydration(target: unknown): void;
}

const activeRootsForFlush = new Set<ReconcilerRoot>();

export function flushSync<T>(fn?: () => T): T | undefined {
  const result = fn?.();
  for (const root of activeRootsForFlush) {
    root.flushSync();
  }
  return result;
}

const CONTINUOUS_EVENTS =
  /^(mouse(over|out|enter|leave|move)|pointer(over|out|enter|leave|move)|scroll|wheel|touchmove|drag(over|enter|leave)?)$/;

function isContinuousNativeEvent(win?: Window | null): boolean {
  const evt = ((win ?? globalThis) as { readonly event?: { readonly type?: unknown } }).event;
  return typeof evt?.type === "string" && CONTINUOUS_EVENTS.test(evt.type);
}

function createInternalRoot(
  container: Element | Document,
  options: CreateRootOptions,
  hydrateChildren?: unknown,
  onHydrateError?: (error: unknown, info?: unknown) => void,
  shouldHydrate = false,
): DomRoot {
  const doc: Document =
    container.nodeType === 9
      ? (container as Document)
      : (container.ownerDocument ?? globalThis.document);
  const security = createSecuritySink(options.securityPolicy);
  const scheduler = options.scheduler ?? createMicrotaskScheduler();
  const eventBridge = createDomEventBridge(container);
  const host = createDomHostConfig(doc, security, eventBridge);
  const isContinuous = (): boolean => isContinuousNativeEvent(doc.defaultView);

  const reconciler = createReconciler(host, scheduler, {
    onCaughtError: options.onCaughtError,
    onUncaughtError: options.onUncaughtError,
    onHydrated: options.onHydrated,
    onDeleted: options.onDeleted,
    isContinuousUpdate: isContinuous,
    identifierPrefix: options.identifierPrefix,
    setPendingHydrationHandler: (handler) => eventBridge.setPendingHydrationHandler?.(handler),
    createPortalBoundary(portalContainer: Element, reactParentHost: Element): EventBoundary {
      return eventBridge.registerPortal(portalContainer, reactParentHost);
    },
    mountHeadNode(
      tag: string,
      hostNode: Element,
      props: Readonly<Record<string, unknown>>,
    ): boolean {
      const head = doc.head;
      if (head === null) return false;
      if (
        tag === "link" &&
        props["rel"] === "stylesheet" &&
        typeof props["precedence"] === "string"
      ) {
        insertStylesheetByPrecedence(head, hostNode, props["precedence"]);
        return true;
      }
      if (tag === "title") {
        head.insertBefore(hostNode, head.firstChild);
        return true;
      }
      head.appendChild(hostNode);
      return true;
    },
  });

  const root = reconciler.createRoot(container as Element);
  const devtools = registerDevToolsRoot(container);
  activeRootsForFlush.add(root);
  let cancelHydrate: (() => void) | null = null;
  let queuedExplicit: unknown[] | null = null;
  let queuedContinuous: { readonly target: unknown; readonly replay: () => void } | null = null;

  const domRoot: DomRoot = {
    render(element: unknown): void {
      cancelHydrate?.();
      cancelHydrate = null;
      activeRootsForFlush.add(root);
      const commit = (): void => {
        const t0 = performance.now();
        root.render(element);
        devtools.commit(performance.now() - t0);
      };
      if (isContinuous()) void Promise.resolve().then(commit);
      else commit();
    },
    unmount(): void {
      cancelHydrate?.();
      cancelHydrate = null;
      root.unmount();
      devtools.unmount();
      eventBridge.dispose();
      activeRootsForFlush.delete(root);
    },
    unstable_scheduleHydration(target: unknown): void {
      if (cancelHydrate !== null) {
        if (queuedExplicit === null) queuedExplicit = [target];
        else queuedExplicit.push(target);
      } else {
        root.scheduleHydration(target);
      }
    },
  };

  if (shouldHydrate) {
    const replayForms = (): void => {
      (doc as Document & { $rfr?: (c: Element | Document) => void }).$rfr?.(container);
    };
    if (!options.deferHydration) {
      root.hydrate(hydrateChildren, onHydrateError);
      replayForms();
    } else {
      let task: { cancel(): void } | null = null;
      const cancel = (): void => {
        if (cancelHydrate === null) return;
        cancelHydrate = null;
        task?.cancel();
        task = null;
        eventBridge.setPendingHydrationHandler?.(undefined);
      };
      const run = (target?: unknown, replay?: (() => void) | false): boolean => {
        if (replay !== undefined) {
          if (replay !== false) queuedContinuous = { target, replay };
          return true;
        }
        if (cancelHydrate === null) return false;
        cancel();
        const blocked = root.hydrate(hydrateChildren, onHydrateError, target ?? true);
        replayForms();
        for (const t of queuedExplicit ?? []) root.scheduleHydration(t);
        queuedExplicit = null;
        if (queuedContinuous !== null) {
          const qc = queuedContinuous;
          queuedContinuous = null;
          if (target === undefined) root.scheduleHydration(qc.target, qc.replay);
        }
        return blocked;
      };
      cancelHydrate = cancel;
      eventBridge.setPendingHydrationHandler?.(run);
      task = scheduler.schedule("default", () => run());
    }
  }

  return domRoot;
}

export function createRoot(container: Element, options: CreateRootOptions = {}): DomRoot {
  return createInternalRoot(container, options);
}

function reportServerSuspenseAborts(
  container: Element | Document,
  onRecoverableError: (error: unknown, info?: unknown) => void,
): boolean {
  let reported = false;
  let depth = 0;
  let abortAt = -1;
  const walk = (p: Node): void => {
    for (let n = p.firstChild; n; n = n.nextSibling) {
      const d = n.nodeType === 8 ? n.nodeValue : "";
      if (d === "$!" || d === "$" || d === "$?") {
        if (d === "$!" && abortAt < 0) {
          abortAt = depth;
          const m = (n.nextSibling as Element | null)?.getAttribute?.("data-msg");
          if (m) {
            reported = true;
            onRecoverableError(
              new Error(
                `Switched to client rendering because the server rendering aborted due to:\n\n${m}`,
              ),
            );
          }
        }
        depth += 1;
      } else if (d === "/$" && depth > 0 && --depth === abortAt) abortAt = -1;
      else if (n.nodeType === 1) walk(n);
    }
  };
  walk(container);
  return reported;
}

/**
 * Hydrates an SSR-rendered container into a live interactive `@reactant/dom` root.
 * Adopts existing SSR DOM nodes in place when markup matches, enforces security policies,
 * attaches delegated event listeners, and recovers cleanly on DOM mismatches.
 */
export function hydrateRoot(
  container: Element | Document,
  initialChildren: unknown,
  options: CreateRootOptions = {},
): DomRoot {
  const onRecoverableError = options.onRecoverableError;
  const reportedAbort =
    onRecoverableError !== undefined && reportServerSuspenseAborts(container, onRecoverableError);
  return createInternalRoot(
    container,
    options,
    initialChildren,
    reportedAbort ? undefined : onRecoverableError,
    true,
  );
}

export interface ReactDomClientDefaultExport {
  readonly version: string;
  readonly createRoot: typeof createRoot;
  readonly hydrateRoot: typeof hydrateRoot;
  readonly flushSync: typeof flushSync;
}

const ReactDomClientDefault: ReactDomClientDefaultExport = {
  version,
  createRoot,
  hydrateRoot,
  flushSync,
};

export default ReactDomClientDefault;
