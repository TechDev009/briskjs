import {
  type EventBoundary,
  type Scheduler,
  createMicrotaskScheduler,
  createReconciler,
} from "@graftdom/core";
import { type SecurityPolicy, createSecuritySink } from "@graftdom/security";
import { registerDevToolsRoot } from "./devtools.ts";
import { createDomHostConfig } from "./dom-host.ts";
import { createDomEventBridge } from "./events.ts";
import { insertStylesheetByPrecedence } from "./resources.ts";
import { commitListeners, domRoots } from "./root-registry.ts";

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
  /** Set by `ReactDOM.render`: React 18's legacy roots do not retry a failed render. */
  readonly legacyRoot?: boolean;
}

export const version: string = "19.0.0";

export interface DomRoot {
  render(element: unknown): void;
  unmount(): void;
  unstable_scheduleHydration(target: unknown): void;
}

let inFlushSync = false;
export function flushSync<T>(fn?: () => T): T | undefined {
  const prev = inFlushSync;
  inFlushSync = true;
  try {
    const result = fn?.();
    for (const root of domRoots.values()) {
      root.flushSync();
    }
    return result;
  } finally {
    inFlushSync = prev;
  }
}

const CONTINUOUS_EVENTS =
  /^((mouse|pointer)(over|out|enter|leave|move)|scroll|wheel|touchmove|drag(over|enter|leave)?)$/;

function isContinuousNativeEvent(win?: Window | null): boolean {
  const evt = ((win ?? globalThis) as { readonly event?: { readonly type?: unknown } }).event;
  return typeof evt?.type === "string" && CONTINUOUS_EVENTS.test(evt.type);
}

// React's default: the error reaches `window.onerror` and error trackers, and rendering goes on.
function reportRecoverable(error: unknown): void {
  if (typeof reportError === "function") reportError(error);
  else console.error(error);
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
  const host = createDomHostConfig(doc, security, eventBridge, () => flushSync());
  const isContinuous = (): boolean => isContinuousNativeEvent(doc.defaultView);

  const reconciler = createReconciler(host, scheduler, {
    oc: options.onCaughtError,
    ou: options.onUncaughtError,
    ore: options.onRecoverableError ?? reportRecoverable,
    nr: options.legacyRoot,
    oh: options.onHydrated,
    od: options.onDeleted,
    ic: isContinuous,
    identifierPrefix: options.identifierPrefix,
    sp: (handler) => eventBridge.sp?.(handler),
    cm: () => {
      for (const l of commitListeners) l();
    },
    mp(portalContainer: Element, reactParentHost: Element): EventBoundary {
      return eventBridge.rp(portalContainer, reactParentHost);
    },
    mh(tag: string, hostNode: Element, props: Readonly<Record<string, unknown>>): boolean {
      const head = doc.head;
      if (head === null) return false;
      if (
        tag === "link" &&
        props["rel"] === "stylesheet" &&
        typeof props["precedence"] === "string"
      ) {
        insertStylesheetByPrecedence(head, hostNode, props["precedence"]);
      } else if (tag === "title") {
        head.insertBefore(hostNode, head.firstChild);
      } else {
        head.appendChild(hostNode);
      }
      return true;
    },
  });

  const root = reconciler.createRoot(container as Element);
  const devtools = registerDevToolsRoot(container);
  domRoots.set(container, root);
  let hydrateCtl: ((run?: boolean) => void) | null = null;
  const queuedExplicit: unknown[] = [];
  let queuedContinuous: { readonly t: unknown; readonly r: () => void } | null = null;

  const domRoot: DomRoot = {
    render(element: unknown): void {
      hydrateCtl?.(!inFlushSync);
      const commit = (): void => {
        const t0 = performance.now();
        root.render(element);
        devtools.commit(performance.now() - t0);
      };
      if (isContinuous()) void Promise.resolve().then(commit);
      else commit();
    },
    unmount(): void {
      hydrateCtl?.();
      root.unmount();
      devtools.unmount();
      domRoots.delete(container);
      eventBridge.ds();
    },
    unstable_scheduleHydration(target: unknown): void {
      if (hydrateCtl !== null) queuedExplicit.push(target);
      else root.sh(target);
    },
  };

  if (shouldHydrate) {
    const replayForms = (): void => {
      (doc as Document & { $rfr?: (c: Element | Document) => void }).$rfr?.(container);
    };
    if (options.deferHydration === false) {
      root.hydrate(hydrateChildren, onHydrateError);
      replayForms();
    } else {
      let task: { cancel(): void } | null = null;
      const cancel = (): void => {
        if (hydrateCtl === null) return;
        hydrateCtl = null;
        task?.cancel();
        task = null;
        eventBridge.sp?.(undefined);
      };
      const run = (target?: unknown, replay?: (() => void) | false): boolean => {
        if (replay !== undefined) {
          if (replay !== false) queuedContinuous = { t: target, r: replay };
          return true;
        }
        if (hydrateCtl === null) return false;
        cancel();
        const blocked = root.hydrate(hydrateChildren, onHydrateError, target ?? true);
        replayForms();
        for (const t of queuedExplicit) root.sh(t);
        queuedExplicit.length = 0;
        if (queuedContinuous !== null && target === undefined) {
          root.sh(queuedContinuous.t, queuedContinuous.r);
        }
        queuedContinuous = null;
        return blocked;
      };
      hydrateCtl = (go) => (go ? void run() : cancel());
      eventBridge.sp?.(run);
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
      if (d?.[0] === "$") {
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
  // An abort message rides on a `<template>`, so most pages skip the walk.
  if (container.querySelector("template") !== null) walk(container);
  return reported;
}

/**
 * Hydrates an SSR-rendered container into a live interactive `@graftdom/dom` root.
 * Adopts existing SSR DOM nodes in place when markup matches, enforces security policies,
 * attaches delegated event listeners, and recovers cleanly on DOM mismatches.
 */
export function hydrateRoot(
  container: Element | Document,
  initialChildren: unknown,
  options: CreateRootOptions = {},
): DomRoot {
  const err = options.onRecoverableError ?? reportRecoverable;
  return createInternalRoot(
    container,
    options,
    initialChildren,
    reportServerSuspenseAborts(container, err) ? undefined : err,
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
