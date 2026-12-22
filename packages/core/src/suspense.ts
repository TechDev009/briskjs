import { REACT_SUSPENSE_SYMBOL, VNodeFlag } from "@reactant/shared";
import { type Context, createContext } from "./context.ts";
import { getActiveTransitionTypes, useContext, useLayoutEffect, useRef } from "./hooks.ts";
import { createElement } from "./jsx-runtime.ts";
import {
  type AnyComponentFn,
  LAZY_SYMBOL,
  type LazyComponent,
  type VNode,
  createVNode,
} from "./vnode.ts";

export interface SuspenseProps extends Record<string, unknown> {
  readonly fallback: unknown;
  readonly children?: unknown;
}

export function Suspense(props: SuspenseProps): VNode {
  return createVNode(REACT_SUSPENSE_SYMBOL, props, null, null, VNodeFlag.Suspense);
}

export interface ActivityProps extends Record<string, unknown> {
  readonly mode?: "visible" | "hidden";
  readonly children?: unknown;
}

const HIDDEN_STYLE: Readonly<{ readonly display: "none" }> = Object.freeze({ display: "none" });

export const ACTIVITY_HIDDEN_CONTEXT: Context<boolean> = createContext<boolean>(false);
export const STRICT_MODE_CONTEXT: Context<boolean> = createContext<boolean>(false);

/**
 * React 19.2 `<Activity mode="visible" | "hidden">` (`Offscreen`): preserves mounted
 * subtree state and DOM identity while hiding visual output and pausing effects when
 * `mode === "hidden"`.
 */
const hydrationWrapperMode = new WeakMap<object, 1 | 2>();

export function getHydrationWrapperMode(props: object): 1 | 2 | undefined {
  return hydrationWrapperMode.get(props);
}

function createWrapperVNode(props: Record<string, unknown>, mode: 1 | 2): VNode {
  hydrationWrapperMode.set(props, mode);
  return createVNode("div", props, null, null, VNodeFlag.Element);
}

export function Activity(props: ActivityProps): VNode {
  const hidden = props.mode === "hidden";
  const child = createElement(
    ACTIVITY_HIDDEN_CONTEXT.Provider,
    { value: hidden },
    props.children ?? null,
  );
  return createWrapperVNode(
    hidden
      ? { hidden: true, style: HIDDEN_STYLE, children: child }
      : { hidden: false, children: child },
    hidden ? 2 : 1,
  );
}

export type ViewTransitionClass = string | "auto" | "none" | Readonly<Record<string, string>>;

export interface ViewTransitionInstance {
  readonly name: string;
}

export type ViewTransitionCallback = (
  instance: ViewTransitionInstance,
  types: readonly string[],
) => void;

export interface ViewTransitionProps extends Record<string, unknown> {
  readonly name?: string;
  readonly enter?: ViewTransitionClass;
  readonly exit?: ViewTransitionClass;
  readonly update?: ViewTransitionClass;
  readonly share?: ViewTransitionClass;
  readonly default?: ViewTransitionClass;
  readonly onEnter?: ViewTransitionCallback;
  readonly onExit?: ViewTransitionCallback;
  readonly onUpdate?: ViewTransitionCallback;
  readonly onShare?: ViewTransitionCallback;
  readonly children?: unknown;
}

/**
 * React 19.2 `<ViewTransition>`: runs enter/update/exit callbacks with active
 * transition types from `addTransitionType()` and applies CSS `view-transition-name`
 * via a zero-layout `display: contents` wrapper when `name` is provided.
 */
export function ViewTransition(props: ViewTransitionProps): unknown {
  const mounted = useRef(false);
  const name = props.name ?? "auto";
  const cbRef = useRef(props);
  cbRef.current = props;
  useLayoutEffect(() => {
    const p = cbRef.current ?? props;
    const inst: ViewTransitionInstance = { name };
    const types = getActiveTransitionTypes();
    if (!mounted.current) {
      mounted.current = true;
      p.onEnter?.(inst, types);
    } else {
      p.onUpdate?.(inst, types);
    }
    return () => {
      (cbRef.current ?? props).onExit?.(inst, getActiveTransitionTypes());
    };
  });
  if (props.name !== undefined) {
    return createWrapperVNode(
      {
        style: { display: "contents", viewTransitionName: props.name },
        children: props.children ?? null,
      },
      1,
    );
  }
  return props.children ?? null;
}

export interface SuspenseListCoordinator {
  readonly revealOrder: "forwards" | "backwards" | "together";
  readonly tail: "collapsed" | "hidden" | undefined;
  readonly order: number[];
  readonly pending: Set<number>;
  register(id: number): void;
  setSuspended(id: number, suspended: boolean): void;
  canReveal(id: number): boolean;
}

export const SUSPENSE_LIST_CONTEXT: Context<SuspenseListCoordinator | null> =
  createContext<SuspenseListCoordinator | null>(null);

export interface SuspenseListProps extends Record<string, unknown> {
  readonly revealOrder?: "forwards" | "backwards" | "together";
  readonly tail?: "collapsed" | "hidden";
  readonly children?: unknown;
}

/**
 * Coordinates reveal ordering across sibling `<Suspense>` boundaries
 * (`"forwards"`, `"backwards"`, or `"together"`) without allocating when unused.
 */
export function SuspenseList(props: SuspenseListProps): VNode {
  const revealOrder = props.revealOrder ?? "forwards";
  const tail = props.tail;
  const order: number[] = [];
  const pending = new Set<number>();
  const coordinator: SuspenseListCoordinator = {
    revealOrder,
    tail,
    order,
    pending,
    register(id: number): void {
      if (!order.includes(id)) order.push(id);
    },
    setSuspended(id: number, suspended: boolean): void {
      if (suspended) pending.add(id);
      else pending.delete(id);
    },
    canReveal(id: number): boolean {
      if (pending.has(id)) return false;
      if (revealOrder === "together") return pending.size === 0;
      const idx = order.indexOf(id);
      if (idx === -1) return true;
      if (revealOrder === "forwards") {
        for (let i = 0; i < idx; i += 1) {
          const prevId = order[i];
          if (prevId !== undefined && pending.has(prevId)) return false;
        }
        return true;
      }
      for (let i = idx + 1; i < order.length; i += 1) {
        const nextId = order[i];
        if (nextId !== undefined && pending.has(nextId)) return false;
      }
      return true;
    },
  };
  return createElement(
    SUSPENSE_LIST_CONTEXT.Provider,
    { value: coordinator },
    props.children ?? null,
  );
}

type ThenableState<T> =
  | { readonly status: "pending"; readonly promise: PromiseLike<T> }
  | { readonly status: "fulfilled"; readonly value: T }
  | { readonly status: "rejected"; readonly reason: unknown };

const thenableCache = new WeakMap<PromiseLike<unknown>, ThenableState<unknown>>();

export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

/**
 * React 19 `use()` primitive: unwraps a Promise (suspending via thrown thenable)
 * or reads a Context value.
 */
export function use<T>(usable: PromiseLike<T> | Context<T>): T {
  if (!isThenable(usable)) {
    return useContext(usable);
  }

  const tagged = usable as {
    readonly status?: unknown;
    readonly value?: T;
    readonly reason?: unknown;
  };
  if (tagged.status === "fulfilled") return tagged.value as T;
  if (tagged.status === "rejected") throw tagged.reason;

  let entry = thenableCache.get(usable) as ThenableState<T> | undefined;
  if (entry === undefined) {
    entry = { status: "pending", promise: usable };
    thenableCache.set(usable, entry);
    usable.then(
      (value: T) => {
        thenableCache.set(usable, { status: "fulfilled", value });
      },
      (reason: unknown) => {
        thenableCache.set(usable, { status: "rejected", reason });
      },
    );
  }

  if (entry.status === "fulfilled") return entry.value;
  if (entry.status === "rejected") throw entry.reason;
  throw entry.promise;
}

type LazyStatus =
  | {
      readonly state: "uninitialized";
      readonly loader: () => Promise<{ readonly default: AnyComponentFn }>;
    }
  | { readonly state: "pending"; readonly promise: Promise<AnyComponentFn> }
  | { readonly state: "resolved"; readonly component: AnyComponentFn }
  | { readonly state: "rejected"; readonly error: unknown };

/**
 * React `lazy()` code-splitting wrapper integrated with Suspense.
 */
export function lazy(loader: () => Promise<{ readonly default: AnyComponentFn }>): LazyComponent {
  let status: LazyStatus = { state: "uninitialized", loader };

  const _init = (): unknown => {
    if (status.state === "uninitialized") {
      const promise = status.loader().then(
        (mod) => {
          status = { state: "resolved", component: mod.default };
          return mod.default;
        },
        (err: unknown) => {
          status = { state: "rejected", error: err };
          throw err;
        },
      );
      status = { state: "pending", promise };
      throw promise;
    }
    if (status.state === "pending") {
      throw status.promise;
    }
    if (status.state === "rejected") {
      throw status.error;
    }
    return status.component;
  };

  return { $$typeof: LAZY_SYMBOL, _payload: null, _init };
}
