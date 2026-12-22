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
  readonly onRecoverableError?: (error: unknown, info?: unknown) => void;
  readonly onCaughtError?: (error: unknown, info?: unknown) => void;
  readonly onUncaughtError?: (error: unknown, info?: unknown) => void;
}

export const version: string = "19.0.0";

export interface DomRoot {
  render(element: unknown): void;
  unmount(): void;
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
): { readonly root: ReconcilerRoot; readonly domRoot: DomRoot } {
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
    ...(options.onCaughtError !== undefined ? { onCaughtError: options.onCaughtError } : {}),
    ...(options.onUncaughtError !== undefined ? { onUncaughtError: options.onUncaughtError } : {}),
    isContinuousUpdate: isContinuous,
    identifierPrefix: options.identifierPrefix,
    ...(eventBridge.setPendingHydrationHandler !== undefined
      ? {
          setPendingHydrationHandler(
            handler: ((target: unknown, eventName: string) => void) | undefined,
          ): void {
            eventBridge.setPendingHydrationHandler?.(handler);
          },
        }
      : {}),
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

  const domRoot: DomRoot = {
    render(element: unknown): void {
      activeRootsForFlush.add(root);
      if (isContinuous()) {
        void Promise.resolve().then(() => {
          const t0 = performance.now();
          root.render(element);
          devtools.commit(performance.now() - t0);
        });
        return;
      }
      const t0 = performance.now();
      root.render(element);
      devtools.commit(performance.now() - t0);
    },
    unmount(): void {
      root.unmount();
      devtools.unmount();
      eventBridge.dispose();
      activeRootsForFlush.delete(root);
    },
  };

  return { root, domRoot };
}

export function createRoot(container: Element, options: CreateRootOptions = {}): DomRoot {
  return createInternalRoot(container, options).domRoot;
}

function reportServerSuspenseAborts(
  container: Element | Document,
  onRecoverableError: (error: unknown, info?: unknown) => void,
): boolean {
  const templates = container.querySelectorAll("template[data-msg]");
  let reported = false;
  for (let i = 0; i < templates.length; i += 1) {
    const tpl = templates[i];
    const prev = tpl?.previousSibling;
    if (
      tpl &&
      prev !== null &&
      prev !== undefined &&
      prev.nodeType === 8 &&
      prev.nodeValue === "$!"
    ) {
      const msg = tpl.getAttribute("data-msg") ?? "";
      if (msg !== "") {
        reported = true;
        onRecoverableError(
          new Error(
            `Switched to client rendering because the server rendering aborted due to:\n\n${msg}`,
          ),
        );
      }
    }
  }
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
  const { root, domRoot } = createInternalRoot(container, options);
  const onRecoverableError = options.onRecoverableError;
  const reportedAbort =
    onRecoverableError !== undefined && reportServerSuspenseAborts(container, onRecoverableError);
  root.hydrate(initialChildren, reportedAbort ? undefined : onRecoverableError);
  return domRoot;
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
