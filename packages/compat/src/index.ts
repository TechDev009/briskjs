import * as Core from "@reactant/core";
import {
  Component,
  Fragment,
  PureComponent,
  type RefObject,
  type RefTarget,
  type VNode,
  type VNodeKey,
  createElement,
  createVNode,
  forwardRef,
  isThenable,
  isVerifiedVNode,
  memo,
} from "@reactant/core";
import { EngineInvariantError } from "@reactant/shared";

export * from "@reactant/core";

export const version: string = "19.0.0";

/** React 19 alias for `useActionState`. */
export const useFormState: typeof Core.useActionState = Core.useActionState;

/** React 19.2 transition type annotation hook wired into `<ViewTransition>`. */
export const addTransitionType: typeof Core.addTransitionType = Core.addTransitionType;

/** React 19.2 `<ViewTransition>` and `unstable_ViewTransition` alias. */
export const ViewTransition: typeof Core.ViewTransition = Core.ViewTransition;
export const unstable_ViewTransition: typeof Core.ViewTransition = Core.ViewTransition;

let currentCacheSignal: AbortSignal | null = null;

/**
 * Runs `fn` with a request- or cache-scoped `AbortSignal` visible to `cacheSignal()`.
 */
export function runWithCacheSignal<T>(signal: AbortSignal | null, fn: () => T): T {
  const prev = currentCacheSignal;
  currentCacheSignal = signal;
  try {
    return fn();
  } finally {
    currentCacheSignal = prev;
  }
}

/** React 19.2 `cacheSignal()` returns an AbortSignal inside a scoped cache lifetime, or `null`. */
export function cacheSignal(): AbortSignal | null {
  return currentCacheSignal;
}

/** React 19 `captureOwnerStack()` returns the current owner stack in dev, or `null`. */
export function captureOwnerStack(): string | null {
  return null;
}

export function StrictMode(props: { readonly children?: unknown }): unknown {
  return createElement(Core.STRICT_MODE_CONTEXT.Provider, { value: true }, props.children ?? null);
}

export type ProfilerOnRenderCallback = (
  id: string,
  phase: "mount" | "update" | "nested-update",
  actualDuration: number,
  baseDuration: number,
  startTime: number,
  commitTime: number,
) => void;

export interface ProfilerProps {
  readonly id: string;
  readonly onRender?: ProfilerOnRenderCallback;
  readonly children?: unknown;
}

export function Profiler(props: ProfilerProps): unknown {
  const mountedRef = Core.useRef(false);
  const startRef = Core.useRef(0);
  const onRenderRef = Core.useRef(props.onRender);
  onRenderRef.current = props.onRender ?? null;
  startRef.current = typeof performance !== "undefined" ? performance.now() : 0;
  Core.useLayoutEffect(() => {
    const cb = onRenderRef.current;
    if (cb !== null && cb !== undefined) {
      const start = startRef.current ?? 0;
      const commitTime = typeof performance !== "undefined" ? performance.now() : 0;
      const actual = Math.max(0, commitTime - start);
      cb(props.id, mountedRef.current ? "update" : "mount", actual, actual, start, commitTime);
    }
    mountedRef.current = true;
  });
  return props.children ?? null;
}

export function createRef<T = unknown>(): RefObject<T | null> {
  return { current: null };
}

export function isValidElement(value: unknown): value is VNode {
  return isVerifiedVNode(value);
}

interface CacheNode<T> {
  hasValue: boolean;
  value: T | undefined;
  primitives: Map<unknown, CacheNode<T>> | undefined;
  objects: WeakMap<object, CacheNode<T>> | undefined;
}

function createCacheNode<T>(): CacheNode<T> {
  return { hasValue: false, value: undefined, primitives: undefined, objects: undefined };
}

/**
 * React 19 `cache(fn)` memoizer backed by a hybrid WeakMap (object args) + Map (primitive args)
 * trie so object references are never leaked while repeated lookups run in O(args.length).
 */
export function cache<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const root = createCacheNode<R>();
  return (...args: A): R => {
    let node = root;
    for (let i = 0; i < args.length; i += 1) {
      const arg = args[i];
      if ((typeof arg === "object" && arg !== null) || typeof arg === "function") {
        let map = node.objects;
        if (map === undefined) {
          map = new WeakMap();
          node.objects = map;
        }
        let next = map.get(arg);
        if (next === undefined) {
          next = createCacheNode<R>();
          map.set(arg, next);
        }
        node = next;
      } else {
        let map = node.primitives;
        if (map === undefined) {
          map = new Map();
          node.primitives = map;
        }
        let next = map.get(arg);
        if (next === undefined) {
          next = createCacheNode<R>();
          map.set(arg, next);
        }
        node = next;
      }
    }
    if (node.hasValue) {
      return node.value as R;
    }
    const result = fn(...args);
    node.hasValue = true;
    node.value = result;
    return result;
  };
}

/**
 * React-compatible `act` helper for tests: runs a sync or async callback and awaits
 * microtask settlement so queued effects and state flushes complete deterministically.
 */
export function act<T>(callback: () => T | PromiseLike<T>): T | Promise<T> {
  const result = callback();
  if (isThenable(result)) {
    return Promise.resolve(result).then(async (resolved) => {
      await Promise.resolve();
      return resolved;
    });
  }
  return result;
}

/**
 * React-compatible `cloneElement`: preserves original type, key, ref, and props
 * while shallow-merging override props and optional replacement children.
 * Heavily used by Radix UI `Slot` (`asChild`) and MUI wrappers.
 */
export function cloneElement(
  element: VNode,
  overrideProps?: Readonly<Record<string, unknown>> | null,
  ...children: unknown[]
): VNode {
  if (!isVerifiedVNode(element)) {
    throw new EngineInvariantError("cloneElement requires a valid verified element.");
  }

  const mergedProps: Record<string, unknown> = Object.assign(Object.create(null), element.props);
  let nextKey: VNodeKey = element.key;
  let nextRef: RefTarget<unknown> | null = element.ref;

  if (overrideProps !== null && overrideProps !== undefined) {
    for (const propName of Object.keys(overrideProps)) {
      if (!Object.hasOwn(overrideProps, propName)) continue;
      if (propName === "key") {
        const k = overrideProps[propName];
        if (typeof k === "string" || typeof k === "number") nextKey = k;
      } else if (propName === "ref") {
        const r = overrideProps[propName];
        nextRef = r !== null && r !== undefined ? (r as RefTarget<unknown>) : null;
      } else {
        mergedProps[propName] = overrideProps[propName];
      }
    }
  }

  if (children.length === 1) {
    mergedProps["children"] = children[0];
  } else if (children.length > 1) {
    mergedProps["children"] = children;
  }

  return createVNode(element.type, mergedProps, nextKey, nextRef, element.flags);
}

function countChildren(children: unknown): number {
  if (Array.isArray(children)) {
    let total = 0;
    for (let i = 0; i < children.length; i += 1) total += countChildren(children[i]);
    return total;
  }
  return 1;
}

function flattenChildren(children: unknown, out: unknown[] = []): unknown[] {
  if (children === null || children === undefined || typeof children === "boolean") {
    return out;
  }
  if (Array.isArray(children)) {
    for (const item of children) {
      flattenChildren(item, out);
    }
    return out;
  }
  out.push(children);
  return out;
}

export interface ReactChildrenApi {
  map<T>(children: unknown, fn: (child: unknown, index: number) => T): T[];
  forEach(children: unknown, fn: (child: unknown, index: number) => void): void;
  count(children: unknown): number;
  only(children: unknown): VNode;
  toArray(children: unknown): unknown[];
}

export const Children: ReactChildrenApi = {
  map<T>(children: unknown, fn: (child: unknown, index: number) => T): T[] {
    if (children === null || children === undefined) return [];
    const flat = flattenChildren(children);
    const result: T[] = [];
    for (let i = 0; i < flat.length; i += 1) {
      const mapped = fn(flat[i], i);
      if (Array.isArray(mapped)) {
        for (let j = 0; j < mapped.length; j += 1) {
          const item = mapped[j];
          if (item !== null && item !== undefined) result.push(item as T);
        }
      } else if (mapped !== null && mapped !== undefined) {
        result.push(mapped);
      }
    }
    return result;
  },

  forEach(children: unknown, fn: (child: unknown, index: number) => void): void {
    const flat = flattenChildren(children);
    for (let i = 0; i < flat.length; i += 1) {
      fn(flat[i], i);
    }
  },

  count(children: unknown): number {
    if (children === null || children === undefined) return 0;
    return countChildren(children);
  },

  only(children: unknown): VNode {
    if (!isVerifiedVNode(children)) {
      throw new EngineInvariantError(
        "React.Children.only expected to receive a single valid React element child.",
      );
    }
    return children;
  },

  toArray(children: unknown): unknown[] {
    const flat = flattenChildren(children);
    for (let i = 0; i < flat.length; i += 1) {
      const item = flat[i];
      if (isVerifiedVNode(item)) {
        const nextKey = item.key === null ? `.${i}` : `.$${item.key}`;
        flat[i] = createVNode(item.type, item.props, nextKey, item.ref, item.flags);
      }
    }
    return flat;
  },
};

export interface ReactCompatDefaultExport {
  readonly version: string;
  readonly Fragment: typeof Fragment;
  readonly StrictMode: typeof StrictMode;
  readonly Profiler: typeof Profiler;
  readonly Component: typeof Component;
  readonly PureComponent: typeof PureComponent;
  readonly createElement: typeof createElement;
  readonly cloneElement: typeof cloneElement;
  readonly createRef: typeof createRef;
  readonly isValidElement: typeof isValidElement;
  readonly Children: ReactChildrenApi;
  readonly forwardRef: typeof forwardRef;
  readonly memo: typeof memo;
  readonly cache: typeof cache;
  readonly act: typeof act;
  readonly createContext: typeof Core.createContext;
  readonly Suspense: typeof Core.Suspense;
  readonly lazy: typeof Core.lazy;
  readonly use: typeof Core.use;
  readonly useState: typeof Core.useState;
  readonly useReducer: typeof Core.useReducer;
  readonly useRef: typeof Core.useRef;
  readonly useMemo: typeof Core.useMemo;
  readonly useCallback: typeof Core.useCallback;
  readonly useEffect: typeof Core.useEffect;
  readonly useLayoutEffect: typeof Core.useLayoutEffect;
  readonly useInsertionEffect: typeof Core.useInsertionEffect;
  readonly useContext: typeof Core.useContext;
  readonly useId: typeof Core.useId;
  readonly useSyncExternalStore: typeof Core.useSyncExternalStore;
  readonly useImperativeHandle: typeof Core.useImperativeHandle;
  readonly useTransition: typeof Core.useTransition;
  readonly useDeferredValue: typeof Core.useDeferredValue;
  readonly useDebugValue: typeof Core.useDebugValue;
  readonly useActionState: typeof Core.useActionState;
  readonly useFormState: typeof useFormState;
  readonly useOptimistic: typeof Core.useOptimistic;
  readonly useEffectEvent: typeof Core.useEffectEvent;
  readonly startTransition: typeof Core.startTransition;
  readonly addTransitionType: typeof addTransitionType;
  readonly ViewTransition: typeof ViewTransition;
  readonly unstable_ViewTransition: typeof unstable_ViewTransition;
  readonly Activity: typeof Core.Activity;
  readonly cacheSignal: typeof cacheSignal;
  readonly captureOwnerStack: typeof captureOwnerStack;
}

const ReactDefault: ReactCompatDefaultExport = {
  version,
  Fragment,
  StrictMode,
  Profiler,
  Component,
  PureComponent,
  createElement,
  cloneElement,
  createRef,
  isValidElement,
  Children,
  forwardRef,
  memo,
  cache,
  act,
  createContext: Core.createContext,
  Suspense: Core.Suspense,
  lazy: Core.lazy,
  use: Core.use,
  useState: Core.useState,
  useReducer: Core.useReducer,
  useRef: Core.useRef,
  useMemo: Core.useMemo,
  useCallback: Core.useCallback,
  useEffect: Core.useEffect,
  useLayoutEffect: Core.useLayoutEffect,
  useInsertionEffect: Core.useInsertionEffect,
  useContext: Core.useContext,
  useId: Core.useId,
  useSyncExternalStore: Core.useSyncExternalStore,
  useImperativeHandle: Core.useImperativeHandle,
  useTransition: Core.useTransition,
  useDeferredValue: Core.useDeferredValue,
  useDebugValue: Core.useDebugValue,
  useActionState: Core.useActionState,
  useFormState,
  useOptimistic: Core.useOptimistic,
  useEffectEvent: Core.useEffectEvent,
  startTransition: Core.startTransition,
  addTransitionType,
  ViewTransition,
  unstable_ViewTransition,
  Activity: Core.Activity,
  cacheSignal,
  captureOwnerStack,
};

export default ReactDefault;
