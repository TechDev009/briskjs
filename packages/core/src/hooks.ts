import { EngineInvariantError } from "@graftdom/shared";
import { type Context, createContext } from "./context.ts";
import type { HookOwner, RefObject, RefTarget } from "./contracts.ts";

export type EffectTiming = "insertion" | "layout" | "passive";
export type EffectCleanup = () => void;
export type EffectCallback = (() => EffectCleanup) | (() => void);
export type Deps = readonly unknown[] | undefined;

export interface EffectRecord {
  readonly tm: 0 | 1 | 2;
  cr: EffectCallback;
  cl: EffectCleanup | undefined;
  dp: Deps;
  pn: boolean;
}

type StateHook = {
  readonly t: 0;
  v: unknown;
  dp: (action: unknown) => void;
  /** The latest render's reducer: it may close over newer props than the first one. */
  rd: (prev: unknown, action: unknown) => unknown;
  /** Actions dispatched during render are reduced with the next render's reducer. */
  q?: unknown[];
  /** The value last rendered, while an update to it is waiting; `NONE` otherwise. */
  b: unknown;
};

const NONE: unique symbol = Symbol();

type RefHook = {
  readonly t: 1;
  ref: RefObject<unknown>;
};

type MemoHook = {
  readonly t: 2;
  v: unknown;
  dp: Deps;
};

type EffectHook = {
  readonly t: 3;
  rc: EffectRecord;
};

type IdHook = {
  readonly t: 4;
  v: string;
};

type SyncStoreHook = {
  readonly t: 5;
  sn: unknown;
  gs: () => unknown;
  sb: (onStoreChange: () => void) => () => void;
  rc: EffectRecord;
};

export type HookSlot = StateHook | RefHook | MemoHook | EffectHook | IdHook | SyncStoreHook;

export interface ActiveComponentContext {
  readonly ow: HookOwner;
  readonly tp: string;
  readonly hk: HookSlot[];
  hi: number;
  ic: number;
  readonly sv?: boolean;
  readonly ip?: string | undefined;
  rc<T>(ctx: Context<T>): T;
  qe(record: EffectRecord): void;
}

let activeContext: ActiveComponentContext | null = null;

export function runWithHookContext<T>(ctx: ActiveComponentContext, render: () => T): T {
  const prev = activeContext;
  activeContext = ctx;
  ctx.hi = 0;
  ctx.ic = 0;
  try {
    return render();
  } finally {
    activeContext = prev;
  }
}

function requireActiveContext(): ActiveComponentContext {
  if (activeContext === null) {
    throw new EngineInvariantError(
      "Invalid hook call. Hooks can only be called inside of the body of a function component. This could happen for one of the following reasons:\n1. You might have mismatching versions of React and the renderer (such as React DOM)\n2. You might be breaking the Rules of Hooks\n3. You might have more than one copy of React in the same app\nSee https://react.dev/link/invalid-hook-call for tips about how to debug and fix this problem.",
    );
  }
  return activeContext;
}

function nextSlot(): readonly [ActiveComponentContext, number, HookSlot | undefined] {
  const ctx = requireActiveContext();
  const idx = ctx.hi++;
  return [ctx, idx, ctx.hk[idx]];
}

function assertHookTag<T extends HookSlot["t"]>(
  slot: HookSlot,
  tag: T,
): Extract<HookSlot, { readonly t: T }> {
  if (slot.t !== tag) {
    throw new EngineInvariantError(`Hook order mismatch: ${tag}`);
  }
  return slot as Extract<HookSlot, { readonly tag: T }>;
}

function depsChanged(prev: Deps, next: Deps): boolean {
  return (
    !prev || !next || prev.length !== next.length || prev.some((v, i) => !Object.is(v, next[i]))
  );
}

export type SetStateAction<T> = T | ((prev: T) => T);
export type Dispatch<T> = (action: T) => void;

function createStateSlot<TState, TAction>(
  ctx: ActiveComponentContext,
  idx: number,
  initial: TState,
  reduce: (prev: TState, action: TAction) => TState,
  deferInRender = false,
): readonly [TState, Dispatch<TAction>] {
  const owner = ctx.ow;
  const slot: StateHook = {
    t: 0,
    v: initial,
    rd: reduce as (prev: unknown, action: unknown) => unknown,
    dp(action: unknown): void {
      if (slot.q !== undefined && activeContext?.ow === owner) {
        slot.q.push(action);
      } else {
        const next = slot.rd(slot.v, action);
        if (Object.is(slot.v, next)) return;
        if (slot.b === NONE) slot.b = slot.v;
        slot.v = next;
      }
      if (inTransition) markTransitionUpdate();
      owner.scheduleUpdate(inTransition ? "transition" : "default");
    },
    b: NONE,
  };
  if (deferInRender) slot.q = [];
  ctx.hk[idx] = slot;
  return [slot.v as TState, slot.dp as Dispatch<TAction>];
}

export function useState<T>(
  initialState: T | (() => T),
): readonly [T, Dispatch<SetStateAction<T>>] {
  const [ctx, idx, existing] = nextSlot();

  if (existing !== undefined) {
    const slot = assertHookTag(existing, 0);
    slot.b = NONE;
    return [slot.v as T, slot.dp as Dispatch<SetStateAction<T>>];
  }

  const initial = typeof initialState === "function" ? (initialState as () => T)() : initialState;
  return createStateSlot<T, SetStateAction<T>>(ctx, idx, initial, (prev, action) =>
    typeof action === "function" ? (action as (p: T) => T)(prev) : action,
  );
}

export function useReducer<TState, TAction>(
  reducer: (state: TState, action: TAction) => TState,
  initialArg: TState,
): readonly [TState, Dispatch<TAction>];
export function useReducer<TState, TAction, TInit>(
  reducer: (state: TState, action: TAction) => TState,
  initialArg: TInit,
  init: (arg: TInit) => TState,
): readonly [TState, Dispatch<TAction>];
export function useReducer<TState, TAction, TInit>(
  reducer: (state: TState, action: TAction) => TState,
  initialArg: TState | TInit,
  init?: (arg: TInit) => TState,
): readonly [TState, Dispatch<TAction>] {
  const [ctx, idx, existing] = nextSlot();

  if (existing !== undefined) {
    const slot = assertHookTag(existing, 0);
    slot.b = NONE;
    slot.rd = reducer as (prev: unknown, action: unknown) => unknown;
    const q = slot.q;
    if (q !== undefined && q.length > 0) {
      let next = slot.v;
      for (let i = 0; i < q.length; i += 1) next = slot.rd(next, q[i]);
      q.length = 0;
      slot.v = next;
    }
    return [slot.v as TState, slot.dp as Dispatch<TAction>];
  }

  const initial = init !== undefined ? init(initialArg as TInit) : (initialArg as TState);
  return createStateSlot<TState, TAction>(ctx, idx, initial, reducer, true);
}

export function useRef<T>(initialValue: T): RefObject<T> {
  const [ctx, idx, existing] = nextSlot();

  if (existing !== undefined) {
    return assertHookTag(existing, 1).ref as RefObject<T>;
  }

  const ref: RefObject<T> = { current: initialValue };
  ctx.hk[idx] = { t: 1, ref: ref as RefObject<unknown> };
  return ref;
}

export function useMemo<T>(factory: () => T, deps: Deps): T {
  const [ctx, idx, existing] = nextSlot();

  if (existing !== undefined) {
    const slot = assertHookTag(existing, 2);
    if (!depsChanged(slot.dp, deps)) return slot.v as T;
    const nextValue = factory();
    slot.v = nextValue;
    slot.dp = deps;
    return nextValue;
  }

  const value = factory();
  ctx.hk[idx] = { t: 2, v: value, dp: deps };
  return value;
}

export function useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: Deps): T {
  return useMemo(() => callback, deps);
}

function registerEffect(timing: 0 | 1 | 2, create: EffectCallback, deps: Deps): void {
  const [ctx, idx, existing] = nextSlot();

  if (existing !== undefined) {
    const rec = assertHookTag(existing, 3).rc;
    if (depsChanged(rec.dp, deps)) {
      rec.cr = create;
      rec.dp = deps;
      rec.pn = true;
      ctx.qe(rec);
    }
    return;
  }

  const record: EffectRecord = {
    tm: timing,
    cr: create,
    cl: undefined,
    dp: deps,
    pn: true,
  };
  ctx.hk[idx] = { t: 3, rc: record };
  ctx.qe(record);
}

export function useInsertionEffect(create: EffectCallback, deps?: readonly unknown[]): void {
  registerEffect(0, create, deps);
}

export function useLayoutEffect(create: EffectCallback, deps?: readonly unknown[]): void {
  registerEffect(1, create, deps);
}

export function useEffect(create: EffectCallback, deps?: readonly unknown[]): void {
  registerEffect(2, create, deps);
}

export function useContext<T>(context: Context<T>): T {
  return requireActiveContext().rc(context);
}

let clientIdCount = 0;

/** Root of the tree paths behind `useId`; the server and hydrating client must agree on it. */
export function rootTreePath(options: {
  readonly identifierPrefix?: string | undefined;
}): string {
  return `${options.identifierPrefix ?? ""}0`;
}

export function useId(): string {
  const [ctx, idx, existing] = nextSlot();

  if (existing !== undefined) {
    return assertHookTag(existing, 4).v;
  }

  // Server and hydration derive ids from position. A client-only mount cannot: a new node can
  // take the position of one that moved and still holds its id, so it counts instead.
  const value =
    ctx.sv === true
      ? `:r${ctx.tp}-${ctx.ic++}:`
      : `:c${ctx.ip ?? ""}${(clientIdCount++).toString(36)}:`;
  ctx.hk[idx] = { t: 4, v: value };
  return value;
}

export function useSyncExternalStore<T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
  getServerSnapshot?: () => T,
): T {
  const [ctx, idx, existing] = nextSlot();
  const snapshot =
    ctx.sv === true && getServerSnapshot !== undefined ? getServerSnapshot() : getSnapshot();

  if (existing !== undefined) {
    const slot = assertHookTag(existing, 5);
    slot.sn = snapshot;
    slot.gs = getSnapshot;
    if (slot.sb !== subscribe) {
      slot.sb = subscribe;
      slot.rc.pn = true;
      ctx.qe(slot.rc);
    }
    return snapshot;
  }

  const owner = ctx.ow;
  const slot: SyncStoreHook = {
    t: 5,
    sn: snapshot,
    gs: getSnapshot,
    sb: subscribe,
    rc: {
      tm: 1,
      cr(): EffectCleanup {
        const checkForUpdates = (): void => {
          const nextSnapshot = slot.gs();
          if (!Object.is(slot.sn, nextSnapshot)) {
            slot.sn = nextSnapshot;
            // Batched like any other update: React renders after the handler or effects finish.
            owner.scheduleUpdate(inTransition ? "transition" : "default");
          }
        };
        const unsubscribe = slot.sb(checkForUpdates);
        checkForUpdates();
        return unsubscribe;
      },
      cl: undefined,
      dp: [],
      pn: true,
    },
  };
  ctx.hk[idx] = slot;
  ctx.qe(slot.rc);

  return snapshot;
}

export function useImperativeHandle<T>(
  ref: RefTarget<T> | null | undefined,
  createHandle: () => T,
  deps?: readonly unknown[],
): void {
  useLayoutEffect(() => {
    if (ref == null) return undefined;
    const h = createHandle();
    if (typeof ref === "function") {
      const c = ref(h);
      return typeof c === "function" ? c : () => ref(null);
    }
    ref.current = h;
    return () => {
      ref.current = null;
    };
  }, deps);
}

let inTransition = false;
let activeReverts: (() => void)[] | null = null;
let activeTypes: string[] | null = null;
let activeSubmit: {
  readonly c: FormStatusChannel;
  readonly m: string;
  readonly a: FormStatus["action"];
  readonly e: unknown;
} | null = null;
const EMPTY_TYPES: readonly string[] = Object.freeze([]);

export function runWithActiveSubmit<T>(
  channel: FormStatusChannel,
  method: string,
  action: FormStatus["action"],
  event: unknown,
  fn: () => T,
): T {
  const prev = activeSubmit;
  activeSubmit = { c: channel, m: method, a: action, e: event };
  try {
    return fn();
  } finally {
    activeSubmit = prev;
  }
}

/**
 * React 19.2 `addTransitionType(type)`: annotates the currently active transition
 * so `<ViewTransition>` callbacks receive the matching transition types.
 */
export function addTransitionType(type: string): void {
  if (!inTransition) return;
  if (activeTypes === null) activeTypes = [type];
  else if (!activeTypes.includes(type)) activeTypes.push(type);
}

/** Returns transition types registered in the active transition scope (empty outside). */
export function getActiveTransitionTypes(): readonly string[] {
  return activeTypes ?? EMPTY_TYPES;
}

let pendingTransitionSuspenses = 0;
let deferredResets: (() => void)[] | null = null;
let transitionUpdated = false;
let renderingTransition = false;

export function setRenderingTransition(value: boolean): boolean {
  const prev = renderingTransition;
  renderingTransition = value;
  return prev;
}

export function isRenderingTransition(): boolean {
  return renderingTransition;
}

function markTransitionUpdate(): void {
  if (inTransition) transitionUpdated = true;
}

/** Runs `fn` now, or holds it until any suspended transition render commits. */
export function deferReset(fn: () => void): void {
  if (pendingTransitionSuspenses > 0) {
    if (deferredResets === null) deferredResets = [fn];
    else deferredResets.push(fn);
    return;
  }
  fn();
}

/** Holds transition-scoped form resets until a suspended transition render commits. */
export function beginTransitionSuspense(): () => void {
  pendingTransitionSuspenses += 1;
  let finished = false;
  return () => {
    if (finished) return;
    finished = true;
    pendingTransitionSuspenses -= 1;
    if (pendingTransitionSuspenses === 0 && deferredResets !== null) {
      const batch = deferredResets;
      deferredResets = null;
      for (const fn of batch) fn();
    }
  };
}

export function runTransition(scope: TransitionCallback): {
  readonly r: unknown;
  readonly u: boolean;
} {
  const prev = inTransition;
  const prevReverts = activeReverts;
  const prevTypes = activeTypes;
  const prevUpdated = transitionUpdated;
  const submit = activeSubmit;
  const local: (() => void)[] = [];
  inTransition = true;
  activeReverts = local;
  activeTypes = null;
  transitionUpdated = false;
  let published = false;
  const done = (): void => {
    for (const fn of local) deferReset(fn);
    if (published) submit?.c.pu(IDLE_FORM_STATUS);
  };
  let result: unknown;
  let threw = true;
  let updated = false;
  try {
    result = scope();
    threw = false;
    updated = transitionUpdated;
  } finally {
    inTransition = prev;
    activeReverts = prevReverts;
    activeTypes = prevTypes;
    transitionUpdated = prevUpdated || updated;
    if (threw) done();
  }
  if (isThenable(result)) {
    const prevented =
      (submit?.e as { readonly defaultPrevented?: boolean } | null | undefined)
        ?.defaultPrevented === true;
    if (prevented && submit !== null) {
      published = true;
      submit.c.pu({
        pending: true,
        data: null,
        method: submit.m,
        action: submit.a,
      });
    }
    if (local.length > 0 || published) result.then(done, done);
  } else if (local.length > 0) {
    queueMicrotask(done);
  }
  return { r: result, u: updated };
}

export function scheduleTransitionReset(fn: () => void): boolean {
  if (activeReverts === null) return false;
  activeReverts.push(fn);
  return true;
}

export function startTransition(scope: TransitionCallback): void {
  runTransition(scope);
}

export function isInTransition(): boolean {
  return inTransition;
}

export function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === "object" || typeof value === "function") &&
    value !== null &&
    typeof (value as { then?: unknown }).then === "function"
  );
}

export type TransitionCallback = (() => void) | (() => PromiseLike<unknown>);

export function useTransition(): readonly [boolean, (scope: TransitionCallback) => void] {
  const [isPending, setIsPending] = useState(false);
  const tracker = useMemo(() => ({ a: 0 }), []);
  const start = useCallback(
    (scope: TransitionCallback): void => {
      const settle = (): void => {
        if (--tracker.a === 0) startTransition(() => setIsPending(false));
      };
      tracker.a += 1;
      setIsPending(true);
      let result: unknown;
      try {
        result = runTransition(scope).r;
      } catch (err) {
        settle();
        throw err;
      }
      if (isThenable(result)) result.then(settle, settle);
      else settle();
    },
    [tracker],
  );
  return [isPending, start];
}

export function useDeferredValue<T>(value: T, initialValue?: T): T {
  const [deferred, setDeferred] = useState<T>(initialValue !== undefined ? initialValue : value);
  useEffect(() => {
    if (!Object.is(deferred, value)) startTransition(() => setDeferred(value));
  }, [value, deferred]);
  return deferred;
}

let debugValueSink: ((value: unknown, tp: string) => void) | null = null;

export function setDebugValueSink(sink: ((value: unknown, tp: string) => void) | null): void {
  debugValueSink = sink;
}

export function useDebugValue<T>(value: T, format?: (value: T) => unknown): void {
  if (debugValueSink === null) return;
  debugValueSink(format !== undefined ? format(value) : value, activeContext?.tp ?? "");
}

/**
 * React 19 `useEffectEvent`: returns a stable function reference that always reads
 * the latest render's closure without triggering effect re-runs.
 */
export function useEffectEvent<T extends (...args: never[]) => unknown>(handler: T): T {
  const box = useMemo(() => ({ f: handler }), []);
  box.f = handler;
  return useCallback(((...args: never[]) => box.f(...args)) as T, [box]);
}

/**
 * React 19 `useOptimistic`: projects an immediate optimistic state that automatically
 * resets whenever the authoritative `passthrough` value changes.
 */
export function useOptimistic<TState>(
  passthrough: TState,
): readonly [TState, (action: TState) => void];
export function useOptimistic<TState, TAction>(
  passthrough: TState,
  reducer: (currentState: TState, optimisticValue: TAction) => TState,
): readonly [TState, (action: TAction) => void];
export function useOptimistic<TState, TAction = TState>(
  passthrough: TState,
  reducer?: (currentState: TState, optimisticValue: TAction) => TState,
): readonly [TState, (action: TAction) => void] {
  const [pair, setPair] = useState<readonly [TState, TState]>([passthrough, passthrough]);
  const current = Object.is(pair[0], passthrough) ? pair[1] : passthrough;
  const addOptimistic = useCallback(
    (action: TAction): void => {
      const raw: unknown = action;
      const next = reducer ? reducer(current, action) : (raw as TState);
      const nextPair: readonly [TState, TState] = [passthrough, next];
      setPair(nextPair);
      activeReverts?.push(() =>
        setPair((prev) => (prev === nextPair ? [passthrough, passthrough] : prev)),
      );
    },
    [passthrough, current, reducer],
  );
  return [current, addOptimistic];
}

interface ActionQueue<TState, TPayload> {
  /** The latest result, which may be ahead of what has rendered. */
  s: TState;
  a: (state: TState, payload: TPayload) => TState | Promise<TState>;
  readonly p: [ActionQueue<TState, TPayload>["a"], TPayload][];
  /** An action threw: as in React, this queue runs nothing more. */
  x?: true;
}

function drainActions<TState, TPayload>(
  queue: ActionQueue<TState, TPayload>,
  done: (state: TState) => void,
  fail: (error: unknown) => void,
  warnOutsideTransition: boolean,
): void {
  const stop = (error: unknown): void => {
    queue.p.length = 0;
    queue.x = true;
    fail(error);
  };
  let entry = queue.p[0];
  while (entry !== undefined) {
    let result: TState | Promise<TState>;
    try {
      result = entry[0](queue.s, entry[1]);
    } catch (error) {
      stop(error);
      return;
    }
    if (isThenable(result)) {
      if (warnOutsideTransition) {
        console.error("An async function with useActionState was called outside of a transition.");
      }
      result.then((next) => {
        queue.s = next as TState;
        queue.p.shift();
        drainActions(queue, done, fail, warnOutsideTransition);
      }, stop);
      return;
    }
    queue.s = result;
    queue.p.shift();
    entry = queue.p[0];
  }
  done(queue.s);
}

/**
 * React 19 `useActionState`: manages sync or async form/action transitions with pending state.
 */
export function useActionState<TState, TPayload = void>(
  action: (state: TState, payload: TPayload) => TState | Promise<TState>,
  initialState: TState,
  _permalink?: string,
): readonly [TState, (payload: TPayload) => void, boolean] {
  const [state, setState] = useState<TState>(initialState);
  const [isPending, setIsPending] = useState<boolean>(false);
  const [thrown, setThrown] = useState<{ readonly value: unknown } | null>(null);
  const queue = useMemo<ActionQueue<TState, TPayload>>(() => ({ s: state, a: action, p: [] }), []);
  queue.a = action;

  if (thrown !== null) {
    throw thrown.value;
  }

  const dispatch = useCallback(
    (payload: TPayload): void => {
      // An async action dispatched by every render would loop without ever blocking a frame.
      if (activeContext !== null) {
        throw new EngineInvariantError("Cannot update action state while rendering.");
      }
      // Anything already queued is being drained and will reach this entry.
      if (queue.x || queue.p.push([queue.a, payload]) > 1) return;
      const commitInTransition = inTransition;
      setIsPending(true);
      const apply = (fn: () => void): void => {
        if (commitInTransition) queueMicrotask(() => startTransition(fn));
        else fn();
      };
      drainActions(
        queue,
        (next) =>
          apply(() => {
            setState(() => next);
            setIsPending(false);
          }),
        (error) =>
          apply(() => {
            setIsPending(false);
            setThrown({ value: error });
          }),
        !commitInTransition,
      );
    },
    [queue],
  );

  return [state, dispatch, isPending];
}

export interface FormStatus {
  readonly pending: boolean;
  readonly data: FormData | null;
  readonly method: string | null;
  readonly action: string | ((formData: FormData) => unknown) | null;
}

export interface FormStatusChannel {
  getSnapshot(): FormStatus;
  subscribe(listener: () => void): () => void;
  pu(next: FormStatus): void;
}

export const IDLE_FORM_STATUS: FormStatus = Object.freeze({
  pending: false,
  data: null,
  method: null,
  action: null,
});

export function createFormStatusChannel(): FormStatusChannel {
  let current: FormStatus = IDLE_FORM_STATUS;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => current,
    subscribe: (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    pu: (next) => {
      current = next;
      for (const l of listeners) l();
    },
  };
}

const DEFAULT_FORM_CHANNEL: FormStatusChannel = createFormStatusChannel();
export const FORM_STATUS_CONTEXT: Context<FormStatusChannel> =
  createContext<FormStatusChannel>(DEFAULT_FORM_CHANNEL);

/**
 * React 19 `useFormStatus`: reads the pending/data/method/action status of the nearest
 * parent `<form action={fn}>`.
 */
export function useFormStatus(): FormStatus {
  const channel = useContext(FORM_STATUS_CONTEXT);
  const getSnapshot = useCallback(
    () => (renderingTransition ? IDLE_FORM_STATUS : channel.getSnapshot()),
    [channel],
  );
  return useSyncExternalStore(channel.subscribe, getSnapshot, channel.getSnapshot);
}

/**
 * Whether every waiting update nets out to what was last rendered, as with a ref callback that
 * sets `null` and then the same node. React does not commit such a render, and neither do we.
 */
export function cancelledOut(hooks: readonly HookSlot[]): boolean {
  let waiting = false;
  for (const slot of hooks) {
    if (slot.t === 5 && !Object.is(slot.sn, slot.gs())) return false;
    if (slot.t !== 0 || slot.b === NONE) continue;
    if (!Object.is(slot.b, slot.v)) return false;
    slot.b = NONE;
    waiting = true;
  }
  return waiting;
}

/**
 * Cleanups in React's order: insertion, layout, passive. Passive ones go to `later` when given,
 * to run after every layout cleanup of the commit.
 */
export function cleanupHooks(
  hooks: readonly HookSlot[],
  later?: (record: EffectRecord) => void,
  from = 0,
): void {
  for (let timing = from; timing < 3; timing += 1) {
    for (const slot of hooks) {
      if (slot.t !== 3 && slot.t !== 5) continue;
      const record = slot.rc;
      // A store subscription is a passive effect in React.
      if ((slot.t === 5 ? 2 : record.tm) !== timing) continue;
      record.pn = false;
      const fn = record.cl;
      if (fn === undefined) continue;
      if (timing === 2 && later !== undefined) later(record);
      else {
        record.cl = undefined;
        fn();
      }
    }
  }
}

export function resumeHooks(hooks: readonly HookSlot[], queue: (r: EffectRecord) => void): void {
  for (const s of hooks) {
    // Insertion effects stay while a tree is hidden, so there is nothing to resume.
    if ((s.t === 3 && s.rc.tm !== 0) || s.t === 5) {
      s.rc.pn = true;
      queue(s.rc);
    }
  }
}
