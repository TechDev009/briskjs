import { EngineInvariantError } from "@reactant/shared";
import { type Context, createContext } from "./context.ts";
import type { HookOwner, PriorityLane, RefObject, RefTarget } from "./contracts.ts";

export type EffectTiming = "insertion" | "layout" | "passive";
export type EffectCleanup = () => void;
export type EffectCallback = (() => EffectCleanup) | (() => void);
export type Deps = readonly unknown[] | undefined;

export interface EffectRecord {
  readonly timing: EffectTiming;
  create: EffectCallback;
  cleanup: EffectCleanup | undefined;
  deps: Deps;
  pending: boolean;
}

type StateHook = {
  readonly tag: "state";
  value: unknown;
  dispatch: (action: unknown) => void;
  /** The latest render's reducer: it may close over newer props than the first one. */
  reduce: (prev: unknown, action: unknown) => unknown;
};

type RefHook = {
  readonly tag: "ref";
  ref: RefObject<unknown>;
};

type MemoHook = {
  readonly tag: "memo";
  value: unknown;
  deps: Deps;
};

type EffectHook = {
  readonly tag: "effect";
  record: EffectRecord;
};

type IdHook = {
  readonly tag: "id";
  value: string;
};

type SyncStoreHook = {
  readonly tag: "syncStore";
  snapshot: unknown;
  getSnapshot: () => unknown;
  subscribe: (onStoreChange: () => void) => () => void;
  record: EffectRecord;
};

export type HookSlot = StateHook | RefHook | MemoHook | EffectHook | IdHook | SyncStoreHook;

export interface ActiveComponentContext {
  readonly owner: HookOwner;
  readonly treePath: string;
  readonly hooks: HookSlot[];
  hookIndex: number;
  idCounter: number;
  readonly isServer?: boolean;
  readonly idPrefix?: string | undefined;
  readContext<T>(ctx: Context<T>): T;
  queueEffect(record: EffectRecord): void;
}

let activeContext: ActiveComponentContext | null = null;

export function runWithHookContext<T>(ctx: ActiveComponentContext, render: () => T): T {
  const prev = activeContext;
  activeContext = ctx;
  ctx.hookIndex = 0;
  ctx.idCounter = 0;
  try {
    return render();
  } finally {
    activeContext = prev;
  }
}

function requireActiveContext(hookName: string): ActiveComponentContext {
  if (activeContext === null) {
    throw new EngineInvariantError(
      `Invalid hook call. Hooks can only be called inside of the body of a function component. This could happen for one of the following reasons:\n1. You might have mismatching versions of React and the renderer (such as React DOM)\n2. You might be breaking the Rules of Hooks\n3. You might have more than one copy of React in the same app\nSee https://react.dev/link/invalid-hook-call for tips about how to debug and fix this problem. (${hookName})`,
    );
  }
  return activeContext;
}

function assertHookTag<T extends HookSlot["tag"]>(
  slot: HookSlot,
  tag: T,
): Extract<HookSlot, { readonly tag: T }> {
  if (slot.tag !== tag) {
    throw new EngineInvariantError(`Hook order mismatch: ${tag}`);
  }
  return slot as Extract<HookSlot, { readonly tag: T }>;
}

function depsChanged(prev: Deps, next: Deps): boolean {
  if (prev === undefined || next === undefined) return true;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

export type SetStateAction<T> = T | ((prev: T) => T);
export type Dispatch<T> = (action: T) => void;

function createStateSlot<TState, TAction>(
  ctx: ActiveComponentContext,
  idx: number,
  initial: TState,
  reduce: (prev: TState, action: TAction) => TState,
): readonly [TState, Dispatch<TAction>] {
  const owner = ctx.owner;
  const slot: StateHook = {
    tag: "state",
    value: initial,
    reduce: reduce as (prev: unknown, action: unknown) => unknown,
    dispatch(action: unknown): void {
      const next = slot.reduce(slot.value, action);
      if (Object.is(slot.value, next)) return;
      slot.value = next;
      if (inTransition) markTransitionUpdate();
      owner.scheduleUpdate(inTransition ? "transition" : "default");
    },
  };
  ctx.hooks[idx] = slot;
  return [slot.value as TState, slot.dispatch as Dispatch<TAction>];
}

export function useState<T>(
  initialState: T | (() => T),
): readonly [T, Dispatch<SetStateAction<T>>] {
  const ctx = requireActiveContext("useState");
  const idx = ctx.hookIndex++;
  const existing = ctx.hooks[idx];

  if (existing !== undefined) {
    const slot = assertHookTag(existing, "state");
    return [slot.value as T, slot.dispatch as Dispatch<SetStateAction<T>>];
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
  const ctx = requireActiveContext("useReducer");
  const idx = ctx.hookIndex++;
  const existing = ctx.hooks[idx];

  if (existing !== undefined) {
    const slot = assertHookTag(existing, "state");
    slot.reduce = reducer as (prev: unknown, action: unknown) => unknown;
    return [slot.value as TState, slot.dispatch as Dispatch<TAction>];
  }

  const initial = init !== undefined ? init(initialArg as TInit) : (initialArg as TState);
  return createStateSlot<TState, TAction>(ctx, idx, initial, reducer);
}

export function useRef<T>(initialValue: T): RefObject<T> {
  const ctx = requireActiveContext("useRef");
  const idx = ctx.hookIndex++;
  const existing = ctx.hooks[idx];

  if (existing !== undefined) {
    return assertHookTag(existing, "ref").ref as RefObject<T>;
  }

  const ref: RefObject<T> = { current: initialValue };
  ctx.hooks[idx] = { tag: "ref", ref: ref as RefObject<unknown> };
  return ref;
}

export function useMemo<T>(factory: () => T, deps: Deps): T {
  const ctx = requireActiveContext("useMemo");
  const idx = ctx.hookIndex++;
  const existing = ctx.hooks[idx];

  if (existing !== undefined) {
    const slot = assertHookTag(existing, "memo");
    if (!depsChanged(slot.deps, deps)) return slot.value as T;
    const nextValue = factory();
    slot.value = nextValue;
    slot.deps = deps;
    return nextValue;
  }

  const value = factory();
  ctx.hooks[idx] = { tag: "memo", value, deps };
  return value;
}

export function useCallback<T extends (...args: never[]) => unknown>(callback: T, deps: Deps): T {
  return useMemo(() => callback, deps);
}

function registerEffect(
  hookName: string,
  timing: EffectTiming,
  create: EffectCallback,
  deps: Deps,
): void {
  const ctx = requireActiveContext(hookName);
  const idx = ctx.hookIndex++;
  const existing = ctx.hooks[idx];

  if (existing !== undefined) {
    const rec = assertHookTag(existing, "effect").record;
    if (depsChanged(rec.deps, deps)) {
      rec.create = create;
      rec.deps = deps;
      rec.pending = true;
      ctx.queueEffect(rec);
    }
    return;
  }

  const record: EffectRecord = {
    timing,
    create,
    cleanup: undefined,
    deps,
    pending: true,
  };
  ctx.hooks[idx] = { tag: "effect", record };
  ctx.queueEffect(record);
}

export function useInsertionEffect(create: EffectCallback, deps?: readonly unknown[]): void {
  registerEffect("useInsertionEffect", "insertion", create, deps);
}

export function useLayoutEffect(create: EffectCallback, deps?: readonly unknown[]): void {
  registerEffect("useLayoutEffect", "layout", create, deps);
}

export function useEffect(create: EffectCallback, deps?: readonly unknown[]): void {
  registerEffect("useEffect", "passive", create, deps);
}

export function useContext<T>(context: Context<T>): T {
  const ctx = requireActiveContext("useContext");
  return ctx.readContext(context);
}

let clientIdCount = 0;

/** Root of the tree paths behind `useId`; the server and hydrating client must agree on it. */
export function rootTreePath(options: {
  readonly identifierPrefix?: string | undefined;
}): string {
  return `${options.identifierPrefix ?? ""}0`;
}

export function useId(): string {
  const ctx = requireActiveContext("useId");
  const idx = ctx.hookIndex++;
  const existing = ctx.hooks[idx];

  if (existing !== undefined) {
    return assertHookTag(existing, "id").value;
  }

  // Server and hydration derive ids from position. A client-only mount cannot: a new node can
  // take the position of one that moved and still holds its id, so it counts instead.
  const value =
    ctx.isServer === true
      ? `:r${ctx.treePath}-${ctx.idCounter++}:`
      : `:c${ctx.idPrefix ?? ""}${(clientIdCount++).toString(36)}:`;
  ctx.hooks[idx] = { tag: "id", value };
  return value;
}

export function useSyncExternalStore<T>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
  getServerSnapshot?: () => T,
): T {
  const ctx = requireActiveContext("useSyncExternalStore");
  const idx = ctx.hookIndex++;
  const existing = ctx.hooks[idx];
  const snapshot =
    ctx.isServer === true && getServerSnapshot !== undefined ? getServerSnapshot() : getSnapshot();

  if (existing !== undefined) {
    const slot = assertHookTag(existing, "syncStore");
    slot.snapshot = snapshot;
    slot.getSnapshot = getSnapshot;
    if (slot.subscribe !== subscribe) {
      slot.subscribe = subscribe;
      slot.record.pending = true;
      ctx.queueEffect(slot.record);
    }
    return snapshot;
  }

  const owner = ctx.owner;
  const slot: SyncStoreHook = {
    tag: "syncStore",
    snapshot,
    getSnapshot,
    subscribe,
    record: {
      timing: "layout",
      create(): EffectCleanup {
        const checkForUpdates = (): void => {
          const nextSnapshot = slot.getSnapshot();
          if (!Object.is(slot.snapshot, nextSnapshot)) {
            slot.snapshot = nextSnapshot;
            owner.scheduleUpdate("sync" as PriorityLane);
          }
        };
        const unsubscribe = slot.subscribe(checkForUpdates);
        checkForUpdates();
        return unsubscribe;
      },
      cleanup: undefined,
      deps: [],
      pending: true,
    },
  };
  ctx.hooks[idx] = slot;
  ctx.queueEffect(slot.record);

  return snapshot;
}

export function useImperativeHandle<T>(
  ref: RefTarget<T> | null | undefined,
  createHandle: () => T,
  deps?: readonly unknown[],
): void {
  useLayoutEffect(() => {
    if (ref === null || ref === undefined) return undefined;
    const handle = createHandle();
    if (typeof ref === "function") {
      const cleanup = ref(handle);
      return typeof cleanup === "function" ? cleanup : () => ref(null);
    }
    ref.current = handle;
    return () => {
      ref.current = null;
    };
  }, deps);
}

let inTransition = false;
let activeReverts: (() => void)[] | null = null;
let activeTypes: string[] | null = null;
let activeSubmit: {
  readonly channel: FormStatusChannel;
  readonly method: string;
  readonly action: FormStatus["action"];
  readonly event: unknown;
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
  activeSubmit = { channel, method, action, event };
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
  readonly result: unknown;
  readonly updated: boolean;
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
    if (published) submit?.channel.publish(IDLE_FORM_STATUS);
  };
  let result: unknown;
  try {
    result = scope();
  } catch (err) {
    inTransition = prev;
    activeReverts = prevReverts;
    activeTypes = prevTypes;
    transitionUpdated = prevUpdated;
    done();
    throw err;
  }
  const updated = transitionUpdated;
  inTransition = prev;
  activeReverts = prevReverts;
  activeTypes = prevTypes;
  transitionUpdated = prevUpdated || updated;
  if (isHookThenable(result)) {
    const prevented =
      submit !== null &&
      submit.event !== null &&
      typeof submit.event === "object" &&
      (submit.event as { readonly defaultPrevented?: boolean }).defaultPrevented === true;
    if (prevented && submit !== null) {
      published = true;
      submit.channel.publish({
        pending: true,
        data: null,
        method: submit.method,
        action: submit.action,
      });
    }
    if (local.length > 0 || published) result.then(done, done);
  } else if (local.length > 0) {
    queueMicrotask(done);
  }
  return { result, updated };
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

function isHookThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    value !== null &&
    (typeof value === "object" || typeof value === "function") &&
    typeof (value as PromiseLike<unknown>).then === "function"
  );
}

export type TransitionCallback = (() => void) | (() => PromiseLike<unknown>);

export function useTransition(): readonly [boolean, (scope: TransitionCallback) => void] {
  const [isPending, setIsPending] = useState(false);
  const tracker = useMemo(() => ({ active: 0 }), []);
  const start = useCallback(
    (scope: TransitionCallback): void => {
      tracker.active += 1;
      setIsPending(true);
      let result: unknown;
      try {
        result = runTransition(scope).result;
      } catch (err) {
        tracker.active -= 1;
        if (tracker.active === 0) setIsPending(false);
        throw err;
      }
      if (isHookThenable(result)) {
        const settle = (): void => {
          tracker.active -= 1;
          if (tracker.active === 0) setIsPending(false);
        };
        result.then(settle, settle);
      } else {
        tracker.active -= 1;
        if (tracker.active === 0) setIsPending(false);
      }
    },
    [tracker],
  );
  return [isPending, start];
}

export function useDeferredValue<T>(value: T, initialValue?: T): T {
  const hasInitial = initialValue !== undefined;
  const [deferred, setDeferred] = useState<T>(hasInitial ? initialValue : value);
  useEffect(() => {
    if (Object.is(deferred, value)) return;
    startTransition(() => {
      setDeferred(value);
    });
  }, [value, deferred]);
  return deferred;
}

let debugValueSink: ((value: unknown, treePath: string) => void) | null = null;

export function setDebugValueSink(sink: ((value: unknown, treePath: string) => void) | null): void {
  debugValueSink = sink;
}

export function useDebugValue<T>(value: T, format?: (value: T) => unknown): void {
  if (debugValueSink === null) return;
  debugValueSink(format !== undefined ? format(value) : value, activeContext?.treePath ?? "");
}

/**
 * React 19 `useEffectEvent`: returns a stable function reference that always reads
 * the latest render's closure without triggering effect re-runs.
 */
export function useEffectEvent<T extends (...args: never[]) => unknown>(handler: T): T {
  const box = useMemo(() => ({ fn: handler }), []);
  box.fn = handler;
  return useCallback(((...args: never[]) => box.fn(...args)) as T, [box]);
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
  state: TState;
  action: (state: TState, payload: TPayload) => TState | Promise<TState>;
  /** Each dispatch keeps the action that was current when it was made. */
  readonly pending: [ActionQueue<TState, TPayload>["action"], TPayload][];
}

function drainActions<TState, TPayload>(
  queue: ActionQueue<TState, TPayload>,
  done: (state: TState) => void,
  fail: (error: unknown) => void,
  warnOutsideTransition: boolean,
): void {
  const stop = (error: unknown): void => {
    queue.pending.length = 0;
    fail(error);
  };
  let entry = queue.pending[0];
  while (entry !== undefined) {
    let result: TState | Promise<TState>;
    try {
      result = entry[0](queue.state, entry[1]);
    } catch (error) {
      stop(error);
      return;
    }
    if (isHookThenable(result)) {
      if (warnOutsideTransition) {
        console.error(
          "An async function with useActionState was called outside of a transition. " +
            "This is likely not what you intended (for example, isPending will not update " +
            "correctly). Either call the returned function inside startTransition, or pass it " +
            "to an `action` or `formAction` prop.",
        );
      }
      result.then((next) => {
        queue.state = next as TState;
        queue.pending.shift();
        drainActions(queue, done, fail, warnOutsideTransition);
      }, stop);
      return;
    }
    queue.state = result;
    queue.pending.shift();
    entry = queue.pending[0];
  }
  done(queue.state);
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
  const queue = useMemo<ActionQueue<TState, TPayload>>(() => ({ state, action, pending: [] }), []);
  queue.action = action;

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
      if (queue.pending.push([queue.action, payload]) > 1) return;
      const commitInTransition = inTransition;
      setIsPending(true);
      drainActions(
        queue,
        (next) => {
          const finish = (): void => {
            setState(() => next);
            setIsPending(false);
          };
          if (commitInTransition) queueMicrotask(() => startTransition(finish));
          else finish();
        },
        (error) => {
          const fail = (): void => {
            setIsPending(false);
            setThrown({ value: error });
          };
          if (commitInTransition) queueMicrotask(() => startTransition(fail));
          else fail();
        },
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
  publish(next: FormStatus): void;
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
    publish: (next) => {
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

export function cleanupHooks(hooks: readonly HookSlot[]): void {
  for (const slot of hooks) {
    if (slot.tag === "effect" || slot.tag === "syncStore") {
      slot.record.pending = false;
      if (slot.record.cleanup !== undefined) {
        const fn = slot.record.cleanup;
        slot.record.cleanup = undefined;
        fn();
      }
    }
  }
}

export function resumeHooks(hooks: readonly HookSlot[], queue: (r: EffectRecord) => void): void {
  for (const s of hooks) {
    if (s.tag === "effect" || s.tag === "syncStore") {
      s.record.pending = true;
      queue(s.record);
    }
  }
}
