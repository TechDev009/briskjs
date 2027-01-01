import { type SafePropKey, needsUrlSanitizing } from "@briskjs/security";
import {
  EngineInvariantError,
  REACT_FRAGMENT_SYMBOL,
  REACT_PORTAL_SYMBOL,
  VNodeFlag,
  isEventPropName,
} from "@briskjs/shared";
import {
  type ClassComponentCtor,
  type Component,
  type SetStatePartial,
  mergeStatePartials,
  resolveDefaultProps,
  shallowEqualRecords,
} from "./class-component.ts";
import { type Context, isContextConsumer, isContextProvider } from "./context.ts";
import type {
  EventBoundary,
  HostConfig,
  HostTree,
  PriorityLane,
  RefCleanup,
  RefTarget,
  RenderNode,
  Scheduler,
} from "./contracts.ts";
import {
  type ActiveComponentContext,
  type EffectRecord,
  FORM_STATUS_CONTEXT,
  type FormStatus,
  type FormStatusChannel,
  type HookSlot,
  IDLE_FORM_STATUS,
  beginTransitionSuspense,
  cancelledOut,
  cleanupHooks,
  createFormStatusChannel,
  isInTransition,
  isRenderingTransition,
  isThenable,
  resumeHooks,
  rootTreePath,
  runTransition,
  runWithActiveSubmit,
  runWithHookContext,
  setRenderingTransition,
} from "./hooks.ts";
import { ERROR_BOUNDARY_SYMBOL, type ErrorBoundaryProps, type PortalVNode } from "./jsx-runtime.ts";
import {
  EMPTY_OBJECT,
  callWithContext,
  classOwner,
  readLegacyContext,
  withChildContext,
} from "./legacy.ts";
import { yieldToHost } from "./scheduler.ts";
import {
  ACTIVITY_HIDDEN_CONTEXT,
  HIDDEN_STYLE,
  STRICT_MODE_CONTEXT,
  SUSPENSE_LIST_CONTEXT,
  type SuspenseProps,
  getHydrationWrapperMode,
  use,
} from "./suspense.ts";
import {
  type CompiledBlockFactory,
  type CompiledBlockVNode,
  type VNode,
  type VNodeKey,
  type VNodeType,
  isForwardRefType,
  isLazyType,
  isMemoType,
  isVerifiedVNode,
  resolveFlags,
} from "./vnode.ts";

/** React's frame budget. */
const HYDRATION_SLICE_MS = 5;

const K_TEXT = 0;
const K_ELEMENT = 1;
const K_FRAGMENT = 2;
const K_PORTAL = 3;
const K_COMPILED = 4;
const K_SUSPENSE = 5;
const K_CLASS = 6;
const K_COMPONENT = 7;

export interface ReconcilerRoot {
  render(element: unknown): void;
  hydrate(
    element: unknown,
    onRecoverableError?: (error: unknown) => void,
    deferTarget?: unknown,
  ): boolean;
  sh(target: unknown, replay?: () => void): void;
  unmount(): void;
  flushSync(): void;
  rt(): unknown;
  /** What React 18's `render` returns: the root's class instance or DOM node. */
  pi(): unknown;
}

interface MountedText<TTextNode> {
  readonly k: typeof K_TEXT;
  key: VNodeKey;
  tx: string;
  el: TTextNode;
}

interface MountedElement<THostNode, TTextNode> {
  readonly k: typeof K_ELEMENT;
  key: VNodeKey;
  tg: string;
  props: Readonly<Record<string, unknown>>;
  ref: RefTarget<unknown> | null;
  rc: RefCleanup | undefined;
  el: THostNode;
  ch: MountedNode<THostNode, TTextNode>[];
  fc?: FormStatusChannel;
  h?: boolean;
  /** Hidden: its ref is not attached. */
  off?: boolean;
  /** The ref to hold once the attached one has been detached by the hide. */
  nr?: RefTarget<unknown> | null | undefined;
}

interface MountedFragment<THostNode, TTextNode> {
  readonly k: typeof K_FRAGMENT;
  key: VNodeKey;
  ch: MountedNode<THostNode, TTextNode>[];
  /** A list of children rather than a `<Fragment>` element. */
  im?: boolean;
  /** A wrapper with no element of its own: its children sit in the host parent. */
  vw?: boolean;
  /** `view-transition-name` for such a wrapper's nearest host elements. */
  vt?: string | undefined;
}

interface MountedPortal<THostNode, TTextNode> {
  readonly k: typeof K_PORTAL;
  key: VNodeKey;
  cn: THostNode;
  bd: EventBoundary;
  ch: MountedNode<THostNode, TTextNode>[];
}

interface MountedCompiledBlock<THostNode> {
  readonly k: typeof K_COMPILED;
  key: VNodeKey;
  fa: CompiledBlockFactory<THostNode>;
  bk: RenderNode<THostNode, readonly unknown[]>;
  sl: readonly unknown[];
}

interface MountedSuspense<THostNode, TTextNode> {
  readonly k: typeof K_SUSPENSE;
  readonly id: number;
  readonly tp: string;
  key: VNodeKey;
  props: SuspenseProps;
  cx: ReadonlyMap<symbol, unknown>;
  bd: EventBoundary | null;
  pa: THostNode;
  c: MountedNode<THostNode, TTextNode> | null;
  fb: MountedNode<THostNode, TTextNode> | null;
  h: Map<THostNode | TTextNode, unknown> | null;
  lv: boolean;
  sn: WeakSet<PromiseLike<unknown>>;
  hs?: 0 | 1 | 2;
  h0?: THostNode | TTextNode | null;
  h1?: THostNode | TTextNode | null;
  r?: number;
  p?: readonly [SuspenseProps | undefined, ReadonlyMap<symbol, unknown>] | undefined;
  /** An `<Activity>` whose content has been taken off screen. */
  of?: boolean;
}

interface MountedClassComponent<THostNode, TTextNode> {
  readonly k: typeof K_CLASS;
  readonly tp: string;
  key: VNodeKey;
  ct: ClassComponentCtor;
  it: Component<Record<string, unknown>, Record<string, unknown>>;
  props: Readonly<Record<string, unknown>>;
  /** The element's own props: identical ones mean the element was reused. */
  ep: Readonly<Record<string, unknown>>;
  /** `setState` calls not yet applied to `instance.state`. */
  q: SetStatePartial[];
  cb: (() => void)[];
  /** Skip `shouldComponentUpdate`: forced, or the last render did not finish. */
  f: boolean;
  ref: RefTarget<unknown> | null;
  rc: RefCleanup | undefined;
  /** Hidden: no ref, and `componentWillUnmount` has run or `componentDidMount` never did. */
  off?: boolean;
  nr?: RefTarget<unknown> | null | undefined;
  cx: ReadonlyMap<symbol, unknown>;
  bd: EventBoundary | null;
  pa: THostNode;
  c: MountedNode<THostNode, TTextNode> | null;
  d: boolean;
  lv: boolean;
}

interface MountedComponent<THostNode, TTextNode> {
  /** Hidden: its layout and passive effects are not running. */
  off?: boolean;
  readonly k: typeof K_COMPONENT;
  readonly id: number;
  readonly tp: string;
  key: VNodeKey;
  type: VNodeType;
  props: Readonly<Record<string, unknown>>;
  ref: RefTarget<unknown> | null;
  hk: HookSlot[];
  cx: ReadonlyMap<symbol, unknown>;
  bd: EventBoundary | null;
  pa: THostNode;
  c: MountedNode<THostNode, TTextNode> | null;
  d: boolean;
  lv: boolean;
  ec: boolean;
  ev: unknown;
  /** The contexts this component has read: only a change to one of these re-renders it. */
  rx?: Set<symbol>;
  rf?: boolean;
  pv?: ProvidedContext;
  /** The last render threw, so `props` are ahead of what is on screen. */
  st?: boolean;
}

type MountedNode<THostNode, TTextNode> =
  | MountedText<TTextNode>
  | MountedElement<THostNode, TTextNode>
  | MountedFragment<THostNode, TTextNode>
  | MountedPortal<THostNode, TTextNode>
  | MountedCompiledBlock<THostNode>
  | MountedSuspense<THostNode, TTextNode>
  | MountedClassComponent<THostNode, TTextNode>
  | MountedComponent<THostNode, TTextNode>;

type NormalizedChild = string | VNode | null;

interface ProvidedContext {
  readonly b: ReadonlyMap<symbol, unknown>;
  readonly v: unknown;
  readonly m: ReadonlyMap<symbol, unknown>;
}

/**
 * A provider hands down the same map until its value or the outer context changes, so that
 * re-rendering it does not re-render every consumer below.
 */
function provideContext(
  provider: { cx: ReadonlyMap<symbol, unknown>; pv?: ProvidedContext },
  id: symbol,
  value: unknown,
): ReadonlyMap<symbol, unknown> {
  const last = provider.pv;
  if (last !== undefined && last.b === provider.cx && Object.is(last.v, value)) {
    return last.m;
  }
  const map = new Map(provider.cx).set(id, value);
  provider.pv = { b: provider.cx, v: value, m: map };
  return map;
}

export interface ReconcilerHostHooks<THostNode> {
  /** `onRecoverableError`, for a render that succeeded when retried. */
  readonly ore?: ((error: unknown) => void) | undefined;
  /** Set for a React 18 legacy root, which never retries. */
  readonly nr?: boolean | undefined;
  readonly mp?: (
    container: THostNode,
    reactParentHost: THostNode,
    parentBoundary: EventBoundary | null,
  ) => EventBoundary;
  readonly mh?: (
    tag: string,
    hostNode: THostNode,
    props: Readonly<Record<string, unknown>>,
  ) => boolean;
  readonly oc?: ((error: unknown, info?: unknown) => void) | undefined;
  readonly ou?: ((error: unknown, info?: unknown) => void) | undefined;
  readonly oh?: ((node: unknown) => void) | undefined;
  readonly od?: ((node: unknown) => void) | undefined;
  readonly ic?: () => boolean;
  readonly identifierPrefix?: string | undefined;
  readonly sp?: (
    handler: ((target: unknown, replay?: (() => void) | false) => boolean) | undefined,
  ) => void;
  readonly cm?: () => void;
}

const MAX_RENDER_PASSES = 50;
let strictModeDoubleInvoke = false;

/**
 * Opt-in dev-mode StrictMode double-invoke for detecting impure component renders.
 * Default `false` (single boolean branch, zero allocation in production).
 */
export function setStrictModeDoubleInvoke(enabled: boolean): void {
  strictModeDoubleInvoke = enabled;
}

export function createReconciler<THostNode, TTextNode>(
  host: HostConfig<THostNode, TTextNode>,
  scheduler: Scheduler,
  hostHooks: ReconcilerHostHooks<THostNode> = {},
): { createRoot(container: THostNode): ReconcilerRoot } {
  let nextComponentId = 1;
  const rootPath = rootTreePath(hostHooks);

  function flattenChildren(input: unknown, out: NormalizedChild[]): void {
    if (isNil(input) || typeof input === "boolean") {
      out.push(null);
      return;
    }
    if (isTextVal(input)) {
      out.push(String(input));
      return;
    }
    if (Array.isArray(input)) {
      for (const item of input) flattenChildren(item, out);
      return;
    }
    if (isLazyType(input)) {
      flattenChildren(input._init(input._payload), out);
      return;
    }
    if (isThenable(input)) {
      flattenChildren(use(input), out);
      return;
    }
    if (isVerifiedVNode(input)) {
      out.push(input);
      return;
    }
    throw new EngineInvariantError("Unverified child.");
  }

  function normalizeChildren(raw: unknown): NormalizedChild[] {
    // As in React, an unkeyed fragment in a child position is just its children, so `<>{a}</>`,
    // `[a]` and `a` are the same thing and switching between them keeps state.
    const input = isUnkeyedFragment(raw) ? raw.props["children"] : raw;
    if (isNil(input) || typeof input === "boolean") return EMPTY_CHILDREN;
    if (isVerifiedVNode(input)) return [input];
    if (isTextVal(input)) return [String(input)];
    if (Array.isArray(input)) {
      let i = 0;
      for (; i < input.length; i += 1) {
        const it = input[i];
        if (!isVerifiedVNode(it) && typeof it !== "string" && it !== null) break;
      }
      if (i === input.length) return input as NormalizedChild[];
    }
    const out: NormalizedChild[] = [];
    flattenChildren(input, out);
    return out;
  }

  /**
   * The first or last node this subtree has in its host parent. Portals and hoisted elements
   * live elsewhere, so they never mark a position.
   */
  function edgeHostNode(
    node: MountedNode<THostNode, TTextNode> | null | undefined,
    last: boolean,
  ): THostNode | TTextNode | null {
    if (isNil(node)) return null;
    if (node.k === K_TEXT) return node.el;
    if (node.k === K_ELEMENT) return node.h === true ? null : node.el;
    if (node.k === K_COMPILED) return node.bk.firstHostNode();
    if (node.k === K_PORTAL) return null;
    if (node.k === K_COMPONENT || node.k === K_CLASS) return edgeHostNode(node.c, last);
    if (node.k === K_SUSPENSE) {
      if (node.hs === 1) {
        return (last ? (node.h0 !== null ? node.h1 : null) : node.h0) ?? null;
      }
      // Hidden content comes first, then the fallback that stands in for it.
      const [near, far] = last ? [node.fb, node.c] : [node.c, node.fb];
      return edgeHostNode(near, last) ?? edgeHostNode(far, last);
    }
    const list = node.ch;
    for (let i = 0; i < list.length; i += 1) {
      const found = edgeHostNode(list[last ? list.length - 1 - i : i], last);
      if (found !== null) return found;
    }
    return null;
  }

  function firstHostNode(
    node: MountedNode<THostNode, TTextNode> | null | undefined,
  ): THostNode | TTextNode | null {
    return edgeHostNode(node, false);
  }

  /**
   * Where `node` should insert: right after what it already shows. `anchor` only serves a
   * first mount, since a self-update is given none and a parent's may lie further along.
   */
  function positionAfter(
    node: MountedNode<THostNode, TTextNode>,
    anchor: THostNode | TTextNode | null,
  ): THostNode | TTextNode | null {
    const last = edgeHostNode(node, true);
    const sibling = host.siblingAfter ?? host.nextSibling;
    return last === null || sibling === undefined ? anchor : sibling.call(host, last);
  }

  /** Compiled blocks share the Fragment type, so the flags have to be checked too. */
  function isUnkeyedFragment(input: unknown): input is VNode {
    return (
      isVerifiedVNode(input) &&
      input.type === REACT_FRAGMENT_SYMBOL &&
      input.key === null &&
      (input.flags & VNodeFlag.CompiledBlock) === 0
    );
  }

  /** A `<Fragment>` element keeps an empty text node when it has nothing, to mark its place. */
  function fragmentChildren(input: unknown): NormalizedChild[] {
    return normalizeChildren(holdPlace(input)) as NormalizedChild[];
  }

  /** A component that shows nothing keeps an empty text node, so it can find its place again. */
  function holdPlace(out: unknown): unknown {
    if (isNil(out) || typeof out === "boolean") return "";
    if (Array.isArray(out)) return out.every((item) => holdPlace(item) === "") ? "" : out;
    if (!isVerifiedVNode(out)) return out;
    if (out.type === REACT_PORTAL_SYMBOL) return [out, ""];
    if (isUnkeyedFragment(out) && holdPlace(out.props["children"]) === "") return "";
    return out;
  }

  function applyRef(
    prevRef: RefTarget<unknown> | null,
    prevCleanup: RefCleanup | undefined,
    nextRef: RefTarget<unknown> | null,
    instance: unknown,
  ): RefCleanup | undefined {
    if (prevRef !== nextRef && prevRef !== null) {
      if (prevCleanup !== undefined) prevCleanup();
      else if (typeof prevRef === "function") prevRef(null);
      else prevRef.current = null;
    }

    if (nextRef === null) return undefined;
    if (prevRef === nextRef && instance !== null) return prevCleanup;

    if (typeof nextRef === "function") {
      const cleanup = nextRef(instance);
      return typeof cleanup === "function" ? cleanup : undefined;
    }
    nextRef.current = instance;
    return undefined;
  }

  function detachRef(ref: RefTarget<unknown> | null, cleanup: RefCleanup | undefined): void {
    applyRef(ref, cleanup, null, null);
  }

  function applyElementProps(
    hostNode: THostNode,
    prevProps: Readonly<Record<string, unknown>>,
    nextProps: Readonly<Record<string, unknown>>,
    tag?: string,
    hydrating = false,
  ): void {
    if (prevProps === nextProps) return;
    if (prevProps !== EMPTY_RECORD) {
      for (const rawKey in prevProps) {
        if (
          !isReservedProp(rawKey) &&
          nextProps[rawKey] === undefined &&
          prevProps[rawKey] !== undefined &&
          !Object.hasOwn(nextProps, rawKey) &&
          Object.hasOwn(prevProps, rawKey)
        ) {
          const safeKey = host.security.validatePropKey(rawKey);
          if (safeKey !== null) host.setProp(hostNode, safeKey, prevProps[rawKey], undefined);
        }
      }
    }

    for (const rawKey in nextProps) {
      if (isReservedProp(rawKey)) continue;
      const prevValue = prevProps[rawKey];
      const nextValue = nextProps[rawKey];
      if (Object.is(prevValue, nextValue)) continue;
      if (rawKey === "className") {
        if (!hydrating) host.setProp(hostNode, "className" as SafePropKey, prevValue, nextValue);
        continue;
      }
      if (!Object.hasOwn(nextProps, rawKey)) continue;

      const safeKey = host.security.validatePropKey(rawKey);
      if (safeKey === null) continue;

      if (rawKey === "dangerouslySetInnerHTML") {
        if (isNil(nextValue)) continue;
        if (!isNil(nextProps["children"])) {
          throw new EngineInvariantError(
            "Can only set one of `children` or `props.dangerouslySetInnerHTML`.",
          );
        }
        // As in React: the server's markup stays, with whatever is already mounted inside it.
        if (hydrating) continue;
        const htmlObj = nextValue as { readonly __html?: unknown };
        const rawHtml = typeof htmlObj.__html === "string" ? htmlObj.__html : "";
        if (tag === "style") {
          host.clearChildren?.(hostNode);
          host.insertBefore(hostNode, host.createText(rawHtml), null);
        } else {
          host.setTrustedHtml(hostNode, host.security.sanitizeHtml(rawHtml));
        }
        continue;
      }

      if (needsUrlSanitizing(rawKey, nextValue, tag)) {
        const safeUrl = host.security.sanitizeUrl(nextValue, rawKey, tag);
        host.setUrlProp(hostNode, safeKey, safeUrl);
        continue;
      }

      if (hydrating && rawKey !== "action" && rawKey !== "formAction" && !isEventPropName(rawKey)) {
        host.adoptProp?.(hostNode, safeKey, nextValue);
        continue;
      }

      host.setProp(hostNode, safeKey, prevValue, nextValue);
    }
  }

  function createEffectBuckets(): [EffectRecord[], EffectRecord[], EffectRecord[]] {
    return [[], [], []];
  }

  function flushEffectList(
    records: EffectRecord[],
    handle?: (record: EffectRecord, error: unknown) => boolean,
  ): void {
    // One throwing effect must not stop the others; what nothing handles is rethrown after.
    let unhandled: { readonly error: unknown } | null = null;
    const fail = (record: EffectRecord, error: unknown): void => {
      if (handle?.(record, error) !== true) unhandled ??= { error };
    };
    // As in React, every cleanup of a commit runs before any setup, so one component's setup
    // never finds a shared resource still held by another.
    for (const record of records) {
      if (record.pn && record.cl !== undefined) {
        const prevCleanup = record.cl;
        record.cl = undefined;
        try {
          prevCleanup();
        } catch (error) {
          fail(record, error);
        }
      }
    }
    for (const record of records) {
      if (!record.pn) continue;
      record.pn = false;
      try {
        const nextCleanup = record.cr();
        record.cl = typeof nextCleanup === "function" ? nextCleanup : undefined;
      } catch (error) {
        fail(record, error);
      }
    }
    if (unhandled !== null) throw (unhandled as { readonly error: unknown }).error;
  }

  const noSetup = (): void => {};

  function cleanupEffectList(records: EffectRecord[]): void {
    for (const record of records) {
      if (record.cl !== undefined) {
        const prevCleanup = record.cl;
        record.cl = undefined;
        prevCleanup();
      }
    }
  }

  function replayStrictEffects(layout: EffectRecord[], passive: EffectRecord[]): void {
    const lists = [layout, passive];
    for (const list of lists) cleanupEffectList(list);
    for (const list of lists) {
      for (const record of list) {
        const nextCleanup = record.cr();
        record.cl = typeof nextCleanup === "function" ? nextCleanup : undefined;
      }
    }
  }

  function createRoot(container: THostNode): ReconcilerRoot {
    let rootNode: MountedNode<THostNode, TTextNode> | null = null;
    const dirtyComponents = new Set<
      | MountedComponent<THostNode, TTextNode>
      | MountedClassComponent<THostNode, TTextNode>
      | MountedSuspense<THostNode, TTextNode>
    >();
    const continuousDirty = new Set<
      | MountedComponent<THostNode, TTextNode>
      | MountedClassComponent<THostNode, TTextNode>
      | MountedSuspense<THostNode, TTextNode>
    >();
    let pendingEffects = createEffectBuckets();
    let strictHydrateEffects: [EffectRecord[], EffectRecord[]] | null = null;
    let pendingRefs: (() => void)[] | null = null;
    /** Run before any attach, so no ref is set while another still holds the old node. */
    let pendingDetaches: (() => void)[] | null = null;
    let flushScheduled = false;
    let hydrationCursors: Map<THostNode, THostNode | TTextNode | null> | null = null;
    let pendingHydrations: MountedSuspense<THostNode, TTextNode>[] | null = null;
    /** Boundary comments hydration has taken: starts being hydrated, and ends already passed. */
    const claimedMarkers = new WeakSet<object>();
    const hiddenWrappers = new Set<MountedSuspense<THostNode, TTextNode>>();
    let sawDehydrated = false;
    /**
     * Set when hidden content may have changed. Walking it costs a visit per outermost node, so an
     * unrelated commit must not, as React does not.
     */
    let rehide = false;
    const namedWrappers = new Set<MountedFragment<THostNode, TTextNode>>();
    type HostValues = Map<THostNode | TTextNode, unknown>;
    let ihNode: MountedSuspense<THostNode, TTextNode> | null = null;
    let ihFailed: MountedSuspense<THostNode, TTextNode> | null = null;
    let deferBoundaries = false;
    let selectiveMode = false;
    let drainScheduled = false;
    const handleIh = (): boolean => {
      const target = ihNode;
      ihNode = null;
      resetPendingCommit();
      if (target === null) return false;
      if (hydrateBoundaryNow(target)) {
        ihFailed = target;
        return true;
      }
      return target.hs !== 1;
    };
    let pendingInsertIdx = -1;
    /** While the drain hydrates a boundary, when its slice ends; zero otherwise. */
    let sliceEnd = 0;
    /** Set while the list being mounted is all its element or boundary holds. */
    let whole = false;
    /** What a pass queued: three kinds of effect, refs, and two kinds of StrictMode replay. */
    type Queued = unknown[][];
    /** Children a slice left unhydrated: the rest of a list that is all its parent holds. */
    interface Segment {
      readonly pa: THostNode;
      readonly it: readonly NormalizedChild[];
      readonly o: MountedNode<THostNode, TTextNode>[];
      i: number;
      cur: THostNode | TTextNode | null;
      readonly an: THostNode | TTextNode | null;
      readonly cx: ReadonlyMap<symbol, unknown>;
      readonly bd: EventBoundary | null;
      readonly tp: string;
      readonly s: string;
      readonly eb: ErrorBoundaryNode | null;
      readonly sus: MountedSuspense<THostNode, TTextNode> | null;
      readonly ow: typeof classOwner.c;
      readonly sup: boolean;
      readonly q: Queued;
      readonly kids: Nested[];
    }
    /** A segment, and how long each of its parent's queues was when it was left. */
    type Nested = readonly [at: readonly number[], segment: Segment];
    /** A boundary with segments left. It stays uncommitted until the last one. */
    interface Tail {
      readonly b: MountedSuspense<THostNode, TTextNode>;
      /** What the first pass queued, set once that pass is over. */
      q?: Queued;
      readonly kids: Nested[];
      /** The `kids` of whatever is mounting now. */
      into: Nested[];
      readonly todo: Segment[];
      n: number;
      run: boolean;
    }
    let tail: Tail | null = null;
    let explicitPri = 2;
    let pendingReplay: { readonly t: unknown; readonly r: () => void } | null = null;
    let hydratingBoundary: MountedSuspense<THostNode, TTextNode> | null = null;
    /** Set while a suspended hydration unwinds, so the server's HTML survives for the retry. */
    let keepHostNodes = false;
    let hydrationPending = false;
    let hydrationReported = false;
    let pendingMismatch: Error | null = null;
    let lastThrown: PromiseLike<unknown> | null = null;
    let deferMismatch = false;
    let inClientFallback = false;
    let inSuspenseHydrate = false;
    let suppressHydration = false;
    let recoveryCaught = false;
    let errHandler: ((error: unknown) => void) | undefined;
    let pendingErrorHandler: ((error: unknown) => void) | undefined;
    type DirtyNode =
      | MountedComponent<THostNode, TTextNode>
      | MountedClassComponent<THostNode, TTextNode>
      | MountedSuspense<THostNode, TTextNode>;
    type ErrorBoundaryNode =
      | MountedComponent<THostNode, TTextNode>
      | MountedClassComponent<THostNode, TTextNode>;
    let activeErrorBoundary: ErrorBoundaryNode | null = null;
    const errorBoundaryOf = new WeakMap<object, ErrorBoundaryNode>();

    let activeSuspense: MountedSuspense<THostNode, TTextNode> | null = null;
    const suspenseOf = new WeakMap<object, MountedSuspense<THostNode, TTextNode>>();
    /** Boundaries showing a fallback for descendants that suspended while updating themselves. */
    const waitingOn = new Map<MountedSuspense<THostNode, TTextNode>, Set<DirtyNode>>();
    const transitionNodes = new WeakSet<object>();
    const transitionSuspenses = new WeakMap<object, () => void>();
    let transitionSuspensesCount = 0;
    let pendingFormResets: (() => void)[] | null = null;
    const nextSib = (n: THostNode | TTextNode): THostNode | TTextNode | null =>
      host.nextSibling?.(n) ?? null;

    function queueFormReset(fn: () => void, forceDefer = false): void {
      if (!forceDefer && transitionSuspensesCount === 0) {
        fn();
        return;
      }
      if (pendingFormResets === null) pendingFormResets = [fn];
      else pendingFormResets.push(fn);
    }

    function recordBoundaries(node: object): void {
      if (activeErrorBoundary !== null) errorBoundaryOf.set(node, activeErrorBoundary);
      if (activeSuspense !== null) suspenseOf.set(node, activeSuspense);
    }

    function emitCaught(err: unknown, componentStack: string): void {
      recoveryCaught = true;
      hostHooks.oc?.(err, { componentStack });
    }

    function handleClassError(
      cls: MountedClassComponent<THostNode, TTextNode>,
      err: unknown,
      stack = cls.tp,
    ): boolean {
      const { getDerivedStateFromError: gds } = cls.ct;
      const didCatch = cls.it.componentDidCatch;
      if (typeof gds !== "function" && typeof didCatch !== "function") return false;
      if (typeof gds === "function") {
        const d = gds(err);
        if (d !== null) cls.it.state = { ...cls.it.state, ...d };
      }
      didCatch?.call(cls.it, err, { componentStack: stack });
      cls.it.state = applyStateQueue(cls, cls.it.state, cls.props);
      cls.f = true;
      emitCaught(err, stack);
      return true;
    }

    /** `source` is whatever was registered with `recordBoundaries`. */
    function bubbleErrorToBoundary(source: object, err: unknown): boolean {
      const stack = (source as { readonly tp?: string }).tp;
      for (
        let cur = errorBoundaryOf.get(source);
        cur !== undefined;
        cur = errorBoundaryOf.get(cur)
      ) {
        if (!cur.lv) continue;
        const componentStack = stack ?? cur.tp;
        if (cur.k === K_COMPONENT) {
          cur.ec = true;
          cur.ev = err;
          emitCaught(err, componentStack);
        } else if (!handleClassError(cur, err, componentStack)) {
          continue;
        }
        scheduleDirtyNode(cur, "default");
        return true;
      }
      return false;
    }

    function actionErrorHandler(): (error: unknown) => boolean {
      const source = {};
      recordBoundaries(source);
      return (error) => bubbleErrorToBoundary(source, error);
    }

    function scheduleRef(
      node: {
        ref: RefTarget<unknown> | null;
        rc: RefCleanup | undefined;
        lv?: boolean;
        off?: boolean;
        nr?: RefTarget<unknown> | null | undefined;
      },
      nextRef: RefTarget<unknown> | null,
      instance: unknown,
      hidden: boolean,
    ): void {
      if (hidden || node.off === true) {
        // Attached means the hide is in this very commit: it detaches, then takes the new ref.
        if (node.off !== true && node.ref !== null) node.nr = nextRef;
        else {
          node.ref = nextRef;
          node.off = true;
        }
        return;
      }
      const prevRef = node.ref;
      const prevCleanup = node.rc;
      node.ref = nextRef;
      node.rc = undefined;
      if (pendingRefs === null) pendingRefs = [];
      if (prevRef !== null && prevRef !== nextRef) {
        if (pendingDetaches === null) pendingDetaches = [];
        pendingDetaches.push(() => detachRef(prevRef, prevCleanup));
      }
      pendingRefs.push(() => {
        if (node.lv !== false && node.ref === nextRef) {
          node.rc = applyRef(null, undefined, nextRef, instance);
        }
      });
    }

    const MISMATCH = Symbol();
    function flushMismatch(): void {
      if (deferMismatch) {
        deferMismatch = false;
        return;
      }
      if (pendingMismatch !== null) {
        const e = pendingMismatch;
        pendingMismatch = null;
        errHandler?.(e);
      }
    }
    function reportHydrationMismatch(isText = false): void {
      if (!hydrationReported) {
        hydrationReported = true;
        pendingMismatch = new Error(
          `Hydration failed because the server rendered ${isText ? "text" : "HTML"} didn't match the client.`,
        );
      }
      if (inSuspenseHydrate || pendingHydrations !== null) throw MISMATCH;
    }

    /**
     * Where a node the server never wrote goes: before the cursor, and before any boundary comments
     * hydration has not passed. Appending would let a later sibling read it as extra server content.
     */
    function hydrationInsertionPoint(parent: THostNode): THostNode | TTextNode | null {
      const cursor = hydrationCursors?.get(parent) ?? null;
      let comments: THostNode | TTextNode | null = null;
      let cur: THostNode | TTextNode | null = host.rawFirstChild?.(parent) ?? null;
      for (; cur !== null && cur !== cursor; cur = host.siblingAfter?.(cur) ?? null) {
        const passed = host.commentData?.(cur) == null || claimedMarkers.has(cur as object);
        comments = passed ? null : (comments ?? cur);
      }
      return comments ?? cursor;
    }

    function trimHydrationSiblings(parent: THostNode): void {
      if (hydrationCursors === null) return;
      let leftover: THostNode | TTextNode | null = hydrationCursors.get(parent) ?? null;
      hydrationCursors.delete(parent);
      if (leftover === null) return;
      reportHydrationMismatch();
      while (leftover !== null) {
        const next: THostNode | TTextNode | null = nextSib(leftover);
        host.removeNode(leftover);
        leftover = next;
      }
    }

    function qe(record: EffectRecord): void {
      recordBoundaries(record);
      pendingEffects[record.tm].push(record);
    }

    /** Passive cleanups of unmounted components. */
    let lateCleanups: EffectRecord[] = [];

    function cleanUpLater(record: EffectRecord): void {
      // With nothing left to set up, `flushEffectList` only runs the cleanup.
      record.cr = noSetup;
      record.pn = true;
      if (lateCleanups.push(record) === 1) scheduler.schedule("default", runLateCleanups);
    }

    function runLateCleanups(): void {
      const batch = lateCleanups;
      lateCleanups = [];
      try {
        flushEffectList(batch, bubbleErrorToBoundary);
      } catch (err) {
        reportUncaughtError(err);
      }
    }

    function commitEffects(): void {
      const buckets = pendingEffects;
      pendingEffects = createEffectBuckets();
      const strictBatch = strictHydrateEffects;
      strictHydrateEffects = null;
      flushEffectList(buckets[0], bubbleErrorToBoundary);
      if (buckets[2].length > 0) {
        const passiveBatch = buckets[2];
        scheduler.schedule("default", () => {
          guarded(() => {
            flushEffectList(passiveBatch, bubbleErrorToBoundary);
            if (strictBatch !== null && (strictBatch[0].length > 0 || strictBatch[1].length > 0)) {
              replayStrictEffects(strictBatch[0], strictBatch[1]);
            }
          });
        });
      } else if (strictBatch !== null && strictBatch[0].length > 0) {
        replayStrictEffects(strictBatch[0], strictBatch[1]);
      }
      const detaches = pendingDetaches;
      if (detaches !== null) {
        pendingDetaches = null;
        for (const run of detaches) run();
      }
      const refs = pendingRefs;
      if (refs !== null) {
        pendingRefs = null;
        for (const run of refs) run();
      }
      for (const node of hiddenWrappers) {
        if (isHid(node.props)) continue;
        // Like React, a reveal waits until everything inside has hydrated.
        sawDehydrated = false;
        hideSuspendedElements(node.c as MountedNode<THostNode, TTextNode>, node.h as HostValues);
        if (!sawDehydrated) {
          hiddenWrappers.delete(node);
          restoreSuspendedElements(node);
        }
      }
      // After the reveals, so showing an outer wrapper cannot undo an inner one.
      if (rehide) {
        rehide = false;
        for (const node of hiddenWrappers) {
          hideSuspendedElements(node.c as MountedNode<THostNode, TTextNode>, node.h as HostValues);
        }
      }
      // Each commit, since a child can swap its elements on its own. Before layout effects.
      namedWrappers.forEach(nameHostNodes);
      flushEffectList(buckets[1], bubbleErrorToBoundary);
      flushMismatch();
      hostHooks.cm?.();
    }

    /** Whether `node` is in hidden content, which renders later at low priority. */
    const offscreen = (node: DirtyNode): boolean =>
      isHidden(node.cx) ||
      (node.k === K_SUSPENSE ? isAct(node) && isHid(node.props) : node.off === true);

    const idleNodes = new Set<DirtyNode>();
    let idleScheduled = false;
    /** Set while hidden content renders. */
    let idle = false;

    function scheduleIdle(node: DirtyNode): void {
      idleNodes.add(node);
      if (idleScheduled) return;
      idleScheduled = true;
      setTimeout(() => {
        idleScheduled = false;
        guarded(() => {
          for (const next of idleNodes) dirtyComponents.add(next);
          idleNodes.clear();
          idle = true;
          try {
            flushDirtyComponents();
          } finally {
            idle = false;
          }
        });
      }, 0);
    }

    function inBoundary(source: object, run: () => void): void {
      try {
        run();
      } catch (err) {
        if (!bubbleErrorToBoundary(source, err)) reportUncaughtError(err);
      }
    }

    function takeRef(node: {
      ref: RefTarget<unknown> | null;
      rc: RefCleanup | undefined;
      off?: boolean;
      nr?: RefTarget<unknown> | null | undefined;
    }): void {
      if (node.off !== true) detachRef(node.ref, node.rc);
      node.off = true;
      node.rc = undefined;
      if (node.nr !== undefined) node.ref = node.nr;
      node.nr = undefined;
    }

    /**
     * React's "disappear": what a subtree loses on hide, parents first. Refs are detached, classes
     * are told they unmount and effects are cleaned up, while state and DOM stay.
     */
    function disappear(node: MountedNode<THostNode, TTextNode> | null | undefined): void {
      if (node == null || node.k === K_TEXT || node.k === K_COMPILED) return;
      if (node.k === K_ELEMENT || node.k === K_FRAGMENT || node.k === K_PORTAL) {
        if (node.k === K_ELEMENT) takeRef(node);
        for (const child of node.ch) disappear(child);
        return;
      }
      if (node.k === K_SUSPENSE) {
        if (isAct(node) && isHid(node.props)) return;
        disappear(node.c);
        disappear(node.fb);
        return;
      }
      if (node.off !== true) {
        if (node.k === K_CLASS) {
          takeRef(node);
          inBoundary(node, () => node.it.componentWillUnmount?.());
        } else {
          node.off = true;
          inBoundary(node, () => cleanupHooks(node.hk, cleanPassiveLater, 1));
        }
      }
      disappear(node.c);
    }

    /** A passive cleanup runs after the commit, and the effect stays resumable. */
    function cleanPassiveLater(record: EffectRecord): void {
      const later: EffectRecord = { tm: 2, cr: noSetup, cl: record.cl, dp: undefined, pn: false };
      record.cl = undefined;
      const boundary = errorBoundaryOf.get(record);
      if (boundary !== undefined) errorBoundaryOf.set(later, boundary);
      cleanUpLater(later);
    }

    function attachLater(
      node: { ref: RefTarget<unknown> | null; rc: RefCleanup | undefined; off?: boolean },
      instance: unknown,
    ): void {
      queueLayout(() => {
        if (node.off !== true && node.ref !== null) {
          node.rc = applyRef(null, undefined, node.ref, instance);
        }
      });
    }

    /** The reverse of `disappear`, queued children first as React runs it. */
    function reappear(node: MountedNode<THostNode, TTextNode> | null | undefined): void {
      if (node == null || node.k === K_TEXT || node.k === K_COMPILED) return;
      if (node.k === K_ELEMENT || node.k === K_FRAGMENT || node.k === K_PORTAL) {
        for (const child of node.ch) reappear(child);
        if (node.k === K_ELEMENT && node.off === true) {
          node.off = false;
          if (node.ref !== null) attachLater(node, node.el);
        }
        return;
      }
      if (node.k === K_SUSPENSE) {
        if (isAct(node) && isHid(node.props)) return;
        reappear(node.c);
        reappear(node.fb);
        return;
      }
      reappear(node.c);
      if (node.off !== true) return;
      node.off = false;
      const previous = activeErrorBoundary;
      activeErrorBoundary = errorBoundaryOf.get(node) ?? null;
      if (node.k === K_COMPONENT) {
        resumeHooks(node.hk, qe);
      } else {
        const instance = node.it;
        if (typeof instance.componentDidMount === "function") {
          queueLayout(() => instance.componentDidMount?.());
        }
        if (node.ref !== null) attachLater(node, instance);
      }
      activeErrorBoundary = previous;
    }

    function scheduleDirtyNode(node: DirtyNode, lane: PriorityLane): void {
      if (!node.lv) return;
      if (node.k !== K_SUSPENSE) node.d = true;
      if (lane === "transition") transitionNodes.add(node);
      else transitionNodes.delete(node);
      if (offscreen(node)) {
        scheduleIdle(node);
        return;
      }

      if (hostHooks.ic?.()) {
        continuousDirty.add(node);
        void Promise.resolve().then(() => {
          if (continuousDirty.size === 0) return;
          for (const n of continuousDirty) dirtyComponents.add(n);
          continuousDirty.clear();
          guarded(flushDirtyComponents);
        });
        return;
      }

      dirtyComponents.add(node);

      if (!flushScheduled) {
        flushScheduled = true;
        scheduler.schedule(lane, () => {
          flushScheduled = false;
          guarded(flushDirtyComponents);
        });
      }
    }

    /** Work nobody is waiting on: an error would otherwise escape as a stray rejection. */
    function guarded(work: () => void): void {
      try {
        work();
      } catch (err) {
        failRoot(err);
        const { reportError } = globalThis as { reportError?: (error: unknown) => void };
        if (hostHooks.ou !== undefined) reportUncaughtError(err);
        else if (reportError !== undefined) reportError(err);
        else throw err;
      }
    }

    const TOO_MANY_RENDERS =
      "Too many re-renders. React limits the number of renders to prevent an infinite loop.";

    function flushDirtyComponents(): void {
      hydrateTail(Number.POSITIVE_INFINITY);
      let passes = 0;
      while (dirtyComponents.size > 0) {
        passes += 1;
        if (passes > MAX_RENDER_PASSES) {
          // Dropped first: left queued, the next flush retries them and throws forever.
          for (const node of dirtyComponents) {
            if (node.k !== K_SUSPENSE) node.d = false;
          }
          dirtyComponents.clear();
          throw new EngineInvariantError(TOO_MANY_RENDERS);
        }
        const batch = Array.from(dirtyComponents);
        dirtyComponents.clear();
        const own = new Map<DirtyNode, ReturnType<typeof createEffectBuckets>>();
        if (batch.length > 1) {
          batch.sort((a, b) => Number(transitionNodes.has(a)) - Number(transitionNodes.has(b)));
        }
        for (const node of batch) {
          if (!node.lv) continue;
          const prevEB = activeErrorBoundary;
          const prevSuspense = activeSuspense;
          const prevTrans = setRenderingTransition(transitionNodes.has(node));
          activeErrorBoundary = errorBoundaryOf.get(node) ?? null;
          activeSuspense = suspenseOf.get(node) ?? null;
          let suspended = false;
          const shared = pendingEffects;
          if (batch.length > 1) pendingEffects = createEffectBuckets();
          try {
            if (node.k === K_SUSPENSE) {
              node.c = renderSuspenseChild(node, null);
            } else if (!node.d) {
              continue;
            } else if (node.k === K_CLASS) {
              updateClass(node, node.props, null);
            } else {
              node.d = false;
              if (!cancelledOut(node.hk)) node.c = renderComponentChild(node, null);
            }
            if (activeSuspense !== null) waitingOn.get(activeSuspense)?.delete(node);
          } catch (err) {
            if (ihNode !== null && err === ihNode) {
              if (handleIh()) {
                if (node.k !== K_SUSPENSE) node.d = true;
                dirtyComponents.add(node);
                passes -= 1;
                suspended = true;
              }
              continue;
            }
            // A boundary inside the hidden tree handles it there, as usual.
            const handler = (isThenable(err) ? suspenseOf : errorBoundaryOf).get(node);
            if (idle && offscreen(node) && (handler === undefined || !isHidden(handler.cx))) {
              // As in React, hidden content shows no fallback and reports no error until shown.
              if (node.k !== K_SUSPENSE) node.d = true;
              if (isThenable(err)) {
                const wake = (): void => scheduleDirtyNode(node, "default");
                err.then(wake, wake);
              }
              continue;
            }
            if (isThenable(err)) {
              suspended = true;
              suspendUpdate(node, err);
              continue;
            }
            if (!bubbleErrorToBoundary(node, err)) {
              throw err;
            }
          } finally {
            if (!suspended) {
              const finish = transitionSuspenses.get(node);
              if (finish !== undefined) {
                transitionSuspenses.delete(node);
                finish();
              }
            }
            setRenderingTransition(prevTrans);
            activeErrorBoundary = prevEB;
            activeSuspense = prevSuspense;
            if (batch.length > 1) {
              if (pendingEffects.some((list) => list.length > 0)) own.set(node, pendingEffects);
              pendingEffects = shared;
            }
          }
        }
        if (own.size > 0) queueInCommitOrder(own);
        revealSettled();
        commitEffects();
        if (transitionSuspensesCount === 0 && pendingFormResets !== null) {
          const resets = pendingFormResets;
          pendingFormResets = null;
          for (const fn of resets) fn();
        }
      }
    }

    /**
     * Components updated apart from each other queued their effects in update order. React runs
     * them in tree order, children first, so a parent's effect can read what a child's did.
     */
    function queueInCommitOrder(own: Map<DirtyNode, ReturnType<typeof createEffectBuckets>>): void {
      const queue = (node: DirtyNode): void => {
        const buckets = own.get(node);
        if (buckets === undefined) return;
        own.delete(node);
        buckets.forEach((records, timing) => {
          for (const record of records) pendingEffects[timing as 0 | 1 | 2].push(record);
        });
      };
      const walk = (node: MountedNode<THostNode, TTextNode> | null | undefined): void => {
        // The last one left goes at the end wherever it is, so the search can stop.
        if (node == null || own.size < 2 || node.k === K_TEXT || node.k === K_COMPILED) return;
        if (node.k === K_ELEMENT || node.k === K_FRAGMENT || node.k === K_PORTAL) {
          for (const child of node.ch) walk(child);
          return;
        }
        walk(node.c);
        if (node.k === K_SUSPENSE) walk(node.fb);
        queue(node);
      };
      walk(rootNode);
      for (const node of own.keys()) queue(node);
    }

    /** A transition keeps what is on screen; any other update shows the nearest fallback. */
    function suspendUpdate(node: DirtyNode, thrown: PromiseLike<unknown>): void {
      const lane = transitionNodes.has(node) ? "transition" : "default";
      if (node.k !== K_SUSPENSE) node.d = true;
      if (lane === "transition" && !transitionSuspenses.has(node)) {
        transitionSuspensesCount += 1;
        transitionSuspenses.set(node, () => {
          transitionSuspensesCount -= 1;
        });
      }
      const wake = (): void => scheduleDirtyNode(node, lane);
      thrown.then(wake, wake);
      const boundary = suspenseOf.get(node);
      if (boundary === undefined || !boundary.lv) return;
      if (lane === "transition") {
        prewarmSuspenseTree(boundary.props.fallback, boundary.cx, `${boundary.tp}.sf`, () => {});
        return;
      }
      let nodes = waitingOn.get(boundary);
      if (nodes === undefined) {
        nodes = new Set();
        waitingOn.set(boundary, nodes);
      }
      nodes.add(node);
      showFallback(boundary, positionAfter(boundary, null));
      const wakeB = (p: PromiseLike<unknown>): void => wakeSuspense(boundary, p);
      if (node.k === K_COMPONENT && boundary.c === node) {
        prewarmComponent(node.type, node.props, node.ref, node.hk, node.cx, node.tp, wakeB);
      } else {
        prewarmSuspenseTree(boundary.props.children, boundary.cx, boundary.tp, wakeB);
      }
    }

    function revealSettled(): void {
      for (const [boundary, nodes] of waitingOn) {
        for (const node of nodes) if (!node.lv) nodes.delete(node);
        if (nodes.size > 0) continue;
        waitingOn.delete(boundary);
        if (!boundary.lv) continue;
        restoreSuspendedElements(boundary);
      }
    }

    function patchOwner(
      owner: DirtyNode,
      prev: MountedNode<THostNode, TTextNode> | null,
      raw: unknown,
      anchor: THostNode | TTextNode | null,
      suffix: string,
      ctxMap: ReadonlyMap<symbol, unknown> = owner.cx,
    ): MountedNode<THostNode, TTextNode> | null {
      return patchSingleChild(
        owner.pa,
        prev,
        holdPlace(raw),
        anchor,
        ctxMap,
        owner.bd,
        `${owner.tp}${suffix}`,
      );
    }

    function showFallback(
      node: MountedSuspense<THostNode, TTextNode>,
      at: THostNode | TTextNode | null,
    ): void {
      if (node.c !== null || node.hs === 1) {
        if (node.h === null) node.h = new Map();
        hideSuspendedElements(node.c ?? node, node.h);
      }
      const prevSuspense = activeSuspense;
      activeSuspense = suspenseOf.get(node) ?? null;
      try {
        node.fb = patchOwner(node, node.fb, node.props.fallback, at, ".sf");
      } finally {
        activeSuspense = prevSuspense;
      }
    }

    function invokeFunctionType(
      type: VNodeType,
      props: Readonly<Record<string, unknown>>,
      ref: RefTarget<unknown> | null,
      contextMap: ReadonlyMap<symbol, unknown>,
    ): unknown {
      if (isForwardRefType(type)) {
        return type.render(props, ref);
      }
      if (isMemoType(type)) {
        return invokeFunctionType(type.type, props, ref, contextMap);
      }
      if (isLazyType(type)) {
        return invokeFunctionType(type._init(type._payload) as VNodeType, props, ref, contextMap);
      }
      if (typeof type === "function") {
        // React 19 passes `ref` inside props when present so function components can accept ref directly.
        const callProps = ref !== null ? { ...props, ref } : props;
        return callWithContext(type, callProps, contextMap);
      }
      throw new EngineInvariantError("Not callable.");
    }

    /**
     * As React does under `createRoot`, a render that threw runs once more before the error counts:
     * a read of changing outside data can fail once and then succeed.
     */
    function withRetry<T>(render: () => T, reset?: () => void): T {
      try {
        return render();
      } catch (error) {
        if (isThenable(error) || hydrationCursors !== null || hostHooks.nr === true) throw error;
        reset?.();
        const out = render();
        queueMicrotask(() => reportRecovered(error));
        return out;
      }
    }

    function reportRecovered(cause: unknown): void {
      const error = new Error(
        "A render failed, and React was able to recover by rendering it again.",
        { cause },
      );
      const report =
        hostHooks.ore ?? (globalThis as { reportError?: (e: unknown) => void }).reportError;
      report?.(error);
    }

    let lastOwnEffects: EffectRecord[] | undefined;

    function renderComponentOutput(comp: MountedComponent<THostNode, TTextNode>): unknown {
      let ownEffects: EffectRecord[] | undefined;
      let rendering = true;
      let renderUpdated = false;
      const hb = hydratingBoundary;
      lastOwnEffects = undefined;
      const activeCtx: ActiveComponentContext = {
        ow: {
          id: comp.id,
          scheduleUpdate(lane: PriorityLane): void {
            if (rendering) {
              renderUpdated = true;
              return;
            }
            if (!comp.lv && hb !== null && hb.lv && hb.hs === 1) {
              scheduleDrain();
              return;
            }
            scheduleDirtyNode(comp, lane);
          },
        },
        tp: comp.tp,
        hk: comp.hk,
        hi: 0,
        ic: 0,
        sv: hydrationCursors !== null,
        ip: hostHooks.identifierPrefix,
        rc<T>(ctx: Context<T>): T {
          comp.rx ??= new Set();
          comp.rx.add(ctx._id);
          if (ctx._id === FORM_STATUS_CONTEXT._id) comp.rf = true;
          return readCtx(comp.cx, ctx);
        },
        qe(record: EffectRecord): void {
          if (ownEffects === undefined) ownEffects = [record];
          else ownEffects.push(record);
        },
      };
      const invoke = (): unknown => {
        activeCtx.hi = 0;
        activeCtx.ic = 0;
        return invokeFunctionType(comp.type, comp.props, comp.ref, comp.cx);
      };
      // A failed first render leaves no hooks behind, as in React.
      const forget =
        comp.hk.length === 0
          ? (): void => {
              comp.hk.length = 0;
              ownEffects = undefined;
            }
          : undefined;
      try {
        const rendered = runWithHookContext(activeCtx, () => {
          for (let passes = 0; ; passes += 1) {
            if (passes >= MAX_RENDER_PASSES) throw new EngineInvariantError(TOO_MANY_RENDERS);
            renderUpdated = false;
            if (strictModeDoubleInvoke) invoke();
            const out = withRetry(invoke, forget);
            if (renderUpdated) continue;
            // An effect queued by an earlier pass is not queued again, so all passes are kept.
            if (passes > 0) ownEffects = inHookOrder(comp.hk, ownEffects);
            return out;
          }
        });
        lastOwnEffects = ownEffects;
        return rendered;
      } finally {
        rendering = false;
      }
    }

    function renderErrorBoundary(
      comp: MountedComponent<THostNode, TTextNode>,
      ebProps: ErrorBoundaryProps,
      anchor: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      const renderFallback = (err: unknown): MountedNode<THostNode, TTextNode> | null => {
        const fallbackOutput =
          typeof ebProps.fallback === "function"
            ? (ebProps.fallback as (e: unknown) => unknown)(err)
            : ebProps.fallback;
        return patchOwner(comp, comp.c, fallbackOutput, anchor, ".fb");
      };

      if (comp.ec) {
        return renderFallback(comp.ev);
      }
      const prevEB = activeErrorBoundary;
      activeErrorBoundary = comp;
      try {
        return patchOwner(comp, comp.c, ebProps.children, anchor, ".eb");
      } catch (err) {
        if (isThenable(err)) throw err;
        comp.ec = true;
        comp.ev = err;
        ebProps.onError?.(err);
        emitCaught(err, comp.tp);
        return renderFallback(err);
      } finally {
        activeErrorBoundary = prevEB;
      }
    }

    function markSubtreeStale(mounted: MountedNode<THostNode, TTextNode>): void {
      if (mounted.k === K_COMPONENT) {
        mounted.st = true;
        if (mounted.c !== null) markSubtreeStale(mounted.c);
      } else if (mounted.k === K_FRAGMENT || mounted.k === K_ELEMENT) {
        for (const child of mounted.ch) {
          if (child !== undefined) markSubtreeStale(child);
        }
      } else if (
        mounted.k !== K_TEXT &&
        mounted.k !== K_COMPILED &&
        mounted.k !== K_PORTAL &&
        mounted.c !== null
      ) {
        markSubtreeStale(mounted.c);
      }
    }

    /** Names the nearest host nodes, suffixed to stay unique. A nested named wrapper keeps its own. */
    function nameHostNodes(wrapper: MountedFragment<THostNode, TTextNode>): void {
      let count = 0;
      const visit = (node: MountedNode<THostNode, TTextNode> | null | undefined): void => {
        if (!node || node.k === K_TEXT || node.k === K_PORTAL) return;
        if (node.k === K_FRAGMENT) {
          if (!node.vt) node.ch.forEach(visit);
        } else if (node.k === K_ELEMENT || node.k === K_COMPILED) {
          const el = node.k === K_ELEMENT ? node.el : node.bk.firstHostNode();
          host.setProp(el as THostNode, "style" as SafePropKey, undefined, {
            viewTransitionName: count ? `${wrapper.vt}_${count}` : wrapper.vt,
          });
          count += 1;
        } else {
          visit((node.k === K_SUSPENSE && node.fb) || node.c);
        }
      };
      wrapper.ch.forEach(visit);
    }

    /** The inline `display` of a host element, on a host that has styles. */
    const displayOf = (el: THostNode | TTextNode): string | undefined =>
      (el as { readonly style?: { readonly display?: string } }).style?.display;

    function hideSuspendedElements(
      mounted: MountedNode<THostNode, TTextNode>,
      saved?: Map<THostNode | TTextNode, unknown>,
    ): void {
      const save = (el: THostNode | TTextNode, val: unknown): void => {
        if (saved) saved.set(el, val);
        if (activeSuspense?.h !== saved) activeSuspense?.h?.delete(el);
      };
      // Hiding again is how a patch that overwrote a hidden value is undone: only detach refs once.
      if (mounted.k === K_ELEMENT && !mounted.h) {
        const first = !saved?.has(mounted.el);
        // The node, not its display: the reveal restores whatever the props say by then.
        if (first) save(mounted.el, mounted);
        // Every commit comes through here, so an element still hidden is not written again.
        if (first || displayOf(mounted.el) !== "none") {
          host.setProp(mounted.el, "style" as SafePropKey, undefined, HIDDEN_STYLE);
        }
        if (first && mounted.ref !== null && mounted.off !== true) {
          detachRef(mounted.ref, mounted.rc);
          mounted.rc = undefined;
        }
        return;
      }
      if (mounted.k === K_TEXT) {
        if (!saved?.has(mounted.el)) save(mounted.el, mounted);
        if ((mounted.el as { readonly nodeValue?: string }).nodeValue !== "") {
          host.setText(mounted.el, "");
        }
        return;
      }
      if (mounted.k === K_SUSPENSE && mounted.hs === 1) {
        sawDehydrated = true;
        if (mounted.h !== null && mounted.h !== saved) return;
        const sib = host.siblingAfter;
        const start = mounted.h0 ?? null;
        if (sib !== undefined && start !== null) {
          for (
            let cur: THostNode | TTextNode | null = sib.call(host, start);
            cur !== null && cur !== mounted.h1;
            cur = sib.call(host, cur)
          ) {
            if (saved?.has(cur)) continue;
            if (host.isTextNode?.(cur)) {
              save(cur, {
                k: K_TEXT,
                el: cur,
                tx: (cur as { readonly nodeValue?: string }).nodeValue ?? "",
              });
              host.setText(cur, "");
            } else if (host.commentData?.(cur) === null) {
              save(cur, undefined);
              // Not yet hydrated: React hides this without `!important`.
              host.setProp(cur as THostNode, "style" as SafePropKey, undefined, {
                display: "none",
              });
            }
          }
        }
        return;
      }
      if (mounted.k === K_COMPILED) {
        const el = mounted.bk.firstHostNode();
        if (el === null) return;
        if (!saved?.has(el)) save(el, displayOf(el) || undefined);
        host.setProp(el, "style" as SafePropKey, undefined, HIDDEN_STYLE);
        return;
      }
      // A boundary showing its fallback has hidden the content itself.
      if (mounted.k === K_SUSPENSE && mounted.fb !== null) {
        hideSuspendedElements(mounted.fb, saved);
        return;
      }
      // A portal is content of this tree too, wherever its DOM sits.
      if (mounted.k === K_FRAGMENT || mounted.k === K_ELEMENT || mounted.k === K_PORTAL) {
        for (const child of mounted.ch) {
          if (child !== undefined) hideSuspendedElements(child, saved);
        }
      } else if (mounted.c !== null) {
        hideSuspendedElements(mounted.c, saved);
      }
    }

    function restoreSuspendedElements(node: MountedSuspense<THostNode, TTextNode>): void {
      if (node.h !== null) {
        rehide = true;
        for (const [hostNode, savedVal] of node.h) {
          let display = savedVal;
          if (savedVal !== null && typeof savedVal === "object") {
            const m = savedVal as MountedNode<THostNode, TTextNode>;
            if (m.k === K_TEXT) {
              host.setText(m.el, m.tx);
              continue;
            }
            if (m.k === K_ELEMENT) {
              display = (m.props["style"] as Readonly<Record<string, unknown>> | undefined)?.[
                "display"
              ];
              // An `<Activity>` gives its refs back through `reappear`.
              if (m.ref !== null && m.off !== true && !isAct(node)) {
                m.rc = applyRef(null, undefined, m.ref, m.el);
              }
            }
          }
          host.setProp(
            hostNode as THostNode,
            "style" as SafePropKey,
            { display: "none" },
            display !== undefined ? { display } : undefined,
          );
        }
        node.h = null;
      }
      if (node.fb !== null) {
        unmountNode(node.fb);
        node.fb = null;
      }
      if (pendingHydrations !== null) scheduleDrain();
    }

    function clearBoundarySlice(
      start: THostNode | TTextNode,
      end: THostNode | TTextNode | null,
      rmMarkers = false,
    ): void {
      const sib = host.siblingAfter;
      if (sib === undefined) return;
      let cur: THostNode | TTextNode | null = sib.call(host, start);
      while (cur !== null && cur !== end) {
        const next: THostNode | TTextNode | null = sib.call(host, cur);
        host.removeNode(cur);
        cur = next;
      }
      if (rmMarkers) {
        host.removeNode(start);
        if (end !== null) host.removeNode(end);
      }
    }

    function removePendingHydration(node: MountedSuspense<THostNode, TTextNode>): void {
      node.hs = 0;
      node.h0 = null;
      node.h1 = null;
      node.sn = new WeakSet();
      if (pendingHydrations === null) return;
      const idx = pendingHydrations.indexOf(node);
      if (idx !== -1) pendingHydrations.splice(idx, 1);
      if (pendingHydrations.length === 0) {
        pendingHydrations = null;
        hostHooks.sp?.(undefined);
      }
    }

    function deleteDehydrated(
      node: MountedSuspense<THostNode, TTextNode>,
      removeSlice = true,
      removeMarkers = false,
    ): void {
      const start = node.h0 ?? null;
      const end = node.h1 ?? null;
      if (removeSlice && start !== null) clearBoundarySlice(start, end, removeMarkers);
      removePendingHydration(node);
      if (start !== null) hostHooks.od?.(start);
    }

    function wakeSuspense(
      node: MountedSuspense<THostNode, TTextNode>,
      promise: PromiseLike<unknown>,
    ): void {
      attachWakeable(node.sn, promise, () => {
        if (node.lv) scheduleDirtyNode(node, "default");
      });
    }

    const isAct = (n: MountedSuspense<THostNode, TTextNode>): boolean => n.props["_a"] === true;
    const isHid = (p: SuspenseProps): boolean =>
      (p.children as VNode | undefined)?.props?.["hidden"] === true;

    function patchSuspenseBody(
      node: MountedSuspense<THostNode, TTextNode>,
      at: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      const prevSuspense = activeSuspense;
      const prevWhole = whole;
      if (!isAct(node)) activeSuspense = node;
      whole = true;
      try {
        const next = patchOwner(node, node.c, node.props.children, at, ".s");
        checkBoundaryEnd(node, at);
        return next;
      } finally {
        activeSuspense = prevSuspense;
        whole = prevWhole;
      }
    }

    /** Server nodes left between the last one hydrated and the boundary's end are a mismatch. */
    function checkBoundaryEnd(
      node: MountedSuspense<THostNode, TTextNode>,
      at: THostNode | TTextNode | null,
    ): void {
      const sib = host.siblingAfter;
      const cd = host.commentData;
      if (
        hydrationCursors === null ||
        at === null ||
        sib === undefined ||
        cd?.(at) !== (isAct(node) ? "/&" : "/$")
      ) {
        return;
      }
      let cur: THostNode | TTextNode | null = hydrationCursors.get(node.pa) ?? null;
      let extra = false;
      for (; cur !== null && cur !== at; cur = sib(cur)) {
        if (cd(cur) === null && (cur as { readonly nodeValue?: string }).nodeValue !== "") {
          extra = true;
        }
      }
      if (extra && cur === at) reportHydrationMismatch();
    }

    function findPendingBoundary(target: unknown): MountedSuspense<THostNode, TTextNode> | null {
      const sib = host.siblingAfter;
      if (pendingHydrations === null || sib === undefined || typeof target !== "object" || !target)
        return null;
      for (const b of pendingHydrations) {
        const start = b.h0 ?? null;
        if (!b.lv || b.hs !== 1 || start === null) continue;
        let cur: THostNode | TTextNode | null = sib.call(host, start);
        while (cur !== null && cur !== b.h1) {
          if (cur === target || (cur as { contains?(n: unknown): boolean }).contains?.(target)) {
            return b;
          }
          cur = sib.call(host, cur);
        }
      }
      return null;
    }

    interface DrainState {
      readonly initial: Set<MountedSuspense<THostNode, TTextNode>>;
      readonly tried: Set<MountedSuspense<THostNode, TTextNode>>;
    }
    let drainPaused = false;
    let wokenWhilePaused = false;

    function drainPendingHydrations(carried?: DrainState): void {
      drainScheduled = false;
      if (drainPaused || pendingHydrations === null) return;
      const state = carried ?? { initial: new Set(pendingHydrations), tried: new Set() };
      const { initial, tried } = state;
      const start = performance.now();
      const until = start + HYDRATION_SLICE_MS;
      let ran = false;
      if (tail !== null) {
        ran = true;
        if (!hydrateTail(until)) {
          pauseDrain(state);
          return;
        }
      }
      while (pendingHydrations !== null) {
        let best: MountedSuspense<THostNode, TTextNode> | null = null;
        let bestPri = -1;
        for (const b of pendingHydrations) {
          if (!b.lv || b.hs !== 1 || tried.has(b) || (b.h0 === null && !initial.has(b))) continue;
          const p = b.r ?? 0;
          if (p > bestPri) {
            bestPri = p;
            best = b;
          }
        }
        if (best === null) break;
        // As in React, the page takes input between boundaries. A click on a waiting one does
        // not wait: it hydrates that boundary at once.
        if (ran && performance.now() - start >= HYDRATION_SLICE_MS) {
          pauseDrain(state);
          return;
        }
        ran = true;
        tried.add(best);
        sliceEnd = selectiveMode ? until : 0;
        try {
          hydrateBoundaryNow(best);
        } finally {
          sliceEnd = 0;
        }
        if (tail !== null) {
          pauseDrain(state);
          return;
        }
      }
    }

    function pauseDrain(state: DrainState): void {
      drainPaused = true;
      // Something woke during this slice: the next one looks at every boundary again.
      wokenWhilePaused = drainScheduled;
      yieldToHost(() => {
        drainPaused = false;
        guarded(() => drainPendingHydrations(wokenWhilePaused ? undefined : state));
      });
    }

    function scheduleDrain(): void {
      if (drainPaused) wokenWhilePaused = true;
      if (drainScheduled || drainPaused) return;
      drainScheduled = true;
      if (selectiveMode) setTimeout(() => drainPendingHydrations(), 0);
      else scheduler.schedule("default", () => drainPendingHydrations());
    }

    function hasHiddenAncestor(node: MountedSuspense<THostNode, TTextNode>): boolean {
      for (let a = suspenseOf.get(node); a !== undefined; a = suspenseOf.get(a)) {
        if (a.h !== null || a.fb !== null) return true;
      }
      return false;
    }

    /** Commits a boundary whose every node is hydrated. */
    function completeBoundary(node: MountedSuspense<THostNode, TTextNode>, added: boolean): void {
      // Effects run from here: an event they dispatch hydrates a boundary in one go.
      sliceEnd = 0;
      const start = node.h0 as THostNode | TTextNode;
      const end = node.h1 ?? null;
      removePendingHydration(node);
      restoreSuspendedElements(node);
      commitEffects();
      hostHooks.oh?.(start);
      if (applyNP(node)) {
        node.c = renderSuspenseChild(node, end);
        commitEffects();
      }
      if (pendingReplay !== null && findPendingBoundary(pendingReplay.t) === null) {
        const { r } = pendingReplay;
        pendingReplay = null;
        if (selectiveMode && pendingHydrations === null) setTimeout(r, 0);
        else r();
      }
      if (added) scheduleDrain();
    }

    const queued = (): Queued => [
      pendingEffects[0],
      pendingEffects[1],
      pendingEffects[2],
      pendingRefs ?? [],
      strictHydrateEffects?.[0] ?? [],
      strictHydrateEffects?.[1] ?? [],
    ];

    /** Leaves the rest of a list for a later slice. False if this one still has time. */
    function deferRest(
      pa: THostNode,
      it: readonly NormalizedChild[],
      o: MountedNode<THostNode, TTextNode>[],
      i: number,
      an: THostNode | TTextNode | null,
      cx: ReadonlyMap<symbol, unknown>,
      bd: EventBoundary | null,
      tp: string,
      s: string,
    ): boolean {
      if (sliceEnd === 0 || performance.now() < sliceEnd) return false;
      const cur = hydrationCursors?.get(pa) ?? null;
      const b = hydratingBoundary;
      if (cur === null || b === null || (tail !== null && tail.b !== b)) return false;
      // The element closing around this list must not take what is to come for leftovers.
      hydrationCursors?.delete(pa);
      o.length = i;
      if (tail === null) {
        const kids: Nested[] = [];
        tail = { b, kids, into: kids, todo: [], n: 0, run: false };
      }
      const segment: Segment = {
        pa,
        it,
        o,
        i,
        cur,
        an,
        cx,
        bd,
        tp,
        s,
        eb: activeErrorBoundary,
        sus: activeSuspense,
        ow: classOwner.c,
        sup: suppressHydration,
        q: [[], [], [], [], [], []],
        kids: [],
      };
      tail.into.push([queued().map((list) => list.length), segment]);
      tail.todo.push(segment);
      return true;
    }

    /** One queue of a pass, with what each segment queued where the segment was left. */
    function gather(own: Queued, kids: readonly Nested[], k: number, into: unknown[]): unknown[] {
      const list = own[k] as unknown[];
      let from = 0;
      for (const [at, segment] of kids) {
        while (from < (at[k] as number)) into.push(list[from++]);
        gather(segment.q, segment.kids, k, into);
      }
      while (from < list.length) into.push(list[from++]);
      return into;
    }

    /** Forgets a partly hydrated boundary, leaving the server's HTML as it was. */
    function dropTail(t: Tail): void {
      const prevKeep = keepHostNodes;
      keepHostNodes = true;
      if (t.b.c !== null) unmountNode(t.b.c);
      t.b.c = null;
      keepHostNodes = prevKeep;
      hydrationReported = false;
      pendingMismatch = null;
      resetPendingCommit();
    }

    /** Hydrates what was left until `until`, committing after the last. False if some remains. */
    function hydrateTail(until: number): boolean {
      const t = tail;
      const first = t?.q;
      if (t === null || first === undefined || t.run) return true;
      // A re-entrant call, from a render or an effect, finds nothing to finish.
      t.run = true;
      const start = t.b.h0 as object;
      const prevCursors = hydrationCursors;
      const prevIn = inSuspenseHydrate;
      const prevSuspense = activeSuspense;
      const prevBoundary = activeErrorBoundary;
      const prevHb = hydratingBoundary;
      const prevDefer = deferBoundaries;
      const prevSuppress = suppressHydration;
      const prevOwner = classOwner.c;
      const prevEnd = sliceEnd;
      const restore = (): void => {
        t.run = false;
        claimedMarkers.delete(start);
        hydrationCursors = prevCursors;
        inSuspenseHydrate = prevIn;
        activeSuspense = prevSuspense;
        activeErrorBoundary = prevBoundary;
        hydratingBoundary = prevHb;
        deferBoundaries = prevDefer;
        suppressHydration = prevSuppress;
        classOwner.c = prevOwner;
        sliceEnd = prevEnd;
      };
      claimedMarkers.add(start);
      inSuspenseHydrate = true;
      hydratingBoundary = t.b;
      deferBoundaries = selectiveMode;
      sliceEnd = Number.isFinite(until) ? until : 0;
      try {
        let mounted = false;
        for (let s = t.todo[t.n]; s !== undefined; s = t.todo[++t.n]) {
          hydrationCursors = new Map([[s.pa, s.cur]]);
          activeSuspense = s.sus;
          activeErrorBoundary = s.eb;
          suppressHydration = s.sup;
          classOwner.c = s.ow;
          pendingEffects = [s.q[0], s.q[1], s.q[2]] as ReturnType<typeof createEffectBuckets>;
          pendingRefs = s.q[3] as (() => void)[];
          strictHydrateEffects = [s.q[4] as EffectRecord[], s.q[5] as EffectRecord[]];
          t.into = s.kids;
          while (s.i < s.it.length) {
            // At least one per slice, so a slow row cannot stall it.
            if (mounted && performance.now() >= until) {
              s.cur = hydrationCursors.get(s.pa) ?? null;
              resetPendingCommit();
              restore();
              return false;
            }
            mounted = true;
            const child = s.it[s.i];
            if (child !== undefined && child !== null) {
              whole = false;
              s.o[s.i] = mountNormalizedChild(s.pa, child, s.an, s.cx, s.bd, `${s.tp}${s.s}${s.i}`);
            }
            s.i += 1;
          }
          // A list that is the boundary's own ends at its marker, one in an element at its end.
          if (s.pa === t.b.pa) checkBoundaryEnd(t.b, t.b.h1 ?? null);
          else trimHydrationSiblings(s.pa);
        }
      } catch {
        // Suspended, mismatched or threw: the whole boundary again, in one go, does the rest.
        restore();
        tail = null;
        dropTail(t);
        hydrateBoundaryNow(t.b);
        return true;
      }
      const all = (k: number): unknown[] => gather(first, t.kids, k, []);
      pendingEffects = [all(0), all(1), all(2)] as ReturnType<typeof createEffectBuckets>;
      pendingRefs = all(3) as (() => void)[];
      strictHydrateEffects = [all(4) as EffectRecord[], all(5) as EffectRecord[]];
      tail = null;
      try {
        completeBoundary(t.b, true);
      } finally {
        restore();
      }
      return true;
    }

    function hydrateBoundaryNow(node: MountedSuspense<THostNode, TTextNode>): boolean {
      if (tail?.b === node) {
        // Still blocked if asked from inside its own hydration.
        if (tail.q === undefined || tail.run) return true;
        hydrateTail(Number.POSITIVE_INFINITY);
        return false;
      }
      const act = isAct(node);
      const hiddenAct = act && isHid(node.props);
      if (!node.lv || node.hs !== 1 || (hiddenAct && node.h0 !== null) || hasHiddenAncestor(node)) {
        return false;
      }
      const start = node.h0 ?? null;
      const end = node.h1 ?? null;
      if (start === null || host.nextSibling === undefined) {
        removePendingHydration(node);
        if (hiddenAct) {
          const at =
            end !== null &&
            (!("parentNode" in (end as object)) ||
              (end as { readonly parentNode?: unknown }).parentNode === node.pa)
              ? end
              : null;
          const wasIdle = idle;
          idle = true;
          try {
            node.c = renderSuspenseChild(node, at);
          } finally {
            idle = wasIdle;
          }
          commitEffects();
        }
        return false;
      }
      if (host.commentData?.(start) === "$!") {
        deleteDehydrated(node);
        node.c = renderSuspenseChild(node, end);
        commitEffects();
        hostHooks.oh?.(start);
        return false;
      }
      const prevCursors = hydrationCursors;
      const prevDefer = deferBoundaries;
      const prevInsert = pendingInsertIdx;
      const startIdx = pendingHydrations !== null ? pendingHydrations.indexOf(node) : -1;
      pendingInsertIdx = startIdx;
      deferBoundaries = selectiveMode;
      hydrationCursors = new Map([[node.pa, nextSib(start)]]);
      const prevIn = inSuspenseHydrate;
      const prevSuspense = activeSuspense;
      const prevHb = hydratingBoundary;
      inSuspenseHydrate = true;
      hydratingBoundary = node;
      if (!act) activeSuspense = node;
      claimedMarkers.add(start as object);
      strictHydrateEffects = [[], []];
      try {
        node.c = patchSuspenseBody(node, end);
        const added = pendingInsertIdx > startIdx;
        // Read again: the pass above may have left something unfinished.
        const left = tail as Tail | null;
        if (left?.b === node) {
          left.q = queued();
          resetPendingCommit();
          return false;
        }
        completeBoundary(node, added);
        return false;
      } catch (err) {
        if ((tail as Tail | null)?.b === node) tail = null;
        // What the failed attempt queued belongs to nodes that are gone.
        resetPendingCommit();
        if (isThenable(err)) {
          if (pendingHydrations !== null && startIdx >= 0 && pendingInsertIdx > startIdx) {
            pendingHydrations.splice(startIdx + 1, pendingInsertIdx - startIdx);
          }
          lastThrown = err;
          attachWakeable(node.sn, err, scheduleDrain);
          return true;
        }
        const nextAnchor = end !== null ? nextSib(end) : null;
        hydrationCursors = null;
        inSuspenseHydrate = false;
        if (err === MISMATCH) {
          if (!act) deleteDehydrated(node, true, true);
          else node.hs = 0;
          inClientFallback = true;
          let keep = false;
          try {
            node.c = renderSuspenseChild(node, nextAnchor);
          } catch (e) {
            const ps = act ? suspenseOf.get(node) : undefined;
            if (isThenable(e) && ps !== undefined) {
              keep = true;
              node.hs = 1;
              deferMismatch = true;
              attachWakeable(node.sn, e, () => {
                if (ps.lv) restoreSuspendedElements(ps);
              });
              showFallback(
                ps,
                nextAnchor !== null && host.commentData?.(nextAnchor) === "/$"
                  ? nextSib(nextAnchor)
                  : nextAnchor,
              );
            } else {
              throw e;
            }
          } finally {
            inClientFallback = false;
            if (act && !keep) {
              node.hs = 1;
              deleteDehydrated(node, true, true);
            }
          }
        } else {
          deleteDehydrated(node);
          node.hs = 2;
          showFallback(node, end);
        }
        commitEffects();
        return false;
      } finally {
        claimedMarkers.delete(start as object);
        hydratingBoundary = prevHb;
        activeSuspense = prevSuspense;
        hydrationCursors = prevCursors;
        inSuspenseHydrate = prevIn;
        deferBoundaries = prevDefer;
        pendingInsertIdx = prevInsert;
      }
    }

    function interceptPendingHydration(target: unknown, replay?: (() => void) | false): boolean {
      let b = findPendingBoundary(target);
      if (b === null) return false;
      if (replay !== undefined) {
        if (replay !== false) {
          b.r = Math.max(b.r ?? 0, 1);
          pendingReplay = { t: target, r: replay };
          scheduleDrain();
        }
        return true;
      }
      while (b !== null) {
        b.r = Math.max(b.r ?? 0, 2);
        if (hydrateBoundaryNow(b)) return true;
        b = findPendingBoundary(target);
      }
      return false;
    }

    function findBoundaryMarkers(
      node: MountedSuspense<THostNode, TTextNode>,
    ): readonly [THostNode | TTextNode, THostNode | TTextNode] | null {
      const commentData = host.commentData;
      const sib = host.siblingAfter;
      const rawFirst = host.rawFirstChild;
      if (
        hydrationCursors === null ||
        commentData === undefined ||
        sib === undefined ||
        rawFirst === undefined
      ) {
        return null;
      }
      const open = isAct(node) ? "&" : "$";
      const before = hydrationCursors.get(node.pa) ?? null;
      let cur: THostNode | TTextNode | null = rawFirst.call(host, node.pa);
      const openStack: (THostNode | TTextNode)[] = [];
      let lastStart: THostNode | TTextNode | null = null;
      while (cur !== null && cur !== before) {
        const d = commentData.call(host, cur);
        if (d === `/${open}`) {
          openStack.pop();
        } else if (d?.startsWith(open)) {
          openStack.push(cur);
          if (!claimedMarkers.has(cur as object)) lastStart = cur;
        }
        cur = sib.call(host, cur);
      }
      const start = openStack.find((m) => !claimedMarkers.has(m as object)) ?? lastStart;
      if (start === null) return null;
      let depth = 0;
      for (cur = sib.call(host, start); cur !== null; cur = sib.call(host, cur)) {
        const d = commentData.call(host, cur);
        if (d === `/${open}`) {
          if (depth === 0) return [start, cur];
          depth -= 1;
        } else if (d?.startsWith(open)) {
          depth += 1;
        }
      }
      return null;
    }

    function deferHydrationBoundary(
      node: MountedSuspense<THostNode, TTextNode>,
      thrown?: PromiseLike<unknown>,
      knownMarkers?: readonly [THostNode | TTextNode, THostNode | TTextNode] | null,
    ): boolean {
      const markers = knownMarkers ?? findBoundaryMarkers(node);
      if (markers === null || hydrationCursors === null) return false;
      const [start, end] = markers;
      claimedMarkers.add(end as object);
      hydrationCursors.set(node.pa, nextSib(end));
      node.hs = 1;
      node.h0 = start;
      node.h1 = end;
      enqueuePendingHydration(node);
      if (thrown !== undefined) {
        lastThrown = thrown;
        attachWakeable(node.sn, thrown, scheduleDrain);
      } else if (!inSuspenseHydrate) {
        scheduleDrain();
      }
      return true;
    }

    function enqueuePendingHydration(node: MountedSuspense<THostNode, TTextNode>): void {
      if (pendingHydrations === null) {
        pendingHydrations = [node];
        hostHooks.sp?.(interceptPendingHydration);
      } else if (!pendingHydrations.includes(node)) {
        if (pendingInsertIdx >= 0) pendingHydrations.splice(++pendingInsertIdx, 0, node);
        else pendingHydrations.push(node);
      }
    }

    const runClient = <T>(fn: () => T): T => {
      const saved = hydrationCursors;
      const prevFb = inClientFallback;
      hydrationCursors = null;
      inClientFallback = true;
      try {
        return fn();
      } finally {
        hydrationCursors = saved;
        inClientFallback = prevFb;
      }
    };

    function renderSuspenseChild(
      node: MountedSuspense<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      const at = positionAfter(node, anchor);
      const act = isAct(node);
      if (act || (hiddenWrappers.size > 0 && isHidden(node.cx))) rehide = true;
      const listCoord = act
        ? undefined
        : (node.cx.get(SUSPENSE_LIST_CONTEXT._id) as
            | {
                rg(id: number): void;
                ss(id: number, suspended: boolean): void;
                cr(id: number): boolean;
              }
            | undefined);
      listCoord?.rg(node.id);
      waitingOn.delete(node);
      // A hidden Activity has no server markers, and a search would take a sibling's.
      const hiddenAct = act && isHid(node.props);
      if (hydrationCursors !== null && hiddenAct && deferBoundaries) {
        node.hs = 1;
        node.h0 = null;
        node.h1 = hydrationInsertionPoint(node.pa);
        enqueuePendingHydration(node);
        if (!inSuspenseHydrate) scheduleDrain();
        return node.c;
      }
      const searchable = hydrationCursors !== null && !hiddenAct;
      if (searchable && deferBoundaries && deferHydrationBoundary(node)) return node.c;
      const ownMarkers = searchable ? findBoundaryMarkers(node) : null;
      if (
        ownMarkers !== null &&
        hydrationCursors !== null &&
        host.commentData?.(ownMarkers[0]) === "$!"
      ) {
        const [start, end] = ownMarkers;
        clearBoundarySlice(start, end);
        claimedMarkers.add(end as object);
        hydrationCursors.set(node.pa, nextSib(end));
        return runClient(() => renderSuspenseChild(node, end));
      }
      if (hydrationCursors === null && node.hs === 1) {
        if (act && (isHid(node.props) || node.h !== null)) {
          if (node.h === null) {
            node.h = new Map();
            hideSuspendedElements(node, node.h);
          }
          return node.c;
        }
        if (hasHiddenAncestor(node)) return node.c;
        deleteDehydrated(node);
      }
      const hiding = act && isHid(node.props);
      if (hiding && node.of !== true) {
        node.of = true;
        if (node.c !== null) {
          if (pendingDetaches === null) pendingDetaches = [];
          pendingDetaches.push(() => disappear(node.c));
        }
      }
      if (hiding && hydrationCursors === null && !idle) {
        // As in React, hidden content renders after what is on screen.
        if (node.c === null) node.c = patchOwner(node, null, "", at, ".s");
        else {
          node.h ??= new Map();
          hiddenWrappers.add(node);
        }
        scheduleIdle(node);
        return node.c;
      }
      const prevIn = inSuspenseHydrate;
      if (ownMarkers !== null) {
        inSuspenseHydrate = true;
        claimedMarkers.add(ownMarkers[0] as object);
      }
      try {
        listCoord?.ss(node.id, false);
        if (listCoord !== undefined && !listCoord.cr(node.id)) {
          node.fb = patchOwner(node, node.fb, node.props.fallback, at, ".sf");
          return node.c;
        }
        const nextChild = patchSuspenseBody(node, ownMarkers !== null ? ownMarkers[1] : at);
        if (ownMarkers !== null) claimedMarkers.add(ownMarkers[1] as object);
        const wrapper = nextChild?.k === K_FRAGMENT && nextChild.vw;
        if (wrapper && (node.h !== null || isHid(node.props))) {
          // No element to set `hidden` on: commitEffects hides the children, and later shows them.
          node.h ??= new Map();
          hiddenWrappers.add(node);
          if (pendingHydrations !== null) scheduleDrain();
        } else {
          restoreSuspendedElements(node);
        }
        if (!hiding && node.of === true) {
          if (!isHidden(node.cx)) reappear(nextChild);
          node.of = false;
        }
        return nextChild;
      } catch (thrown) {
        if (thrown === MISMATCH && ownMarkers !== null && hydrationCursors !== null) {
          const [start, end] = ownMarkers;
          const nextAnchor = nextSib(end);
          if (!act) clearBoundarySlice(start, end, true);
          hydrationCursors.set(node.pa, nextAnchor);
          inSuspenseHydrate = false;
          return runClient(() => {
            const out = renderSuspenseChild(node, nextAnchor);
            if (act) clearBoundarySlice(start, end, true);
            return out;
          });
        }
        // The failed mount took the marker down with it; the retry still needs the place.
        if (act && node.c?.k === K_TEXT) node.c = patchOwner(node, null, "", at, ".s");
        if (hydrationCursors !== null) {
          if (isThenable(thrown) && deferHydrationBoundary(node, thrown, ownMarkers)) {
            if (!act && pendingMismatch !== null) {
              deferMismatch = true;
              const nextAnchor = node.h1 ? nextSib(node.h1) : at;
              runClient(() => showFallback(node, nextAnchor));
            }
            return node.c;
          }
          throw thrown;
        }
        if (act || !isThenable(thrown)) throw thrown;
        const inTrans = isRenderingTransition();
        if (inTrans && node.c !== null) {
          // Keep committed DOM visible during a suspended transition; only evaluate
          // the fallback tree (side-effect-free) so speculative renders still run.
          // Do not attach a Suspense-level wakeable; the transition owner retries.
          prewarmSuspenseTree(node.props.fallback, node.cx, `${node.tp}.sf`, () => {});
          throw thrown;
        }
        listCoord?.ss(node.id, true);
        if (node.c !== null) markSubtreeStale(node.c);
        wakeSuspense(node, thrown);
        showFallback(node, at);
        if (!inTrans && pendingMismatch === null) {
          prewarmSuspenseTree(node.props.children, node.cx, node.tp, (p) => wakeSuspense(node, p));
        }
        return node.c;
      } finally {
        if (ownMarkers !== null) claimedMarkers.delete(ownMarkers[0] as object);
        inSuspenseHydrate = prevIn;
      }
    }

    function prewarmSuspenseTree(
      input: unknown,
      contextMap: ReadonlyMap<symbol, unknown>,
      tp: string,
      onSuspend: (promise: PromiseLike<unknown>) => void,
    ): void {
      if (Array.isArray(input)) {
        for (let i = 0; i < input.length; i += 1) {
          prewarmSuspenseTree(input[i], contextMap, `${tp}.${i}`, onSuspend);
        }
        return;
      }
      if (!isVerifiedVNode(input)) return;
      const flags = input.flags ?? resolveFlags(input.type);
      if ((flags & (VNodeFlag.Element | VNodeFlag.Fragment)) !== 0) {
        prewarmSuspenseTree(input.props["children"], contextMap, tp, onSuspend);
        return;
      }
      if ((flags & VNodeFlag.FunctionComponent) === 0) return;
      if (isContextProvider(input.type)) {
        const nextMap = new Map(contextMap).set(input.type._context._id, input.props["value"]);
        prewarmSuspenseTree(input.props["children"], nextMap, `${tp}.p`, onSuspend);
        return;
      }
      prewarmComponent(input.type, input.props, input.ref, [], contextMap, tp, onSuspend);
    }

    function prewarmComponent(
      type: VNodeType,
      props: Readonly<Record<string, unknown>>,
      ref: RefTarget<unknown> | null,
      hooks: HookSlot[],
      contextMap: ReadonlyMap<symbol, unknown>,
      tp: string,
      onSuspend: (promise: PromiseLike<unknown>) => void,
    ): void {
      const noop = (): void => {};
      const ctx: ActiveComponentContext = {
        ow: { id: 0, scheduleUpdate: noop },
        tp,
        hk: hooks,
        hi: 0,
        ic: 0,
        sv: false,
        ip: hostHooks.identifierPrefix,
        rc<T>(c: Context<T>): T {
          return readCtx(contextMap, c);
        },
        qe: noop,
      };
      try {
        const out = runWithHookContext(ctx, () => invokeFunctionType(type, props, ref, contextMap));
        prewarmSuspenseTree(out, contextMap, `${tp}.0`, onSuspend);
      } catch (err) {
        if (isThenable(err)) onSuspend(err);
      }
    }

    function applyStateQueue(
      node: MountedClassComponent<THostNode, TTextNode>,
      state: Readonly<Record<string, unknown>>,
      props: Readonly<Record<string, unknown>>,
    ): Readonly<Record<string, unknown>> {
      const queue = node.q;
      if (queue.length === 0) return state;
      node.q = [];
      return mergeStatePartials(state, queue, props);
    }

    function queueLayout(run: () => void): void {
      qe({
        tm: 1,
        cr: () => {
          run();
          return undefined;
        },
        cl: undefined,
        dp: undefined,
        pn: true,
      });
    }

    function queueClassCallbacks(node: MountedClassComponent<THostNode, TTextNode>): void {
      const callbacks = node.cb;
      if (callbacks.length === 0) return;
      node.cb = [];
      for (const callback of callbacks) queueLayout(() => callback.call(node.it));
    }

    /** The one update path, for a new element, `setState`, `forceUpdate` and context alike. */
    function updateClass(
      node: MountedClassComponent<THostNode, TTextNode>,
      nextProps: Readonly<Record<string, unknown>>,
      anchor: THostNode | TTextNode | null,
    ): void {
      const inst = node.it;
      const prevProps = node.props;
      const prevState = inst.state;
      const gdsfp = node.ct.getDerivedStateFromProps;
      // As in React, a class with either modern method gets none of the legacy lifecycles.
      const legacy =
        typeof gdsfp !== "function" && typeof inst.getSnapshotBeforeUpdate !== "function";
      if (legacy && nextProps !== prevProps) {
        inst.componentWillReceiveProps?.(nextProps);
        inst.UNSAFE_componentWillReceiveProps?.(nextProps);
      }
      let state = applyStateQueue(node, prevState, nextProps);
      if (typeof gdsfp === "function") {
        const derived = gdsfp(nextProps, state);
        if (derived !== null) state = { ...state, ...derived };
      }
      const context = resolveClassContext(node.ct, node.cx, inst.context);
      const changed =
        nextProps !== prevProps || state !== prevState || context !== inst.context || node.f;
      const shouldUpdate =
        changed &&
        (node.f ||
          context !== inst.context ||
          (inst.shouldComponentUpdate?.(nextProps, state) ?? true));
      if (shouldUpdate && legacy) {
        inst.componentWillUpdate?.(nextProps, state);
        inst.UNSAFE_componentWillUpdate?.(nextProps, state);
      }
      node.props = nextProps;
      inst.props = nextProps;
      inst.state = state;
      inst.context = context;
      node.d = false;
      if (shouldUpdate) {
        // Off screen there is no update to report: showing it mounts it again.
        const off = node.off === true || isHidden(node.cx);
        let snapshot: unknown;
        // Stays set if the render throws or suspends, so the retry is not skipped.
        node.f = true;
        node.c = renderClassChild(node, anchor, () => {
          if (!off) snapshot = inst.getSnapshotBeforeUpdate?.(prevProps, prevState);
        });
        node.f = false;
        if (!off && typeof inst.componentDidUpdate === "function") {
          queueLayout(() => inst.componentDidUpdate?.(prevProps, prevState, snapshot));
        }
      }
      queueClassCallbacks(node);
    }

    function renderClassChild(
      node: MountedClassComponent<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
      beforeCommit?: () => void,
    ): MountedNode<THostNode, TTextNode> | null {
      const at = positionAfter(node, anchor);
      if (hiddenWrappers.size > 0 && isHidden(node.cx)) rehide = true;
      const render = (): unknown => {
        const outer = classOwner.c;
        classOwner.c = node.it;
        try {
          return withRetry(() => node.it.render());
        } finally {
          classOwner.c = outer;
        }
      };
      const patch = (out: unknown, suffix: string) => {
        const added =
          node.ct.childContextTypes === undefined ? undefined : node.it.getChildContext?.();
        const cx = added === undefined ? node.cx : withChildContext(node.cx, added);
        return patchOwner(node, node.c, out, at, suffix, cx);
      };
      // Outside the `try`: a boundary catches its descendants' errors, never its own.
      const out = render();
      beforeCommit?.();
      const catches =
        typeof node.ct.getDerivedStateFromError === "function" ||
        typeof node.it.componentDidCatch === "function";
      if (!catches) return patch(out, ".c");
      const previous = activeErrorBoundary;
      // Descendants register under this boundary, so their later updates find it too.
      activeErrorBoundary = node;
      try {
        return patch(out, ".c");
      } catch (err) {
        if (isThenable(err) || hydrationCursors !== null || !handleClassError(node, err)) throw err;
        activeErrorBoundary = previous;
        return patch(render(), ".cfb");
      } finally {
        activeErrorBoundary = previous;
      }
    }

    function renderComponentChild(
      comp: MountedComponent<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      comp.d = false;
      comp.st = true;
      const child = renderComponentBody(comp, positionAfter(comp, anchor));
      comp.st = false;
      return child;
    }

    function renderComponentBody(
      comp: MountedComponent<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      if (hiddenWrappers.size > 0 && isHidden(comp.cx)) rehide = true;
      if (isContextProvider(comp.type)) {
        const ctx = comp.type._context;
        const nextMap = provideContext(comp, ctx._id, comp.props["value"]);
        return patchOwner(comp, comp.c, comp.props["children"], anchor, ".p", nextMap);
      }

      if (isContextConsumer(comp.type)) {
        const ctx = comp.type._cc;
        const value = readCtx(comp.cx, ctx);
        const renderChild = comp.props["children"] as (val: unknown) => unknown;
        const out = typeof renderChild === "function" ? renderChild(value) : null;
        return patchOwner(comp, comp.c, out, anchor, ".cn");
      }

      const rendered = renderComponentOutput(comp);
      const ownEffects = lastOwnEffects;
      lastOwnEffects = undefined;
      const mountedChild =
        isVerifiedVNode(rendered) && rendered.type === ERROR_BOUNDARY_SYMBOL
          ? renderErrorBoundary(comp, rendered.props as ErrorBoundaryProps, anchor)
          : patchOwner(comp, comp.c, rendered, anchor, ".0");
      const hidden = isHidden(comp.cx);
      if (hidden) comp.off = true;
      if (ownEffects !== undefined) {
        const inStrictHydrate =
          strictHydrateEffects !== null && comp.cx.get(STRICT_MODE_CONTEXT._id) === true;
        for (const rec of ownEffects) {
          // Hidden, or about to be shown by `reappear`: only insertion effects run from here.
          if (comp.off === true && rec.tm !== 0) continue;
          qe(rec);
          if (inStrictHydrate && rec.tm > 0) {
            strictHydrateEffects?.[rec.tm - 1]?.push(rec);
          }
        }
      }
      return mountedChild;
    }

    function patchSingleChild(
      parentHost: THostNode,
      prev: MountedNode<THostNode, TTextNode> | null,
      nextRaw: unknown,
      anchor: THostNode | TTextNode | null,
      contextMap: ReadonlyMap<symbol, unknown>,
      boundary: EventBoundary | null,
      tp: string,
    ): MountedNode<THostNode, TTextNode> | null {
      const normalized = normalizeChildren(nextRaw);
      if (normalized.length === 0) {
        if (prev !== null) unmountNode(prev);
        return null;
      }
      const isList = prev !== null && prev.k === K_FRAGMENT && prev.im === true;
      const only = normalized.length === 1 ? normalized[0] : undefined;
      if (!isList && only !== undefined && only !== null) {
        return patchNormalizedChild(parentHost, prev, only, anchor, contextMap, boundary, tp);
      }
      if (prev === null) {
        return {
          k: K_FRAGMENT,
          key: null,
          im: true,
          ch: mountChildren(parentHost, normalized, anchor, contextMap, boundary, tp),
        };
      }
      // Growing from one child to several, or back, reconciles by key: nothing is remounted.
      const children = patchChildrenList(
        parentHost,
        isList ? (prev as MountedFragment<THostNode, TTextNode>).ch : [prev],
        normalized,
        anchor,
        contextMap,
        boundary,
        tp,
      );
      if (!isList) return { k: K_FRAGMENT, key: null, im: true, ch: children };
      (prev as MountedFragment<THostNode, TTextNode>).ch = children;
      return prev;
    }

    function mountChildren(
      parentHost: THostNode,
      items: readonly NormalizedChild[],
      anchor: THostNode | TTextNode | null,
      contextMap: ReadonlyMap<symbol, unknown>,
      boundary: EventBoundary | null,
      tp: string,
      sep = ".",
    ): MountedNode<THostNode, TTextNode>[] {
      const len = items.length;
      const out: MountedNode<THostNode, TTextNode>[] = new Array(len);
      const all = whole && sliceEnd !== 0;
      // An only child is still all the element holds, and so is the list it renders.
      const only = whole && len === 1;
      try {
        for (let i = 0; i < len; i += 1) {
          whole = only;
          if (all && deferRest(parentHost, items, out, i, anchor, contextMap, boundary, tp, sep)) {
            break;
          }
          const child = items[i];
          if (child !== undefined && child !== null) {
            out[i] = mountNormalizedChild(
              parentHost,
              child,
              anchor,
              contextMap,
              boundary,
              `${tp}${sep}${i}`,
            );
          }
        }
      } catch (err) {
        const prevKeep = keepHostNodes;
        keepHostNodes = hydrationCursors !== null && (isThenable(err) || err === MISMATCH);
        for (let j = 0; j < len; j += 1) {
          const prevMounted = out[j];
          if (prevMounted !== undefined) unmountNode(prevMounted);
        }
        keepHostNodes = prevKeep;
        throw err;
      }
      return out;
    }

    function insertMountedBefore(
      parentHost: THostNode,
      node: MountedNode<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
    ): void {
      if (node.k === K_TEXT || node.k === K_ELEMENT) {
        host.insertBefore(parentHost, node.el, anchor as THostNode | null);
      } else if (node.k === K_COMPILED) {
        const hostEl = node.bk.firstHostNode();
        if (hostEl !== null) {
          host.insertBefore(parentHost, hostEl, anchor as THostNode | null);
        }
      } else if (node.k === K_FRAGMENT) {
        for (const child of node.ch) {
          if (child !== undefined) insertMountedBefore(parentHost, child, anchor);
        }
      } else if (node.k !== K_PORTAL) {
        if (node.c !== null) insertMountedBefore(parentHost, node.c, anchor);
        if (node.k === K_SUSPENSE && node.fb !== null) {
          insertMountedBefore(parentHost, node.fb, anchor);
        }
      }
    }

    function mountNormalizedChild(
      parentHost: THostNode,
      item: string | VNode,
      anchor: THostNode | TTextNode | null,
      contextMap: ReadonlyMap<symbol, unknown>,
      boundary: EventBoundary | null,
      tp: string,
    ): MountedNode<THostNode, TTextNode> {
      if (typeof item === "string") {
        if (hydrationCursors !== null && host.isTextNode !== undefined) {
          const cur = hydrationCursors.get(parentHost) ?? null;
          // The server writes nothing for "": it neither adopts a node nor mismatches.
          if (item !== "" && cur !== null && host.isTextNode(cur)) {
            hydrationCursors.set(parentHost, nextSib(cur));
            if (!suppressHydration) {
              if ((cur as { readonly nodeValue?: string }).nodeValue !== item) {
                reportHydrationMismatch(true);
              }
              host.setText(cur, item);
            }
            return { k: K_TEXT, key: null, tx: item, el: cur };
          }
          if (item !== "") reportHydrationMismatch();
          const textNode = host.createText(item);
          let insertAt = cur ?? anchor;
          if (item === "" && cur !== null && host.commentData !== undefined) {
            for (
              let prev = (cur as { readonly previousSibling?: THostNode | TTextNode | null })
                .previousSibling;
              prev != null && host.commentData(prev) !== null;
              prev = (prev as { readonly previousSibling?: THostNode | TTextNode | null })
                .previousSibling
            ) {
              insertAt = prev;
            }
          }
          host.insertBefore(parentHost, textNode, insertAt as THostNode | null);
          return { k: K_TEXT, key: null, tx: item, el: textNode };
        }
        const textNode = host.createText(item);
        host.insertBefore(parentHost, textNode, anchor as THostNode | null);
        return { k: K_TEXT, key: null, tx: item, el: textNode };
      }

      const vnode = isCompiled(item) && !fits(item) ? asElement(item) : item;
      const flags = vnode.flags ?? resolveFlags(vnode.type);

      if ((flags & VNodeFlag.CompiledBlock) !== 0) {
        const compiledVNode = vnode as CompiledBlockVNode<THostNode>;
        const block = compiledVNode.factory(compiledVNode.slots, host);
        let hydrated = false;
        let mountAt = anchor;
        if (hydrationCursors !== null) {
          const cur = hydrationCursors.get(parentHost) ?? null;
          hydrated = cur !== null && block.hydrate?.(cur as THostNode) === true;
          if (hydrated && cur !== null) {
            hydrationCursors.set(parentHost, nextSib(cur));
          } else {
            reportHydrationMismatch();
            mountAt = cur !== null ? nextSib(cur) : anchor;
            if (cur !== null) {
              hydrationCursors.set(parentHost, mountAt);
              host.removeNode(cur);
            }
          }
        }
        if (!hydrated) block.mount(parentHost, mountAt as THostNode | null);
        return {
          k: K_COMPILED,
          key: vnode.key,
          fa: compiledVNode.factory,
          bk: block,
          sl: compiledVNode.slots,
        };
      }

      if ((flags & VNodeFlag.Element) !== 0) {
        const tag = vnode.type as string;
        // Read from the DOM parent: a re-render or a portal does not pass through the `<svg>`.
        const elementNs = resolveElementNs(tag, host.childNamespace(parentHost));

        const wrapperMode = getHydrationWrapperMode(vnode.props);
        const vt = vnode.props["vt"] as string | undefined;
        /** For content the server did not write: mount it as a client render at `at`. */
        const mountUnhydrated = (
          at: THostNode | TTextNode | null,
        ): MountedNode<THostNode, TTextNode> => {
          const savedCursors = hydrationCursors;
          hydrationCursors = null;
          try {
            return mountNormalizedChild(parentHost, item, at, contextMap, boundary, tp);
          } finally {
            hydrationCursors = savedCursors;
          }
        };
        if (wrapperMode === 2 && hydrationCursors !== null) {
          return mountUnhydrated(hydrationInsertionPoint(parentHost));
        }

        // `<Activity>` and `<ViewTransition>` add no element, as in React.
        if (wrapperMode !== undefined) {
          const wrapper: MountedFragment<THostNode, TTextNode> = {
            k: K_FRAGMENT,
            key: vnode.key,
            vw: true,
            vt,
            ch: mountChildren(
              parentHost,
              normalizeChildren(vnode.props["children"]),
              anchor,
              contextMap,
              boundary,
              tp,
            ),
          };
          if (vt) namedWrappers.add(wrapper);
          return wrapper;
        }

        let el: THostNode;
        let adopted = false;
        if (hydrationCursors !== null && host.isMatchingElement !== undefined) {
          const cur = hydrationCursors.get(parentHost) ?? null;
          if (cur !== null && host.isMatchingElement(cur, tag)) {
            el = cur;
            adopted = true;
            hydrationCursors.set(parentHost, nextSib(cur));
            hydrationCursors.set(el, host.firstChild?.(el) ?? null);
          } else if (
            tag === "head" &&
            host.isMatchingElement(parentHost, "html") &&
            host.rawFirstChild !== undefined
          ) {
            const rf = host.rawFirstChild(parentHost);
            if (rf !== null && host.isMatchingElement(rf, "head")) {
              el = rf;
              adopted = true;
              hydrationCursors.set(el, host.firstChild?.(el) ?? null);
            } else {
              el = host.createElement(tag, elementNs, vnode.props);
            }
          } else if (
            elementNs === undefined &&
            (isHeadHoistTag(tag) ||
              (tag === "div" &&
                vnode.props["hidden"] === true &&
                cur !== null &&
                host.isMatchingElement(cur, "html")))
          ) {
            el = host.createElement(tag, elementNs, vnode.props);
          } else {
            reportHydrationMismatch();
            let insertBefore = cur ?? anchor;
            if (cur !== null && host.isTextNode?.(cur)) {
              const next = nextSib(cur);
              hydrationCursors.set(parentHost, next);
              host.removeNode(cur);
              insertBefore = next ?? anchor;
            }
            return mountUnhydrated(insertBefore);
          }
        } else {
          el = host.createElement(tag, elementNs, vnode.props);
        }

        const fb = bindFormAction(tag, vnode.props, contextMap, actionErrorHandler, queueFormReset);
        const appliedProps = fb ? fb[0] : vnode.props;
        const childContextMap = fb ? fb[1] : contextMap;
        const formCh = fb?.[2];

        applyElementProps(el, EMPTY_RECORD, appliedProps, tag, adopted);

        const rawChildren = vnode.props["children"];
        let mountedChildren: MountedNode<THostNode, TTextNode>[];
        // Scripting is on, so the client never builds <noscript> content (its images would load).
        if (tag === "noscript") {
          mountedChildren = [];
        } else {
          const prevSuppress = suppressHydration;
          if (adopted && vnode.props["suppressHydrationWarning"] === true) {
            suppressHydration = true;
          }
          const prevWhole = whole;
          whole = adopted;
          try {
            if (isNil(rawChildren) || typeof rawChildren === "boolean") {
              mountedChildren = [];
            } else if (
              adopted &&
              suppressHydration &&
              hydrationCursors !== null &&
              hydrationCursors.get(el) === null &&
              isTextVal(rawChildren)
            ) {
              // suppressHydrationWarning allows a single client-only text child on an empty server node;
              // leave mountedChildren empty so a later update inserts the text normally.
              mountedChildren = [];
            } else if (!adopted && isTextVal(rawChildren)) {
              const text = String(rawChildren);
              const textNode = host.createText(text);
              host.insertBefore(el, textNode, null);
              mountedChildren = [{ k: K_TEXT, key: null, tx: text, el: textNode }];
            } else {
              mountedChildren =
                // A lone child goes through the list path while slicing, so it can be left too.
                sliceEnd === 0 &&
                isVerifiedVNode(rawChildren) &&
                rawChildren.type !== REACT_FRAGMENT_SYMBOL
                  ? [
                      mountNormalizedChild(
                        el,
                        rawChildren,
                        null,
                        childContextMap,
                        boundary,
                        `${tp}.0`,
                      ),
                    ]
                  : mountChildren(
                      el,
                      normalizeChildren(rawChildren),
                      null,
                      childContextMap,
                      boundary,
                      tp,
                    );
            }
          } finally {
            suppressHydration = prevSuppress;
            whole = prevWhole;
          }
        }
        if (tag === "select") {
          const selVal = appliedProps["value"] ?? appliedProps["defaultValue"];
          if (selVal !== undefined) {
            host.setProp(el, "value" as SafePropKey, undefined, selVal);
          }
        }
        let hoisted = false;
        if (adopted) {
          const textIsValue = tag === "textarea" && isNil(rawChildren);
          if (
            vnode.props["dangerouslySetInnerHTML"] === undefined &&
            tag !== "noscript" &&
            !textIsValue
          ) {
            trimHydrationSiblings(el);
          } else {
            hydrationCursors?.delete(el);
          }
        } else if (
          elementNs === undefined &&
          isHeadHoistTag(tag) &&
          hostHooks.mh?.(tag, el, appliedProps)
        ) {
          hoisted = true;
        } else {
          host.insertBefore(parentHost, el, anchor as THostNode | null);
        }
        const mounted: MountedElement<THostNode, TTextNode> = {
          k: K_ELEMENT,
          key: vnode.key,
          tg: tag,
          props: appliedProps,
          ref: null,
          rc: undefined,
          el: el,
          ch: mountedChildren,
        };
        if (vnode.ref !== null) scheduleRef(mounted, vnode.ref, el, isHidden(contextMap));
        if (formCh !== undefined) mounted.fc = formCh;
        if (hoisted) mounted.h = true;
        return mounted;
      }

      if ((flags & VNodeFlag.Portal) !== 0) {
        const portalVNode = vnode as PortalVNode;
        const targetContainer = portalVNode.container as THostNode;
        const portalBoundary: EventBoundary = hostHooks.mp?.(
          targetContainer,
          parentHost,
          boundary,
        ) ?? {
          parentBoundary: boundary,
          dispatchSynthetic(): void {},
        };
        return {
          k: K_PORTAL,
          key: vnode.key,
          cn: targetContainer,
          bd: portalBoundary,
          ch: mountChildren(
            targetContainer,
            normalizeChildren(portalVNode.props["children"]),
            null,
            contextMap,
            portalBoundary,
            tp,
            ".P",
          ),
        };
      }

      if ((flags & VNodeFlag.Suspense) !== 0) {
        const suspenseNode: MountedSuspense<THostNode, TTextNode> = {
          k: K_SUSPENSE,
          id: nextComponentId++,
          tp: tp,
          key: vnode.key,
          props: vnode.props as SuspenseProps,
          cx: contextMap,
          bd: boundary,
          pa: parentHost,
          c: null,
          fb: null,
          h: null,
          lv: true,
          sn: new WeakSet(),
        };
        recordBoundaries(suspenseNode);
        suspenseNode.c = renderSuspenseChild(suspenseNode, anchor);
        return suspenseNode;
      }

      if ((flags & VNodeFlag.Fragment) !== 0) {
        return {
          k: K_FRAGMENT,
          key: vnode.key,
          ch: mountChildren(
            parentHost,
            fragmentChildren(vnode.props["children"]),
            anchor,
            contextMap,
            boundary,
            tp,
          ),
        };
      }

      if ((flags & VNodeFlag.ClassComponent) !== 0) {
        const Ctor = vnode.type as ClassComponentCtor;
        const resolvedProps = resolveDefaultProps(Ctor, vnode.props);
        const resolvedContext = resolveClassContext(Ctor, contextMap);
        const instance = new Ctor(resolvedProps, resolvedContext);
        if (resolvedContext !== undefined && instance.context === undefined) {
          instance.context = resolvedContext;
        }
        const classNode: MountedClassComponent<THostNode, TTextNode> = {
          k: K_CLASS,
          tp: tp,
          key: vnode.key,
          ct: Ctor,
          it: instance,
          props: resolvedProps,
          ep: vnode.props,
          q: [],
          cb: [],
          f: false,
          ref: null,
          rc: undefined,
          cx: contextMap,
          bd: boundary,
          pa: parentHost,
          c: null,
          d: false,
          lv: true,
        };
        instance._updater = {
          dn(): unknown {
            // The empty text node is only a placeholder: React has no node for `null`.
            const child = classNode.c;
            return child?.k === K_TEXT && child.tx === "" ? null : firstHostNode(classNode);
          },
          es(partial, callback): void {
            if (!classNode.lv) return;
            classNode.q.push(partial);
            if (callback !== undefined) classNode.cb.push(callback);
            scheduleDirtyNode(classNode, isInTransition() ? "transition" : "default");
          },
          ef(callback): void {
            if (!classNode.lv) return;
            classNode.f = true;
            if (callback !== undefined) classNode.cb.push(callback);
            scheduleDirtyNode(classNode, isInTransition() ? "transition" : "default");
          },
        };
        const gdsfpMount = Ctor.getDerivedStateFromProps;
        if (typeof gdsfpMount === "function") {
          const derived = gdsfpMount(resolvedProps, instance.state);
          if (derived !== null) instance.state = { ...instance.state, ...derived };
        } else {
          if (typeof instance.getSnapshotBeforeUpdate !== "function") {
            instance.componentWillMount?.();
            instance.UNSAFE_componentWillMount?.();
          }
          instance.state = applyStateQueue(classNode, instance.state, resolvedProps);
          classNode.d = false;
          dirtyComponents.delete(classNode);
        }
        recordBoundaries(classNode);
        try {
          classNode.c = renderClassChild(classNode, anchor);
        } catch (err) {
          classNode.lv = false;
          throw err;
        }
        classNode.f = false;
        const hiddenClass = isHidden(contextMap);
        if (hiddenClass) classNode.off = true;
        if (vnode.ref !== null) scheduleRef(classNode, vnode.ref, instance, hiddenClass);
        if (!hiddenClass && typeof instance.componentDidMount === "function") {
          qe({
            tm: 1,
            cr: () => {
              instance.componentDidMount?.();
              return undefined;
            },
            cl: undefined,
            dp: [],
            pn: true,
          });
        }
        return classNode;
      }

      if ((flags & VNodeFlag.FunctionComponent) !== 0) {
        const comp: MountedComponent<THostNode, TTextNode> = {
          k: K_COMPONENT,
          id: nextComponentId++,
          tp: tp,
          key: vnode.key,
          type: vnode.type,
          props: vnode.props,
          ref: vnode.ref,
          hk: [],
          cx: contextMap,
          bd: boundary,
          pa: parentHost,
          c: null,
          d: false,
          lv: true,
          ec: false,
          ev: undefined,
        };
        recordBoundaries(comp);
        try {
          comp.c = renderComponentChild(comp, anchor);
        } catch (err) {
          // It never mounted: a setter kept from this render must not put its output in the DOM.
          comp.lv = false;
          throw err;
        }
        return comp;
      }

      const got = vnode.type === null ? "null" : typeof vnode.type;
      throw new EngineInvariantError(`Element type is invalid: got ${got}.`);
    }

    function isCompiled(vnode: VNode): vnode is CompiledBlockVNode<THostNode> {
      return ((vnode.flags ?? resolveFlags(vnode.type)) & VNodeFlag.CompiledBlock) !== 0;
    }

    function fits(vnode: CompiledBlockVNode<THostNode>): boolean {
      return vnode.factory.fallback?.fits(vnode.slots) !== false;
    }

    /** The plain element a block stands for; the block itself if it cannot say. */
    function asElement(vnode: CompiledBlockVNode<THostNode>): VNode {
      const rendered = vnode.factory.fallback?.render(vnode.slots);
      if (rendered === undefined) return vnode;
      return vnode.key === null ? rendered : { ...rendered, key: vnode.key };
    }

    function adoptElement(
      tree: HostTree<THostNode>,
      vnode: VNode,
      contextMap: ReadonlyMap<symbol, unknown>,
    ): MountedElement<THostNode, TTextNode> {
      const tag = vnode.type as string;
      applyElementProps(tree.el, EMPTY_RECORD, vnode.props, tag, true);
      const items = normalizeChildren(vnode.props["children"]);
      const ch = new Array<MountedNode<THostNode, TTextNode>>(items.length);
      let elements = 0;
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (typeof item === "string") {
          const el = host.createText(item);
          host.insertBefore(tree.el, el, tree.ch[elements]?.el ?? null);
          ch[i] = { k: K_TEXT, key: null, tx: item, el };
        } else if (!isNil(item)) {
          const below = tree.ch[elements];
          if (below !== undefined) ch[i] = adoptElement(below, item, contextMap);
          elements += 1;
        }
      }
      return {
        k: K_ELEMENT,
        key: vnode.key,
        tg: tag,
        props: vnode.props,
        ref: null,
        rc: undefined,
        el: tree.el,
        ch,
      };
    }

    /** Turns a mounted block into ordinary mounted elements without moving a node. */
    function adoptBlock(
      prev: MountedCompiledBlock<THostNode>,
      contextMap: ReadonlyMap<symbol, unknown>,
    ): MountedElement<THostNode, TTextNode> {
      const rendered = prev.fa.fallback?.render(prev.sl);
      const tree = prev.bk.release?.();
      if (rendered === undefined || !tree) {
        throw new EngineInvariantError("A compiled block cannot be handed to the VDOM.");
      }
      return adoptElement(tree, { ...rendered, key: prev.key }, contextMap);
    }

    function canReuseNode(prev: MountedNode<THostNode, TTextNode>, next: NormalizedChild): boolean {
      if (next === null) return false;
      if (typeof next === "string") {
        return prev.key === null && prev.k === K_TEXT;
      }
      if (prev.key !== next.key) return false;
      const vnode = next;
      const flags = vnode.flags ?? resolveFlags(vnode.type);
      if (prev.k === K_COMPILED) {
        if (isCompiled(vnode) && prev.fa === vnode.factory && fits(vnode)) return true;
        // The block can hand its elements to the VDOM, so the same tag is still the same node.
        const was = prev.fa.fallback?.render(prev.sl).type;
        const now = isCompiled(vnode) ? asElement(vnode).type : vnode.type;
        return was !== undefined && was === now;
      }
      if (isCompiled(vnode)) {
        // A node in the VDOM stays there: swapping back to a block would remount it.
        return prev.k === K_ELEMENT && prev.tg === asElement(vnode).type;
      }
      if ((flags & VNodeFlag.Element) !== 0) {
        if (prev.k === K_FRAGMENT) {
          return prev.vw === true && getHydrationWrapperMode(vnode.props) !== undefined;
        }
        return prev.k === K_ELEMENT && prev.tg === vnode.type;
      }
      if ((flags & VNodeFlag.FunctionComponent) !== 0) {
        return prev.k === K_COMPONENT && prev.type === vnode.type;
      }
      if ((flags & VNodeFlag.ClassComponent) !== 0) {
        return prev.k === K_CLASS && prev.ct === vnode.type;
      }
      if ((flags & VNodeFlag.Suspense) !== 0) {
        return prev.k === K_SUSPENSE;
      }
      if ((flags & VNodeFlag.Fragment) !== 0) {
        return prev.k === K_FRAGMENT && !prev.vt;
      }
      if ((flags & VNodeFlag.Portal) !== 0) {
        return prev.k === K_PORTAL && prev.cn === (vnode as PortalVNode).container;
      }
      return false;
    }

    function patchNormalizedChild(
      parentHost: THostNode,
      prev: MountedNode<THostNode, TTextNode> | null,
      next: string | VNode,
      anchor: THostNode | TTextNode | null,
      contextMap: ReadonlyMap<symbol, unknown>,
      boundary: EventBoundary | null,
      tp: string,
      reused = false,
    ): MountedNode<THostNode, TTextNode> {
      if (prev === null || (!reused && !canReuseNode(prev, next))) {
        if (prev !== null) unmountNode(prev);
        return mountNormalizedChild(parentHost, next, anchor, contextMap, boundary, tp);
      }

      if (prev.k === K_TEXT && typeof next === "string") {
        if (prev.tx !== next) {
          prev.tx = next;
          host.setText(prev.el, next);
        }
        return prev;
      }

      if (typeof next !== "string") {
        const vnode = isCompiled(next) ? asElement(next) : next;
        if (prev.k === K_COMPILED) {
          if (isCompiled(next) && prev.fa === next.factory && fits(next)) {
            prev.bk.patch(next.slots);
            prev.sl = next.slots;
            return prev;
          }
          const adopted = adoptBlock(prev, contextMap);
          return patchNormalizedChild(
            parentHost,
            adopted,
            next,
            anchor,
            contextMap,
            boundary,
            tp,
            true,
          );
        }

        if (prev.k === K_ELEMENT) {
          const fb = bindFormAction(
            prev.tg,
            vnode.props,
            contextMap,
            actionErrorHandler,
            queueFormReset,
            prev.fc,
          );
          const nextPropsToApply = fb ? fb[0] : vnode.props;
          const childContextMap = fb ? fb[1] : contextMap;
          if (fb) prev.fc = fb[2];
          const isSelect = prev.tg === "select";
          const prevMultiple = isSelect && Boolean(prev.props["multiple"]);
          applyElementProps(prev.el, prev.props, nextPropsToApply, prev.tg);
          prev.props = nextPropsToApply;
          const rawChildren = prev.tg === "noscript" ? null : vnode.props["children"];
          const prevOnly = prev.ch.length === 1 ? prev.ch[0] : undefined;
          if (
            isTextVal(rawChildren) &&
            prevOnly !== undefined &&
            prevOnly.k === K_TEXT &&
            prevOnly.key === null
          ) {
            const text = String(rawChildren);
            if (prevOnly.tx !== text) {
              prevOnly.tx = text;
              host.setText(prevOnly.el, text);
            }
          } else if (
            isVerifiedVNode(rawChildren) &&
            rawChildren.type !== REACT_FRAGMENT_SYMBOL &&
            prevOnly !== undefined
          ) {
            prev.ch[0] = patchNormalizedChild(
              prev.el,
              prevOnly,
              rawChildren,
              null,
              childContextMap,
              boundary,
              `${tp}.0`,
            );
          } else {
            prev.ch = patchChildrenList(
              prev.el,
              prev.ch,
              normalizeChildren(rawChildren),
              null,
              childContextMap,
              boundary,
              tp,
              true,
            );
          }
          if (isSelect) {
            const selVal =
              nextPropsToApply["value"] !== undefined
                ? nextPropsToApply["value"]
                : prevMultiple !== Boolean(nextPropsToApply["multiple"])
                  ? nextPropsToApply["defaultValue"]
                  : undefined;
            if (selVal !== undefined) {
              host.setProp(prev.el, "value" as SafePropKey, undefined, selVal);
            }
          }
          if (prev.ref !== vnode.ref) {
            scheduleRef(prev, vnode.ref, prev.el, isHidden(contextMap));
          }
          return prev;
        }

        if (prev.k === K_FRAGMENT) {
          prev.vt = vnode.props["vt"] as string | undefined;
          const at = positionAfter(prev, anchor);
          prev.ch = patchChildrenList(
            parentHost,
            prev.ch,
            fragmentChildren(vnode.props["children"]),
            at,
            contextMap,
            boundary,
            tp,
          );
          return prev;
        }

        if (prev.k === K_PORTAL) {
          const nextChildren = normalizeChildren(vnode.props["children"]);
          prev.ch = patchChildrenList(
            prev.cn,
            prev.ch,
            nextChildren,
            null,
            contextMap,
            prev.bd,
            tp,
          );
          return prev;
        }

        if (prev.k === K_SUSPENSE) {
          prev.bd = boundary;
          prev.pa = parentHost;
          const p = vnode.props as SuspenseProps;
          if (
            prev.hs === 1 &&
            prev.h0 !== null &&
            hydrationCursors === null &&
            !isHid(p) &&
            prev.h === null
          ) {
            if (prev.props !== p || prev.cx !== contextMap) {
              updateDehydratedActivity(prev, p, contextMap, anchor);
            }
          } else {
            if (prev.hs === 1 && prev.h0 === null) removePendingHydration(prev);
            prev.props = p;
            prev.cx = contextMap;
            prev.c = renderSuspenseChild(prev, anchor);
          }
          return prev;
        }

        if (prev.k === K_CLASS) {
          const reused = prev.ep === vnode.props && prev.cx === contextMap && !prev.d;
          prev.cx = contextMap;
          prev.bd = boundary;
          prev.pa = parentHost;
          if (prev.ref !== vnode.ref) {
            scheduleRef(prev, vnode.ref, prev.it, isHidden(contextMap));
          }
          if (!reused) {
            const nextProps = resolveDefaultProps(prev.ct, vnode.props);
            prev.ep = vnode.props;
            updateClass(prev, nextProps, anchor);
          }
          return prev;
        }

        if (prev.k === K_COMPONENT) {
          const prevMap = prev.cx;
          if (
            prev.ref === vnode.ref &&
            !prev.st &&
            ((prev.props === vnode.props && !prev.d) ||
              (isMemoType(prev.type) && prev.type.compare(prev.props, vnode.props)) ||
              (isRenderingTransition() &&
                prev.rf === true &&
                prevMap === contextMap &&
                !prev.d &&
                shallowEqualRecords(prev.props, vnode.props)))
          ) {
            // Context can still reach consumers below a skipped component.
            if (prevMap !== contextMap) propagateContext(prev, contextMap, anchor);
            return prev;
          }
          prev.props = vnode.props;
          prev.ref = vnode.ref;
          prev.cx = contextMap;
          prev.bd = boundary;
          prev.pa = parentHost;
          prev.d = false;
          prev.c = renderComponentChild(prev, anchor);
          return prev;
        }
      }

      unmountNode(prev);
      return mountNormalizedChild(parentHost, next, anchor, contextMap, boundary, tp);
    }

    function computeLisIndices(seq: Int32Array): Uint8Array {
      const n = seq.length;
      const inLis = new Uint8Array(n);
      const tails: number[] = [];
      const tailIndices: number[] = [];
      const prevIdx = new Int32Array(n).fill(-1);

      for (let i = 0; i < n; i += 1) {
        const val = seq[i];
        if (val === undefined || val < 0) continue;
        let lo = 0;
        let hi = tails.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if ((tails[mid] as number) < val) {
            lo = mid + 1;
          } else {
            hi = mid;
          }
        }
        tails[lo] = val;
        tailIndices[lo] = i;
        if (lo > 0) {
          prevIdx[i] = tailIndices[lo - 1] ?? -1;
        }
      }

      let cur = tailIndices.length > 0 ? (tailIndices[tailIndices.length - 1] ?? -1) : -1;
      while (cur >= 0) {
        inLis[cur] = 1;
        cur = prevIdx[cur] ?? -1;
      }
      return inLis;
    }

    function patchChildrenList(
      parentHost: THostNode,
      prevChildren: MountedNode<THostNode, TTextNode>[],
      nextChildren: NormalizedChild[],
      endAnchor: THostNode | TTextNode | null,
      contextMap: ReadonlyMap<symbol, unknown>,
      boundary: EventBoundary | null,
      tp: string,
      allowBulkClear = false,
    ): MountedNode<THostNode, TTextNode>[] {
      const prevLen = prevChildren.length;
      const nextLen = nextChildren.length;
      if (nextLen === 0) {
        if (prevLen === 0) return prevChildren;
        const clearFn = allowBulkClear && endAnchor === null ? host.clearChildren : undefined;
        for (const oldNode of prevChildren) {
          if (oldNode !== undefined) unmountNode(oldNode, clearFn === undefined);
        }
        clearFn?.(parentHost);
        return [];
      }

      let start = 0;
      let prevEnd = prevLen - 1;
      let nextEnd = nextLen - 1;

      // 1. Common prefix scan (zero Array/Map allocations, zero DOM moves)
      while (start <= prevEnd && start <= nextEnd) {
        const oldNode = prevChildren[start];
        const nextItem = nextChildren[start];
        if (isNil(oldNode) || isNil(nextItem) || !canReuseNode(oldNode, nextItem)) {
          break;
        }
        prevChildren[start] = patchNormalizedChild(
          parentHost,
          oldNode,
          nextItem,
          endAnchor,
          contextMap,
          boundary,
          `${tp}.${start}`,
          true,
        );
        start += 1;
      }
      if (start > prevEnd && start > nextEnd) {
        return prevChildren;
      }
      const nextMounted: MountedNode<THostNode, TTextNode>[] = prevChildren.slice(0, start);
      nextMounted.length = nextLen;

      // 2. Common suffix scan (zero Map allocations, zero DOM moves)
      while (prevEnd >= start && nextEnd >= start) {
        const oldNode = prevChildren[prevEnd];
        const nextItem = nextChildren[nextEnd];
        if (isNil(oldNode) || isNil(nextItem) || !canReuseNode(oldNode, nextItem)) {
          break;
        }
        nextMounted[nextEnd] = patchNormalizedChild(
          parentHost,
          oldNode,
          nextItem,
          endAnchor,
          contextMap,
          boundary,
          `${tp}.${nextEnd}`,
          true,
        );
        prevEnd -= 1;
        nextEnd -= 1;
      }

      // Fast path: everything matched via prefix + suffix
      if (start > prevEnd && start > nextEnd) {
        return nextMounted;
      }

      // Resolve anchor immediately following nextEnd
      let suffixAnchor = endAnchor;
      for (let k = nextEnd + 1; k < nextLen; k += 1) {
        const suffixNode = nextMounted[k];
        if (suffixNode !== undefined) {
          const first = firstHostNode(suffixNode);
          if (first !== null) {
            suffixAnchor = first;
            break;
          }
        }
      }

      // 3. Pure append/insert in the middle
      if (start > prevEnd) {
        for (let k = start; k <= nextEnd; k += 1) {
          const nextItem = nextChildren[k];
          if (isNil(nextItem)) continue;
          nextMounted[k] = mountNormalizedChild(
            parentHost,
            nextItem,
            suffixAnchor,
            contextMap,
            boundary,
            `${tp}.${k}`,
          );
        }
        return nextMounted;
      }

      const drop = (i: number): void => {
        const n = prevChildren[i];
        if (n !== undefined) unmountNode(n);
      };

      // 4. Pure removal in the middle
      if (start > nextEnd) {
        for (let k = start; k <= prevEnd; k += 1) drop(k);
        return nextMounted;
      }

      // 5. Middle diff with Longest Increasing Subsequence (integer-only Map, minimal DOM moves)
      const midCount = nextEnd - start + 1;
      const keyedOld = new Map<string | number, number>();
      const unkeyedOld: number[] = [];

      for (let k = start; k <= prevEnd; k += 1) {
        const oldChild = prevChildren[k];
        if (oldChild === undefined) continue;
        if (oldChild.key !== null) {
          const shadowed = keyedOld.get(oldChild.key);
          if (shadowed !== undefined) unkeyedOld.push(shadowed);
          keyedOld.set(oldChild.key, k);
        } else {
          const nextSame = nextChildren[k];
          if (isNil(nextSame) || !canReuseNode(oldChild, nextSame)) {
            unkeyedOld.push(k);
          }
        }
      }

      const sourceIndices = new Int32Array(midCount).fill(-1);
      let unkeyedCursor = 0;
      let maxOldIndex = -1;
      let moved = false;

      for (let k = start; k <= nextEnd; k += 1) {
        const nextItem = nextChildren[k];
        if (isNil(nextItem)) continue;

        let matchedOld: MountedNode<THostNode, TTextNode> | null = null;
        let matchedIdx = -1;

        const itemKey = typeof nextItem === "string" ? null : nextItem.key;
        if (itemKey !== null) {
          const foundIdx = keyedOld.get(itemKey);
          if (foundIdx !== undefined) {
            matchedIdx = foundIdx;
            matchedOld = prevChildren[foundIdx] ?? null;
            keyedOld.delete(itemKey);
          }
        } else {
          const sameOld = prevChildren[k];
          if (sameOld !== undefined && sameOld.key === null && canReuseNode(sameOld, nextItem)) {
            matchedIdx = k;
            matchedOld = sameOld;
          } else if (unkeyedCursor < unkeyedOld.length) {
            const foundIdx = unkeyedOld[unkeyedCursor];
            if (foundIdx !== undefined) {
              matchedIdx = foundIdx;
              matchedOld = prevChildren[foundIdx] ?? null;
              unkeyedOld[unkeyedCursor] = -1;
              unkeyedCursor += 1;
            }
          }
        }

        const reused = matchedOld !== null && canReuseNode(matchedOld, nextItem);
        if (reused) {
          sourceIndices[k - start] = matchedIdx;
          if (matchedIdx < maxOldIndex) {
            moved = true;
          } else {
            maxOldIndex = matchedIdx;
          }
          nextMounted[k] = patchNormalizedChild(
            parentHost,
            matchedOld,
            nextItem,
            suffixAnchor,
            contextMap,
            boundary,
            `${tp}.${k}`,
          );
        } else {
          if (matchedOld !== null) unmountNode(matchedOld);
          nextMounted[k] = mountNormalizedChild(
            parentHost,
            nextItem,
            suffixAnchor,
            contextMap,
            boundary,
            `${tp}.${k}`,
          );
        }
      }

      for (const idx of keyedOld.values()) drop(idx);
      for (let i = unkeyedCursor; i < unkeyedOld.length; i += 1) {
        const idx = unkeyedOld[i];
        if (idx !== undefined && idx >= 0) drop(idx);
      }

      const inLis = moved ? computeLisIndices(sourceIndices) : null;
      let currentAnchor = suffixAnchor;
      for (let k = nextEnd; k >= start; k -= 1) {
        const node = nextMounted[k];
        if (node === undefined) continue;
        const rel = k - start;
        const isNew = sourceIndices[rel] === -1;
        const needsMove = isNew || (inLis !== null && inLis[rel] === 0);
        if (needsMove) {
          insertMountedBefore(parentHost, node, currentAnchor);
        }
        const first = firstHostNode(node);
        if (first !== null) {
          currentAnchor = first;
        }
      }

      return nextMounted;
    }

    function applyNP(n: MountedSuspense<THostNode, TTextNode>): boolean {
      const p = n.p;
      if (!p) return false;
      n.p = undefined;
      if (p[0]) n.props = p[0];
      n.cx = p[1];
      return true;
    }

    function updateDehydratedActivity(
      node: MountedSuspense<THostNode, TTextNode>,
      nextProps: SuspenseProps | undefined,
      nextCtx: ReadonlyMap<symbol, unknown>,
      anchor: THostNode | TTextNode | null,
    ): void {
      const hidden = hasHiddenAncestor(node);
      if (!hidden && selectiveMode && nextProps !== undefined && node !== ihFailed) {
        ihNode = node;
        throw node;
      }
      node.p = [nextProps ?? node.p?.[0], nextCtx];
      if (hidden) return;
      const alreadyFailed = node === ihFailed;
      ihFailed = null;
      if ((!alreadyFailed && !hydrateBoundaryNow(node)) || isRenderingTransition()) return;
      let susp = false;
      prewarmSuspenseTree((node.p?.[0] ?? node.props).children, nextCtx, node.tp, () => {
        susp = true;
      });
      const commit = (at: THostNode | TTextNode | null): void => {
        applyNP(node);
        deleteDehydrated(node);
        node.c = renderSuspenseChild(node, at);
      };
      if (!susp) {
        commit(anchor);
      } else if (!isAct(node)) {
        scheduler.schedule("default", () => {
          if (!node.lv || node.hs !== 1 || node.p === undefined || !hydrateBoundaryNow(node)) {
            return;
          }
          commit(null);
          commitEffects();
        });
      } else if (activeSuspense !== null) {
        throw lastThrown;
      }
    }

    function propagateContext(
      node: MountedNode<THostNode, TTextNode>,
      contextMap: ReadonlyMap<symbol, unknown>,
      anchor: THostNode | TTextNode | null,
    ): void {
      if (node.k === K_TEXT || node.k === K_COMPILED) return;
      if (node.k === K_ELEMENT || node.k === K_FRAGMENT || node.k === K_PORTAL) {
        for (const child of node.ch) {
          if (child !== undefined) propagateContext(child, contextMap, anchor);
        }
        return;
      }
      if (node.k === K_SUSPENSE) {
        const act = isAct(node);
        if (node.hs === 1 && hydrationCursors === null) {
          if (act || !hasOnlyCtxKey(node.cx, contextMap, SUSPENSE_LIST_CONTEXT._id)) {
            updateDehydratedActivity(node, undefined, contextMap, anchor);
          } else {
            node.cx = contextMap;
          }
          return;
        }
        node.cx = contextMap;
        if (act && isHid(node.props)) {
          scheduleIdle(node);
          return;
        }
        const prevSuspense = activeSuspense;
        if (!act) activeSuspense = node;
        try {
          if (node.c !== null) propagateContext(node.c, contextMap, anchor);
        } catch (err) {
          if (!isThenable(err) || act) throw err;
          wakeSuspense(node, err);
          showFallback(node, positionAfter(node, anchor));
        } finally {
          activeSuspense = prevSuspense;
        }
        return;
      }
      if (node.k === K_CLASS) {
        node.cx = contextMap;
        const nextCtx = resolveClassContext(node.ct, contextMap);
        // `d` here is an update that waited while the tree was hidden.
        if (node.d || (node.ct.contextType !== undefined && node.it.context !== nextCtx)) {
          updateClass(node, node.props, anchor);
        } else if (node.c !== null) {
          propagateContext(node.c, contextMap, anchor);
        }
        return;
      }
      const prevMap = node.cx;
      node.cx = contextMap;
      if (isContextProvider(node.type)) {
        const nextMap = provideContext(node, node.type._context._id, node.props["value"]);
        if (node.c !== null) propagateContext(node.c, nextMap, anchor);
        return;
      }
      if (node.d || isContextConsumer(node.type) || anyChanged(node.rx, prevMap, contextMap)) {
        node.d = false;
        node.c = renderComponentChild(node, anchor);
        return;
      }
      if (node.c !== null) propagateContext(node.c, contextMap, anchor);
    }

    function unmountNode(node: MountedNode<THostNode, TTextNode>, removeHost = true): void {
      const remove = removeHost && !keepHostNodes;
      if (node.k === K_TEXT) {
        if (remove) host.removeNode(node.el);
      } else if (node.k === K_COMPILED) {
        if (remove) node.bk.unmount();
      } else if (node.k === K_ELEMENT || node.k === K_FRAGMENT || node.k === K_PORTAL) {
        if (node.k === K_PORTAL) node.bd.release?.();
        namedWrappers.delete(node as MountedFragment<THostNode, TTextNode>);
        if (node.k === K_ELEMENT) {
          if (!keepHostNodes && node.off !== true) detachRef(node.ref, node.rc);
          if (!remove) {
            for (const k in node.props) {
              if (isEventPropName(k)) {
                const sk = host.security.validatePropKey(k);
                if (sk !== null) host.setProp(node.el, sk, node.props[k], undefined);
              }
            }
          }
        }
        const rmChild =
          node.k === K_PORTAL || (node.k === K_ELEMENT && node.h)
            ? true
            : node.k === K_ELEMENT
              ? false
              : removeHost;
        // Portal content was never server rendered, so it is always taken down.
        const prevKeep = keepHostNodes;
        if (node.k === K_PORTAL) keepHostNodes = false;
        for (const child of node.ch) {
          if (child !== undefined) unmountNode(child, rmChild);
        }
        keepHostNodes = prevKeep;
        if (node.k === K_ELEMENT && (remove || node.h)) host.removeNode(node.el);
      } else {
        node.lv = false;
        hiddenWrappers.delete(node as MountedSuspense<THostNode, TTextNode>);
        dirtyComponents.delete(node);
        continuousDirty.delete(node);
        idleNodes.delete(node);
        if (node.k === K_CLASS) {
          const committed = !keepHostNodes && node.off !== true;
          if (committed) node.it.componentWillUnmount?.();
          node.it._updater = null;
          if (committed) detachRef(node.ref, node.rc);
        }
        if (node.k === K_COMPONENT) cleanupHooks(node.hk, cleanUpLater);
        if (node.k === K_SUSPENSE) {
          if (node.hs === 1) deleteDehydrated(node, remove, true);
          if (node.fb !== null) {
            unmountNode(node.fb, removeHost);
            node.fb = null;
            node.h = null;
          }
        }
        if (node.c !== null) {
          unmountNode(node.c, removeHost);
          node.c = null;
        }
      }
    }

    const rootPromises = new WeakSet<PromiseLike<unknown>>();

    function attachWakeable(
      seen: WeakSet<PromiseLike<unknown>>,
      promise: PromiseLike<unknown>,
      wake: () => void,
    ): void {
      if (!seen.has(promise)) {
        seen.add(promise);
        promise.then(wake, wake);
      }
    }

    function reportUncaughtError(err: unknown, retry?: () => void): void {
      if (retry !== undefined && isThenable(err)) {
        attachWakeable(rootPromises, err, retry);
        return;
      }
      if (hostHooks.ou !== undefined) {
        hostHooks.ou(err, { componentStack: "0" });
        return;
      }
      throw err;
    }

    function tearDown(): void {
      clearPending();
      if (tail !== null) {
        dropTail(tail);
        tail = null;
      }
      if (rootNode !== null) {
        unmountNode(rootNode);
        rootNode = null;
      }
      // As in React, `root.unmount()` is done with every cleanup when it returns.
      runLateCleanups();
      dirtyComponents.clear();
      continuousDirty.clear();
      selectiveMode = false;
      pendingReplay = null;
      if (pendingHydrations !== null) {
        pendingHydrations = null;
        hostHooks.sp?.(undefined);
      }
      pendingMismatch = null;
      resetPendingCommit();
    }

    /** As in React, an error no boundary catches takes the whole tree down. */
    function failRoot(err: unknown): void {
      if (!isThenable(err)) tearDown();
    }

    function resetPendingCommit(): void {
      pendingEffects = createEffectBuckets();
      strictHydrateEffects = null;
      pendingRefs = null;
      pendingDetaches = null;
    }

    function clearPending(): ((error: unknown) => void) | undefined {
      if (!hydrationPending) return undefined;
      hydrationPending = false;
      const h = pendingErrorHandler;
      pendingErrorHandler = undefined;
      hostHooks.sp?.(undefined);
      host.clearChildren?.(container);
      return h;
    }

    return {
      render(element: unknown): void {
        const renderPass = (next: unknown, fromTransition: boolean): void => {
          hydrateTail(Number.POSITIVE_INFINITY);
          // An update before hydration finished replaces the server HTML, as in React.
          const earlyHandler = clearPending();
          const prevTrans = setRenderingTransition(fromTransition || isInTransition());
          try {
            rootNode = patchSingleChild(
              container,
              rootNode,
              next,
              null,
              EMPTY_CONTEXT_MAP,
              null,
              rootPath,
            );
            commitEffects();
            earlyHandler?.(
              new Error(
                "This root received an early update, before anything was able hydrate. Switched the entire root to client rendering.",
              ),
            );
          } catch (err) {
            if (ihNode !== null && err === ihNode) {
              if (handleIh()) renderPass(next, fromTransition);
              return;
            }
            if (isThenable(err) && (fromTransition || isInTransition())) {
              const finishSuspense = beginTransitionSuspense();
              attachWakeable(rootPromises, err, () => {
                renderPass(next, true);
                finishSuspense();
              });
              return;
            }
            reportUncaughtError(err, () => renderPass(next, false));
          } finally {
            setRenderingTransition(prevTrans);
          }
        };
        renderPass(element, false);
      },

      hydrate(
        element: unknown,
        onRecoverableError?: (error: unknown) => void,
        deferTarget?: unknown,
      ): boolean {
        if (!host.firstChild || !host.nextSibling || !host.isMatchingElement || !host.isTextNode) {
          this.render(element);
          return false;
        }
        const first = host.firstChild;
        const sib = host.siblingAfter ?? host.nextSibling;
        let hover: { readonly t: unknown; readonly r: () => void } | undefined;
        const run = (hasCause: boolean, cause?: unknown): boolean => {
          hydrationPending = false;
          pendingErrorHandler = undefined;
          hydrationReported = false;
          pendingMismatch = null;
          lastThrown = null;
          suppressHydration = false;
          recoveryCaught = false;
          selectiveMode = !hasCause && deferTarget !== undefined;
          deferBoundaries = selectiveMode;
          hydrationCursors = hasCause ? null : new Map([[container, first(container)]]);
          errHandler = onRecoverableError;
          strictHydrateEffects = hasCause ? null : [[], []];
          const prevFb = inClientFallback;
          if (hasCause) inClientFallback = true;
          const firstOld = hasCause ? (host.rawFirstChild?.(container) ?? first(container)) : null;
          try {
            rootNode = patchSingleChild(
              container,
              hasCause ? null : rootNode,
              element,
              null,
              EMPTY_CONTEXT_MAP,
              null,
              rootPath,
            );
            if (hasCause) {
              const firstNew = firstHostNode(rootNode);
              for (let cur = firstOld; cur !== null && cur !== firstNew; ) {
                const next = sib(cur);
                host.removeNode(cur);
                cur = next;
              }
            } else if (hydrationReported) {
              // After a mismatch patched in place, what is left over is the server's stale markup.
              trimHydrationSiblings(container);
            } else {
              // As in React, nodes after matching content stay: extensions and analytics add them.
              hydrationCursors?.delete(container);
            }
          } catch (err) {
            resetPendingCommit();
            if (isThenable(err)) {
              hydrationPending = true;
              pendingErrorHandler = onRecoverableError;
              hostHooks.sp?.((t, replay) => {
                if (replay) hover = { t, r: replay };
                else if (replay === undefined && hydrationPending) run(false);
                // Still suspended: swallow the event, as React does.
                return hydrationPending;
              });
              reportUncaughtError(err, () => {
                if (!hydrationPending) return;
                run(hasCause, cause);
              });
              return true;
            }
            if (!hasCause) {
              const mm = err === MISMATCH ? pendingMismatch : null;
              if (rootNode !== null) {
                unmountNode(rootNode);
                rootNode = null;
              }
              const res = run(true, err);
              if (mm !== null) onRecoverableError?.(mm);
              return res;
            }
            reportUncaughtError(err);
            return false;
          } finally {
            inClientFallback = prevFb;
            deferBoundaries = false;
            hydrationCursors = null;
          }
          if (pendingHydrations === null) hostHooks.sp?.(undefined);
          commitEffects();
          if (hover !== undefined) {
            const { t, r } = hover;
            hover = undefined;
            // A boundary still waiting takes the replay over.
            if (!interceptPendingHydration(t, r)) setTimeout(r, 0);
          }
          if (hasCause && !recoveryCaught && cause !== MISMATCH) {
            onRecoverableError?.(
              new Error(
                "There was an error while hydrating but React was able to recover by instead client rendering the entire root.",
                { cause },
              ),
            );
          }
          return !hasCause && deferTarget !== undefined && deferTarget !== true
            ? interceptPendingHydration(deferTarget)
            : false;
        };
        return run(false);
      },

      sh(target: unknown, replay?: () => void): void {
        if (replay !== undefined) {
          interceptPendingHydration(target, replay);
          return;
        }
        const b = findPendingBoundary(target);
        if (b !== null) {
          b.r = ++explicitPri;
          scheduleDrain();
        }
      },

      unmount: tearDown,

      flushSync(): void {
        try {
          scheduler.flushSync();
          flushDirtyComponents();
          scheduler.flushSync();
        } catch (err) {
          failRoot(err);
          reportUncaughtError(err);
        }
      },
      rt: () => rootNode,
      pi: () =>
        rootNode?.k === K_CLASS ? rootNode.it : rootNode?.k === K_ELEMENT ? rootNode.el : null,
    };
  }

  return { createRoot };
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const EMPTY_RECORD: Readonly<Record<string, unknown>> = Object.freeze({});
const EMPTY_CHILDREN: NormalizedChild[] = [];
const EMPTY_CONTEXT_MAP: ReadonlyMap<symbol, unknown> = new Map();

function isNil<T>(v: T | null | undefined): v is null | undefined {
  return v == null;
}

function isTextVal(v: unknown): v is string | number | bigint {
  return typeof v === "string" || typeof v === "number" || typeof v === "bigint";
}

const isHidden = (map: ReadonlyMap<symbol, unknown>): boolean =>
  map.get(ACTIVITY_HIDDEN_CONTEXT._id) === true;

function isHeadHoistTag(tag: string): boolean {
  return tag === "title" || tag === "meta" || tag === "link";
}

function isReservedProp(k: string): boolean {
  return k === "children" || k === "key" || k === "ref";
}

function resolveElementNs(tag: string, prevNs: string | undefined): string | undefined {
  return tag === "svg" ? SVG_NAMESPACE : tag === "math" ? MATHML_NAMESPACE : prevNs;
}

function wrapActionFn(
  origAction: (formData: FormData) => unknown,
  method: string,
  channel: FormStatusChannel,
  handle: (error: unknown) => boolean,
  onTransitionIdle: (fn: () => void, forceDefer?: boolean) => void,
): (formData: FormData) => unknown {
  // As in React, an action's error goes to the nearest boundary, not to the submit event.
  const fail = (error: unknown): void => {
    channel.pu(IDLE_FORM_STATUS);
    if (!handle(error)) throw error;
  };
  return (formData: FormData): unknown => {
    const reset = (): void => {
      channel.pu(IDLE_FORM_STATUS);
    };
    try {
      // Invoke the action synchronously inside a transition scope so sync form actions
      // stay transitions, and publish pending status when the action is async or
      // schedules a transition update that may suspend.
      const { r: result, u: updated } = runTransition(() => origAction(formData));
      if (isThenable(result)) {
        channel.pu({ pending: true, data: formData, method, action: origAction });
        return result.then((val) => {
          onTransitionIdle(reset);
          return val;
        }, fail);
      }
      if (updated) {
        channel.pu({ pending: true, data: formData, method, action: origAction });
        onTransitionIdle(reset, true);
        return result;
      }
      reset();
      return result;
    } catch (err) {
      fail(err);
    }
  };
}

function coerceFormAction(action: unknown): FormStatus["action"] {
  return isNil(action) || typeof action === "symbol" || typeof action === "boolean"
    ? null
    : (action as FormStatus["action"]);
}

const formChannelMaps = new WeakMap<
  FormStatusChannel,
  { readonly b: ReadonlyMap<symbol, unknown>; readonly m: ReadonlyMap<symbol, unknown> }
>();

function getFormContextMap(
  channel: FormStatusChannel,
  base: ReadonlyMap<symbol, unknown>,
): ReadonlyMap<symbol, unknown> {
  const cached = formChannelMaps.get(channel);
  if (cached !== undefined && cached.b === base) return cached.m;
  const map = new Map(base).set(FORM_STATUS_CONTEXT._id, channel);
  formChannelMaps.set(channel, { b: base, m: map });
  return map;
}

function bindFormAction(
  tag: string,
  props: Readonly<Record<string, unknown>>,
  contextMap: ReadonlyMap<symbol, unknown>,
  getHandle: () => (error: unknown) => boolean,
  onTransitionIdle: (fn: () => void, forceDefer?: boolean) => void,
  existing?: FormStatusChannel,
):
  | readonly [Readonly<Record<string, unknown>>, ReadonlyMap<symbol, unknown>, FormStatusChannel]
  | null {
  if (
    tag === "form" &&
    (props["action"] !== undefined || typeof props["onSubmit"] === "function")
  ) {
    const channel = existing ?? createFormStatusChannel();
    const nextMap = getFormContextMap(channel, contextMap);
    const method = typeof props["method"] === "string" ? props["method"] : "get";
    const coercedAction = coerceFormAction(props["action"]);
    let patched: Record<string, unknown> | undefined;
    if (typeof props["action"] === "function") {
      patched = {
        ...props,
        action: wrapActionFn(
          props["action"] as (formData: FormData) => unknown,
          method,
          channel,
          getHandle(),
          onTransitionIdle,
        ),
      };
    }
    const origOnSubmit = props["onSubmit"];
    if (typeof origOnSubmit === "function") {
      const target = patched ?? { ...props };
      target["onSubmit"] = (event: unknown): unknown =>
        runWithActiveSubmit(channel, method, coercedAction, event, () =>
          (origOnSubmit as (e: unknown) => unknown)(event),
        );
      patched = target;
    }
    return [patched ?? props, nextMap, channel];
  }
  if ((tag === "button" || tag === "input") && typeof props["formAction"] === "function") {
    const ctxChannel = contextMap.get(FORM_STATUS_CONTEXT._id) as FormStatusChannel | undefined;
    const channel = existing ?? ctxChannel ?? createFormStatusChannel();
    const method = typeof props["formMethod"] === "string" ? props["formMethod"] : "post";
    const wrapped = wrapActionFn(
      props["formAction"] as (formData: FormData) => unknown,
      method,
      channel,
      getHandle(),
      onTransitionIdle,
    );
    return [{ ...props, formAction: wrapped }, contextMap, channel];
  }
  return null;
}

function readCtx<T>(
  map: ReadonlyMap<symbol, unknown>,
  ctx: { readonly _id: symbol; readonly _d: T },
): T {
  return map.has(ctx._id) ? (map.get(ctx._id) as T) : ctx._d;
}

/** The queued effects, once each and in the order they are declared. */
function inHookOrder(
  hooks: readonly HookSlot[],
  queued: readonly EffectRecord[] | undefined,
): EffectRecord[] | undefined {
  if (queued === undefined) return undefined;
  const waiting = new Set(queued);
  const ordered: EffectRecord[] = [];
  for (const slot of hooks) {
    if ((slot.t === 3 || slot.t === 5) && waiting.has(slot.rc)) ordered.push(slot.rc);
  }
  return ordered;
}

function anyChanged(
  read: ReadonlySet<symbol> | undefined,
  prev: ReadonlyMap<symbol, unknown>,
  next: ReadonlyMap<symbol, unknown>,
): boolean {
  if (read === undefined) return false;
  for (const id of read) if (!Object.is(prev.get(id), next.get(id))) return true;
  return false;
}

function hasOnlyCtxKey(
  a: ReadonlyMap<symbol, unknown>,
  b: ReadonlyMap<symbol, unknown>,
  skip: symbol,
): boolean {
  for (const [k, v] of b) if (k !== skip && a.get(k) !== v) return false;
  for (const k of a.keys()) if (k !== skip && !b.has(k)) return false;
  return true;
}

function resolveClassContext(
  ctor: ClassComponentCtor,
  contextMap: ReadonlyMap<symbol, unknown>,
  previous?: unknown,
): unknown {
  const ctxType = ctor.contextType;
  if (ctxType !== undefined) return readCtx(contextMap, ctxType);
  if (ctor.contextTypes === undefined) return EMPTY_OBJECT;
  return readLegacyContext(ctor.contextTypes, contextMap, previous);
}
