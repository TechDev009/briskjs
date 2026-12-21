import { setDebugValueSink } from "@reactant/core";

export interface DevToolsFiberSnapshot {
  readonly id: number;
  readonly tag: "HostRoot" | "HostComponent" | "HostText";
  readonly type: string;
  readonly key: string | null;
  readonly children: readonly DevToolsFiberSnapshot[];
}

export interface DevToolsRootEntry {
  readonly id: number;
  readonly container: Element | Document;
  readonly commitCount: number;
  readonly lastCommitDurationMs: number;
  readonly lastOwnerStack?: string;
  readonly fiberTree?: DevToolsFiberSnapshot;
}

export interface EngineDevToolsRenderer {
  readonly rendererPackageName: "@reactant/dom";
  readonly version: string;
}

export interface GlobalDevToolsHook {
  supportsFiber?: boolean;
  inject?: (renderer: EngineDevToolsRenderer) => number;
  onCommitFiberRoot?: (rendererId: number, root: DevToolsRootEntry) => void;
  onDebugValue?: (treePath: string, value: unknown) => void;
  onEngineRootMounted?: (entry: DevToolsRootEntry) => void;
  onEngineRootUnmounted?: (id: number) => void;
}

export interface DevToolsRootHandle {
  readonly commit: (durationMs: number) => void;
  readonly unmount: () => void;
}

const NOOP_HANDLE: DevToolsRootHandle = { commit() {}, unmount() {} };
let nextRootId = 1;
let activeRoots = 0;
let rendererId: number | null = null;

/**
 * Serializes a mounted DOM subtree into a read-only Fiber snapshot for the
 * React DevTools extension UI without exposing mutable reconciler internals.
 */
export function serializeDomTree(root: Element): DevToolsFiberSnapshot {
  let nodeId = 1;

  function visitNode(node: Node, isRoot: boolean): DevToolsFiberSnapshot | null {
    if (node.nodeType === 3) {
      const text = node.nodeValue ?? "";
      if (text.length === 0) return null;
      return { id: nodeId++, tag: "HostText", type: "#text", key: null, children: [] };
    }
    if (node.nodeType !== 1) return null;
    const el = node as Element;
    const children: DevToolsFiberSnapshot[] = [];
    for (let child = el.firstChild; child !== null; child = child.nextSibling) {
      const snap = visitNode(child, false);
      if (snap !== null) children.push(snap);
    }
    return {
      id: nodeId++,
      tag: isRoot ? "HostRoot" : "HostComponent",
      type: el.tagName.toLowerCase(),
      key: el.getAttribute("data-key"),
      children,
    };
  }

  return visitNode(root, true) ?? { id: 0, tag: "HostRoot", type: "root", key: null, children: [] };
}

/**
 * Read-only DevTools bridge: notifies an installed global hook without exposing
 * mutable reconciler internals. Zero allocation when no hook is present.
 */
export function registerDevToolsRoot(container: Element | Document): DevToolsRootHandle {
  const hook = (globalThis as { __REACT_DEVTOOLS_GLOBAL_HOOK__?: GlobalDevToolsHook })
    .__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (!hook) return NOOP_HANDLE;

  if (rendererId === null && hook.inject) {
    rendererId = hook.inject({ rendererPackageName: "@reactant/dom", version: "19.0.0-engine" });
  }
  activeRoots += 1;
  if (hook.onDebugValue) {
    const onDebug = hook.onDebugValue;
    setDebugValueSink((value, path) => onDebug(path, value));
  }

  const id = nextRootId++;
  let commitCount = 0;
  let lastCommitDurationMs = 0;
  const includeFiberTree = hook.supportsFiber === true;
  const rootEl =
    container.nodeType === 9 ? (container as Document).documentElement : (container as Element);
  const entry = (): DevToolsRootEntry =>
    includeFiberTree && rootEl !== null
      ? { id, container, commitCount, lastCommitDurationMs, fiberTree: serializeDomTree(rootEl) }
      : { id, container, commitCount, lastCommitDurationMs };

  hook.onEngineRootMounted?.(entry());
  return {
    commit(ms: number): void {
      commitCount += 1;
      lastCommitDurationMs = ms;
      if (rendererId !== null) hook.onCommitFiberRoot?.(rendererId, entry());
    },
    unmount(): void {
      activeRoots -= 1;
      if (activeRoots === 0) setDebugValueSink(null);
      hook.onEngineRootUnmounted?.(id);
    },
  };
}
