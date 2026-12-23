import { type SafePropKey, needsUrlSanitizing } from "@reactant/security";
import {
  EngineInvariantError,
  REACT_FRAGMENT_SYMBOL,
  REACT_PORTAL_SYMBOL,
  VNodeFlag,
  isEventPropName,
} from "@reactant/shared";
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
  ACTIVITY_HIDDEN_CONTEXT,
  STRICT_MODE_CONTEXT,
  SUSPENSE_LIST_CONTEXT,
  type SuspenseProps,
  getHydrationWrapperMode,
  use,
} from "./suspense.ts";
import {
  type CompiledBlockFactory,
  type CompiledBlockVNode,
  type ComponentFn,
  type VNode,
  type VNodeKey,
  type VNodeType,
  isForwardRefType,
  isLazyType,
  isMemoType,
  isVerifiedVNode,
  resolveFlags,
} from "./vnode.ts";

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
  scheduleHydration(target: unknown, replay?: () => void): void;
  unmount(): void;
  flushSync(): void;
}

interface MountedText<TTextNode> {
  readonly kind: typeof K_TEXT;
  key: VNodeKey;
  text: string;
  hostNode: TTextNode;
}

interface MountedElement<THostNode, TTextNode> {
  readonly kind: typeof K_ELEMENT;
  key: VNodeKey;
  tag: string;
  props: Readonly<Record<string, unknown>>;
  ref: RefTarget<unknown> | null;
  refCleanup: RefCleanup | undefined;
  hostNode: THostNode;
  children: MountedNode<THostNode, TTextNode>[];
  formChannel?: FormStatusChannel;
  hoisted?: boolean;
}

interface MountedFragment<THostNode, TTextNode> {
  readonly kind: typeof K_FRAGMENT;
  key: VNodeKey;
  children: MountedNode<THostNode, TTextNode>[];
  /** A list of children rather than a `<Fragment>` element. */
  implicit?: boolean;
}

interface MountedPortal<THostNode, TTextNode> {
  readonly kind: typeof K_PORTAL;
  key: VNodeKey;
  container: THostNode;
  boundary: EventBoundary;
  children: MountedNode<THostNode, TTextNode>[];
}

interface MountedCompiledBlock<THostNode> {
  readonly kind: typeof K_COMPILED;
  key: VNodeKey;
  factory: CompiledBlockFactory<THostNode>;
  block: RenderNode<THostNode, readonly unknown[]>;
}

interface MountedSuspense<THostNode, TTextNode> {
  readonly kind: typeof K_SUSPENSE;
  readonly id: number;
  readonly treePath: string;
  key: VNodeKey;
  props: SuspenseProps;
  contextMap: ReadonlyMap<symbol, unknown>;
  boundary: EventBoundary | null;
  parentHost: THostNode;
  child: MountedNode<THostNode, TTextNode> | null;
  fallbackNode: MountedNode<THostNode, TTextNode> | null;
  hiddenDisplays: Map<THostNode | TTextNode, unknown> | null;
  suspended: boolean;
  mounted: boolean;
  attachedPromises: WeakSet<PromiseLike<unknown>>;
  hydrateState?: 0 | 1 | 2;
  hydrateStart?: THostNode | TTextNode | null;
  hydrateEnd?: THostNode | TTextNode | null;
  hydratePri?: number;
}

interface MountedClassComponent<THostNode, TTextNode> {
  readonly kind: typeof K_CLASS;
  readonly id: number;
  readonly treePath: string;
  key: VNodeKey;
  ctor: ClassComponentCtor;
  instance: Component<Record<string, unknown>, Record<string, unknown>>;
  props: Readonly<Record<string, unknown>>;
  /** The element's own props: identical ones mean the element was reused. */
  elementProps: Readonly<Record<string, unknown>>;
  /** `setState` calls not yet applied to `instance.state`. */
  queue: SetStatePartial[];
  callbacks: (() => void)[];
  /** Skip `shouldComponentUpdate`: forced, or the last render did not finish. */
  force: boolean;
  ref: RefTarget<unknown> | null;
  refCleanup: RefCleanup | undefined;
  contextMap: ReadonlyMap<symbol, unknown>;
  boundary: EventBoundary | null;
  parentHost: THostNode;
  child: MountedNode<THostNode, TTextNode> | null;
  dirty: boolean;
  mounted: boolean;
}

interface MountedComponent<THostNode, TTextNode> {
  readonly kind: typeof K_COMPONENT;
  readonly id: number;
  readonly treePath: string;
  key: VNodeKey;
  type: VNodeType;
  props: Readonly<Record<string, unknown>>;
  ref: RefTarget<unknown> | null;
  hooks: HookSlot[];
  contextMap: ReadonlyMap<symbol, unknown>;
  boundary: EventBoundary | null;
  parentHost: THostNode;
  child: MountedNode<THostNode, TTextNode> | null;
  dirty: boolean;
  mounted: boolean;
  errorCaught: boolean;
  caughtError: unknown;
  readsContext?: boolean;
  readsFormStatus?: boolean;
  provided?: ProvidedContext;
  /** The last render threw, so `props` are ahead of what is on screen. */
  stale?: boolean;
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
  readonly base: ReadonlyMap<symbol, unknown>;
  readonly value: unknown;
  readonly map: ReadonlyMap<symbol, unknown>;
}

/**
 * A provider hands down the same map until its value or the outer context changes, so that
 * re-rendering it does not re-render every consumer below.
 */
function provideContext(
  provider: { contextMap: ReadonlyMap<symbol, unknown>; provided?: ProvidedContext },
  id: symbol,
  value: unknown,
): ReadonlyMap<symbol, unknown> {
  const last = provider.provided;
  if (last !== undefined && last.base === provider.contextMap && Object.is(last.value, value)) {
    return last.map;
  }
  const map = new Map(provider.contextMap).set(id, value);
  provider.provided = { base: provider.contextMap, value, map };
  return map;
}

export interface ReconcilerHostHooks<THostNode> {
  readonly attachEventBoundary?: (hostNode: THostNode, boundary: EventBoundary | null) => void;
  readonly createPortalBoundary?: (
    container: THostNode,
    reactParentHost: THostNode,
    parentBoundary: EventBoundary | null,
  ) => EventBoundary;
  readonly mountHeadNode?: (
    tag: string,
    hostNode: THostNode,
    props: Readonly<Record<string, unknown>>,
  ) => boolean;
  readonly onCaughtError?: ((error: unknown, info?: unknown) => void) | undefined;
  readonly onUncaughtError?: ((error: unknown, info?: unknown) => void) | undefined;
  readonly onHydrated?: ((node: unknown) => void) | undefined;
  readonly onDeleted?: ((node: unknown) => void) | undefined;
  readonly isContinuousUpdate?: () => boolean;
  readonly identifierPrefix?: string | undefined;
  readonly setPendingHydrationHandler?: (
    handler: ((target: unknown, replay?: (() => void) | false) => boolean) | undefined,
  ) => void;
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
    if (input === null || input === undefined || typeof input === "boolean") {
      out.push(null);
      return;
    }
    if (typeof input === "string") {
      out.push(input);
      return;
    }
    if (typeof input === "number" || typeof input === "bigint") {
      out.push(String(input));
      return;
    }
    if (Array.isArray(input)) {
      for (let i = 0; i < input.length; i += 1) {
        flattenChildren(input[i], out);
      }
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
    if (input === null || input === undefined || typeof input === "boolean") {
      return EMPTY_CHILDREN;
    }
    if (typeof input === "string" || isVerifiedVNode(input)) return [input];
    if (typeof input === "number" || typeof input === "bigint") return [String(input)];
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
    if (node === null || node === undefined) return null;
    if (node.kind === K_TEXT) return node.hostNode;
    if (node.kind === K_ELEMENT) return node.hoisted === true ? null : node.hostNode;
    if (node.kind === K_COMPILED) return node.block.firstHostNode();
    if (node.kind === K_PORTAL) return null;
    if (node.kind === K_COMPONENT || node.kind === K_CLASS) return edgeHostNode(node.child, last);
    if (node.kind === K_SUSPENSE) {
      if (node.hydrateState === 1) {
        return (last ? node.hydrateEnd : node.hydrateStart) ?? null;
      }
      // Hidden content comes first, then the fallback that stands in for it.
      const [near, far] = last ? [node.fallbackNode, node.child] : [node.child, node.fallbackNode];
      return edgeHostNode(near, last) ?? edgeHostNode(far, last);
    }
    const list = node.children;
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
    if (out === null || out === undefined || typeof out === "boolean") return "";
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
        if (isReservedProp(rawKey)) continue;
        const nextVal = nextProps[rawKey];
        if (
          nextVal === undefined &&
          prevProps[rawKey] !== undefined &&
          Object.hasOwn(prevProps, rawKey) &&
          !Object.hasOwn(nextProps, rawKey)
        ) {
          const safeKey = host.security.validatePropKey(rawKey);
          if (safeKey !== null) {
            host.setProp(hostNode, safeKey, prevProps[rawKey], undefined);
          }
        }
      }
    }

    for (const rawKey in nextProps) {
      if (isReservedProp(rawKey)) continue;
      const prevValue = prevProps[rawKey];
      const nextValue = nextProps[rawKey];
      if (prevValue === nextValue || Object.is(prevValue, nextValue)) continue;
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
        const safeUrl = host.security.sanitizeUrl(nextValue, rawKey);
        host.setUrlProp(hostNode, safeKey, safeUrl);
        continue;
      }

      if (hydrating && rawKey !== "action" && rawKey !== "formAction" && !isEventPropName(rawKey)) {
        continue;
      }

      host.setProp(hostNode, safeKey, prevValue, nextValue);
    }
  }

  function createEffectBuckets(): {
    insertion: EffectRecord[];
    layout: EffectRecord[];
    passive: EffectRecord[];
  } {
    return { insertion: [], layout: [], passive: [] };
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
      if (record.pending && record.cleanup !== undefined) {
        const prevCleanup = record.cleanup;
        record.cleanup = undefined;
        try {
          prevCleanup();
        } catch (error) {
          fail(record, error);
        }
      }
    }
    for (const record of records) {
      if (!record.pending) continue;
      record.pending = false;
      try {
        const nextCleanup = record.create();
        record.cleanup = typeof nextCleanup === "function" ? nextCleanup : undefined;
      } catch (error) {
        fail(record, error);
      }
    }
    if (unhandled !== null) throw (unhandled as { readonly error: unknown }).error;
  }

  function cleanupEffectList(records: EffectRecord[]): void {
    for (const record of records) {
      if (record.cleanup !== undefined) {
        const prevCleanup = record.cleanup;
        record.cleanup = undefined;
        prevCleanup();
      }
    }
  }

  function replayStrictEffects(layout: EffectRecord[], passive: EffectRecord[]): void {
    const lists = [layout, passive];
    for (const list of lists) cleanupEffectList(list);
    for (const list of lists) {
      for (const record of list) {
        const nextCleanup = record.create();
        record.cleanup = typeof nextCleanup === "function" ? nextCleanup : undefined;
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
    let strictHydrateEffects: { layout: EffectRecord[]; passive: EffectRecord[] } | null = null;
    let pendingRefs: (() => void)[] | null = null;
    /** Run before any attach, so no ref is set while another still holds the old node. */
    let pendingDetaches: (() => void)[] | null = null;
    let flushScheduled = false;
    let currentNamespace: string | undefined;
    let hydrationCursors: Map<THostNode, THostNode | TTextNode | null> | null = null;
    let pendingHydrations: MountedSuspense<THostNode, TTextNode>[] | null = null;
    let deferBoundaries = false;
    let selectiveMode = false;
    let drainScheduled = false;
    let pendingInsertIdx = -1;
    let explicitPri = 2;
    let pendingReplay: { readonly target: unknown; readonly replay: () => void } | null = null;
    let adoptIntoWrapper = false;
    /** Set while a suspended hydration unwinds, so the server's HTML survives for the retry. */
    let keepHostNodes = false;
    let hydrationPending = false;
    let hydrationReported = false;
    let suppressHydration = false;
    let recoveryCaught = false;
    let hydrationErrorHandler: ((error: unknown) => void) | undefined;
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
      hostHooks.onCaughtError?.(err, { componentStack });
    }

    function handleClassError(
      cls: MountedClassComponent<THostNode, TTextNode>,
      err: unknown,
      stack = cls.treePath,
    ): boolean {
      const { getDerivedStateFromError: gds } = cls.ctor;
      const didCatch = cls.instance.componentDidCatch;
      if (typeof gds !== "function" && typeof didCatch !== "function") return false;
      if (typeof gds === "function") {
        const d = gds(err);
        if (d !== null) cls.instance.state = Object.assign({}, cls.instance.state, d);
      }
      didCatch?.call(cls.instance, err, { componentStack: stack });
      cls.instance.state = applyStateQueue(cls, cls.instance.state, cls.props);
      cls.force = true;
      emitCaught(err, stack);
      return true;
    }

    /** `source` is whatever was registered with `recordBoundaries`. */
    function bubbleErrorToBoundary(source: object, err: unknown): boolean {
      const stack = (source as { readonly treePath?: string }).treePath;
      for (
        let cur = errorBoundaryOf.get(source);
        cur !== undefined;
        cur = errorBoundaryOf.get(cur)
      ) {
        if (!cur.mounted) continue;
        const componentStack = stack ?? cur.treePath;
        if (cur.kind === K_COMPONENT) {
          cur.errorCaught = true;
          cur.caughtError = err;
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
        refCleanup: RefCleanup | undefined;
        mounted?: boolean;
      },
      nextRef: RefTarget<unknown> | null,
      instance: unknown,
    ): void {
      const prevRef = node.ref;
      const prevCleanup = node.refCleanup;
      node.ref = nextRef;
      node.refCleanup = undefined;
      if (pendingRefs === null) pendingRefs = [];
      if (prevRef !== null && prevRef !== nextRef) {
        if (pendingDetaches === null) pendingDetaches = [];
        pendingDetaches.push(() => detachRef(prevRef, prevCleanup));
      }
      pendingRefs.push(() => {
        if (node.mounted !== false && node.ref === nextRef) {
          node.refCleanup = applyRef(null, undefined, nextRef, instance);
        }
      });
    }

    function reportHydrationMismatch(isText = false): void {
      if (hydrationReported) return;
      hydrationReported = true;
      hydrationErrorHandler?.(
        new Error(
          `Hydration failed because the server rendered ${isText ? "text" : "HTML"} didn't match the client.`,
        ),
      );
    }

    function trimHydrationSiblings(parent: THostNode): void {
      if (hydrationCursors === null) return;
      let leftover: THostNode | TTextNode | null = hydrationCursors.get(parent) ?? null;
      hydrationCursors.delete(parent);
      if (leftover === null) return;
      reportHydrationMismatch();
      while (leftover !== null) {
        const next: THostNode | TTextNode | null = host.nextSibling?.(leftover) ?? null;
        host.removeNode(leftover);
        leftover = next;
      }
    }

    function queueEffect(record: EffectRecord): void {
      recordBoundaries(record);
      pendingEffects[record.timing].push(record);
    }

    function commitEffects(): void {
      const buckets = pendingEffects;
      pendingEffects = createEffectBuckets();
      const strictBatch = strictHydrateEffects;
      strictHydrateEffects = null;
      flushEffectList(buckets.insertion, bubbleErrorToBoundary);
      if (buckets.passive.length > 0) {
        const passiveBatch = buckets.passive;
        scheduler.schedule("default", () => {
          flushEffectList(passiveBatch, bubbleErrorToBoundary);
          if (
            strictBatch !== null &&
            (strictBatch.layout.length > 0 || strictBatch.passive.length > 0)
          ) {
            replayStrictEffects(strictBatch.layout, strictBatch.passive);
          }
        });
      } else if (strictBatch !== null && strictBatch.layout.length > 0) {
        replayStrictEffects(strictBatch.layout, strictBatch.passive);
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
      flushEffectList(buckets.layout, bubbleErrorToBoundary);
    }

    function scheduleDirtyNode(node: DirtyNode, lane: PriorityLane): void {
      if (!node.mounted) return;
      if (node.kind !== K_SUSPENSE) node.dirty = true;
      if (lane === "transition") transitionNodes.add(node);
      else transitionNodes.delete(node);

      if (lane !== "sync" && hostHooks.isContinuousUpdate?.()) {
        continuousDirty.add(node);
        void Promise.resolve().then(() => {
          if (continuousDirty.size === 0) return;
          for (const n of continuousDirty) dirtyComponents.add(n);
          continuousDirty.clear();
          flushDirtyComponents();
        });
        return;
      }

      dirtyComponents.add(node);

      if (lane === "sync") {
        flushDirtyComponents();
        return;
      }

      if (!flushScheduled) {
        flushScheduled = true;
        scheduler.schedule(lane, () => {
          flushScheduled = false;
          flushDirtyComponents();
        });
      }
    }

    const TOO_MANY_RENDERS =
      "Too many re-renders. React limits the number of renders to prevent an infinite loop.";

    function flushDirtyComponents(): void {
      let passes = 0;
      while (dirtyComponents.size > 0) {
        passes += 1;
        if (passes > MAX_RENDER_PASSES) {
          // Dropped first: left queued, the next flush retries them and throws forever.
          for (const node of dirtyComponents) {
            if (node.kind !== K_SUSPENSE) node.dirty = false;
          }
          dirtyComponents.clear();
          throw new EngineInvariantError(TOO_MANY_RENDERS);
        }
        const batch = Array.from(dirtyComponents);
        dirtyComponents.clear();
        if (batch.length > 1) {
          batch.sort((a, b) => Number(transitionNodes.has(a)) - Number(transitionNodes.has(b)));
        }
        for (const node of batch) {
          if (!node.mounted) continue;
          const prevEB = activeErrorBoundary;
          const prevSuspense = activeSuspense;
          const prevTrans = setRenderingTransition(transitionNodes.has(node));
          activeErrorBoundary = errorBoundaryOf.get(node) ?? null;
          activeSuspense = suspenseOf.get(node) ?? null;
          let suspended = false;
          try {
            if (node.kind === K_SUSPENSE) {
              node.child = renderSuspenseChild(node, null);
            } else if (node.kind === K_CLASS) {
              if (!node.dirty) continue;
              updateClass(node, node.props, null);
            } else {
              if (!node.dirty) continue;
              node.dirty = false;
              node.child = renderComponentChild(node, null);
            }
            if (activeSuspense !== null) waitingOn.get(activeSuspense)?.delete(node);
          } catch (err) {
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
          }
        }
        revealSettled();
        commitEffects();
        if (transitionSuspensesCount === 0 && pendingFormResets !== null) {
          const resets = pendingFormResets;
          pendingFormResets = null;
          for (const fn of resets) fn();
        }
      }
    }

    /** A transition keeps what is on screen; any other update shows the nearest fallback. */
    function suspendUpdate(node: DirtyNode, thrown: PromiseLike<unknown>): void {
      const lane = transitionNodes.has(node) ? "transition" : "default";
      if (node.kind !== K_SUSPENSE) node.dirty = true;
      if (lane === "transition" && !transitionSuspenses.has(node)) {
        transitionSuspensesCount += 1;
        transitionSuspenses.set(node, () => {
          transitionSuspensesCount -= 1;
        });
      }
      const wake = (): void => scheduleDirtyNode(node, lane);
      thrown.then(wake, wake);
      const boundary = suspenseOf.get(node);
      if (boundary === undefined || !boundary.mounted) return;
      if (lane === "transition") {
        prewarmSuspenseTree(
          boundary.props.fallback,
          boundary.contextMap,
          `${boundary.treePath}.sf`,
          () => {},
        );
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
      if (node.kind === K_COMPONENT && boundary.child === node) {
        prewarmComponent(
          node.type,
          node.props,
          node.ref,
          node.hooks,
          node.contextMap,
          node.treePath,
          wakeB,
        );
      } else {
        prewarmSuspenseTree(boundary.props.children, boundary.contextMap, boundary.treePath, wakeB);
      }
    }

    function revealSettled(): void {
      for (const [boundary, nodes] of waitingOn) {
        for (const node of nodes) if (!node.mounted) nodes.delete(node);
        if (nodes.size > 0) continue;
        waitingOn.delete(boundary);
        if (!boundary.mounted) continue;
        boundary.suspended = false;
        restoreSuspendedElements(boundary);
      }
    }

    function showFallback(
      node: MountedSuspense<THostNode, TTextNode>,
      at: THostNode | TTextNode | null,
    ): void {
      node.suspended = true;
      if (node.child !== null) {
        if (node.hiddenDisplays === null) node.hiddenDisplays = new Map();
        hideSuspendedElements(node.child, node.hiddenDisplays);
      }
      const prevSuspense = activeSuspense;
      activeSuspense = suspenseOf.get(node) ?? null;
      try {
        node.fallbackNode = patchSingleChild(
          node.parentHost,
          node.fallbackNode,
          holdPlace(node.props.fallback),
          at,
          node.contextMap,
          node.boundary,
          `${node.treePath}.sf`,
        );
      } finally {
        activeSuspense = prevSuspense;
      }
    }

    function invokeFunctionType(
      type: VNodeType,
      props: Readonly<Record<string, unknown>>,
      ref: RefTarget<unknown> | null,
    ): unknown {
      if (isForwardRefType(type)) {
        return type.render(props, ref);
      }
      if (isMemoType(type)) {
        return invokeFunctionType(type.type, props, ref);
      }
      if (isLazyType(type)) {
        return invokeFunctionType(type._init(type._payload) as VNodeType, props, ref);
      }
      if (typeof type === "function") {
        // React 19 passes `ref` inside props when present so function components can accept ref directly.
        const callProps = ref !== null ? Object.assign({}, props, { ref }) : props;
        return (type as ComponentFn)(callProps);
      }
      throw new EngineInvariantError("Not callable.");
    }

    let lastOwnEffects: EffectRecord[] | undefined;

    function renderComponentOutput(comp: MountedComponent<THostNode, TTextNode>): unknown {
      let ownEffects: EffectRecord[] | undefined;
      let rendering = true;
      let renderUpdated = false;
      lastOwnEffects = undefined;
      const activeCtx: ActiveComponentContext = {
        owner: {
          id: comp.id,
          scheduleUpdate(lane: PriorityLane): void {
            if (rendering) {
              renderUpdated = true;
              return;
            }
            scheduleDirtyNode(comp, lane);
          },
        },
        treePath: comp.treePath,
        hooks: comp.hooks,
        hookIndex: 0,
        idCounter: 0,
        isServer: hydrationCursors !== null,
        idPrefix: hostHooks.identifierPrefix,
        readContext<T>(ctx: Context<T>): T {
          comp.readsContext = true;
          if (ctx._id === FORM_STATUS_CONTEXT._id) comp.readsFormStatus = true;
          return readCtx(comp.contextMap, ctx);
        },
        queueEffect(record: EffectRecord): void {
          if (ownEffects === undefined) ownEffects = [record];
          else ownEffects.push(record);
        },
      };
      const invoke = (): unknown => {
        activeCtx.hookIndex = 0;
        activeCtx.idCounter = 0;
        return invokeFunctionType(comp.type, comp.props, comp.ref);
      };
      try {
        const rendered = runWithHookContext(activeCtx, () => {
          for (let passes = 0; ; passes += 1) {
            if (passes >= MAX_RENDER_PASSES) throw new EngineInvariantError(TOO_MANY_RENDERS);
            renderUpdated = false;
            ownEffects = undefined;
            if (strictModeDoubleInvoke) invoke();
            const out = invoke();
            if (!renderUpdated) return out;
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
        return patchSingleChild(
          comp.parentHost,
          comp.child,
          holdPlace(fallbackOutput),
          anchor,
          comp.contextMap,
          comp.boundary,
          `${comp.treePath}.fb`,
        );
      };

      if (comp.errorCaught) {
        return renderFallback(comp.caughtError);
      }
      const prevEB = activeErrorBoundary;
      activeErrorBoundary = comp;
      try {
        return patchSingleChild(
          comp.parentHost,
          comp.child,
          holdPlace(ebProps.children),
          anchor,
          comp.contextMap,
          comp.boundary,
          `${comp.treePath}.eb`,
        );
      } catch (err) {
        if (isThenable(err)) throw err;
        comp.errorCaught = true;
        comp.caughtError = err;
        ebProps.onError?.(err);
        emitCaught(err, comp.treePath);
        return renderFallback(err);
      } finally {
        activeErrorBoundary = prevEB;
      }
    }

    function markSubtreeStale(mounted: MountedNode<THostNode, TTextNode>): void {
      if (mounted.kind === K_COMPONENT) {
        mounted.stale = true;
        if (mounted.child !== null) markSubtreeStale(mounted.child);
      } else if (mounted.kind === K_FRAGMENT || mounted.kind === K_ELEMENT) {
        for (const child of mounted.children) {
          if (child !== undefined) markSubtreeStale(child);
        }
      } else if (
        mounted.kind !== K_TEXT &&
        mounted.kind !== K_COMPILED &&
        mounted.kind !== K_PORTAL &&
        mounted.child !== null
      ) {
        markSubtreeStale(mounted.child);
      }
    }

    function hideSuspendedElements(
      mounted: MountedNode<THostNode, TTextNode>,
      saved: Map<THostNode | TTextNode, unknown>,
    ): void {
      if (mounted.kind === K_ELEMENT) {
        if (!saved.has(mounted.hostNode)) {
          const prevStyle = mounted.props["style"] as Readonly<Record<string, unknown>> | undefined;
          saved.set(mounted.hostNode, prevStyle?.["display"]);
          host.setProp(mounted.hostNode, "style" as SafePropKey, undefined, { display: "none" });
        }
        return;
      }
      if (mounted.kind === K_TEXT) {
        if (!saved.has(mounted.hostNode)) {
          saved.set(mounted.hostNode, mounted);
          host.setText(mounted.hostNode, "");
        }
        return;
      }
      if (mounted.kind === K_SUSPENSE && mounted.hydrateState === 1) {
        const sib = host.siblingAfter;
        const start = mounted.hydrateStart ?? null;
        if (sib !== undefined && start !== null) {
          for (
            let cur: THostNode | TTextNode | null = sib.call(host, start);
            cur !== null && cur !== mounted.hydrateEnd;
            cur = sib.call(host, cur)
          ) {
            if (saved.has(cur)) continue;
            if (host.isTextNode?.(cur)) {
              saved.set(cur, {
                kind: K_TEXT,
                hostNode: cur,
                text: (cur as { readonly nodeValue?: string }).nodeValue ?? "",
              });
              host.setText(cur, "");
            } else if (host.commentData?.(cur) === null) {
              saved.set(cur, undefined);
              host.setProp(cur as THostNode, "style" as SafePropKey, undefined, {
                display: "none",
              });
            }
          }
        }
        return;
      }
      if (mounted.kind === K_FRAGMENT) {
        for (const child of mounted.children) {
          if (child !== undefined) hideSuspendedElements(child, saved);
        }
      } else if (
        mounted.kind !== K_COMPILED &&
        mounted.kind !== K_PORTAL &&
        mounted.child !== null
      ) {
        hideSuspendedElements(mounted.child, saved);
      }
    }

    function restoreSuspendedElements(node: MountedSuspense<THostNode, TTextNode>): void {
      if (node.hiddenDisplays !== null) {
        for (const [hostNode, savedVal] of node.hiddenDisplays) {
          if (
            savedVal !== null &&
            typeof savedVal === "object" &&
            (savedVal as MountedNode<THostNode, TTextNode>).kind === K_TEXT
          ) {
            const textNode = savedVal as MountedText<TTextNode>;
            host.setText(textNode.hostNode, textNode.text);
          } else {
            host.setProp(
              hostNode as THostNode,
              "style" as SafePropKey,
              { display: "none" },
              savedVal !== undefined ? { display: savedVal } : undefined,
            );
          }
        }
        node.hiddenDisplays = null;
      }
      if (node.fallbackNode !== null) {
        unmountNode(node.fallbackNode);
        node.fallbackNode = null;
      }
    }

    function clearBoundarySlice(
      start: THostNode | TTextNode,
      end: THostNode | TTextNode | null,
    ): void {
      const sib = host.siblingAfter;
      if (sib === undefined) return;
      let cur: THostNode | TTextNode | null = sib.call(host, start);
      while (cur !== null && cur !== end) {
        const next: THostNode | TTextNode | null = sib.call(host, cur);
        host.removeNode(cur);
        cur = next;
      }
    }

    function removePendingHydration(node: MountedSuspense<THostNode, TTextNode>): void {
      node.hydrateState = 0;
      node.hydrateStart = null;
      node.hydrateEnd = null;
      if (pendingHydrations === null) return;
      const idx = pendingHydrations.indexOf(node);
      if (idx !== -1) pendingHydrations.splice(idx, 1);
      if (pendingHydrations.length === 0) {
        pendingHydrations = null;
        hostHooks.setPendingHydrationHandler?.(undefined);
      }
    }

    function deleteDehydrated(
      node: MountedSuspense<THostNode, TTextNode>,
      removeSlice = true,
      removeMarkers = false,
    ): void {
      const start = node.hydrateStart ?? null;
      const end = node.hydrateEnd ?? null;
      if (removeSlice && start !== null) {
        clearBoundarySlice(start, end);
        if (removeMarkers) {
          host.removeNode(start);
          if (end !== null) host.removeNode(end);
        }
      }
      removePendingHydration(node);
      if (start !== null) hostHooks.onDeleted?.(start);
    }

    function wakeSuspense(
      node: MountedSuspense<THostNode, TTextNode>,
      promise: PromiseLike<unknown>,
    ): void {
      attachWakeable(node.attachedPromises, promise, () => {
        if (node.mounted) scheduleDirtyNode(node, "default");
      });
    }

    function patchSuspenseBody(
      node: MountedSuspense<THostNode, TTextNode>,
      at: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      const prevSuspense = activeSuspense;
      if (node.props["_a"] !== true) activeSuspense = node;
      try {
        return patchSingleChild(
          node.parentHost,
          node.child,
          holdPlace(node.props.children),
          at,
          node.contextMap,
          node.boundary,
          `${node.treePath}.s`,
        );
      } finally {
        activeSuspense = prevSuspense;
      }
    }

    function findPendingBoundary(target: unknown): MountedSuspense<THostNode, TTextNode> | null {
      const sib = host.siblingAfter;
      if (pendingHydrations === null || sib === undefined || typeof target !== "object" || !target)
        return null;
      for (const b of pendingHydrations) {
        const start = b.hydrateStart ?? null;
        if (!b.mounted || b.hydrateState !== 1 || start === null) continue;
        let cur: THostNode | TTextNode | null = sib.call(host, start);
        while (cur !== null && cur !== b.hydrateEnd) {
          if (cur === target || (cur as { contains?(n: unknown): boolean }).contains?.(target)) {
            return b;
          }
          cur = sib.call(host, cur);
        }
      }
      return null;
    }

    function drainPendingHydrations(): void {
      drainScheduled = false;
      if (pendingHydrations === null) return;
      const tried = new Set<MountedSuspense<THostNode, TTextNode>>();
      while (pendingHydrations !== null) {
        let best: MountedSuspense<THostNode, TTextNode> | null = null;
        let bestPri = -1;
        for (const b of pendingHydrations) {
          if (!b.mounted || b.hydrateState !== 1 || tried.has(b)) continue;
          const p = b.hydratePri ?? 0;
          if (p > bestPri) {
            bestPri = p;
            best = b;
          }
        }
        if (best === null) break;
        tried.add(best);
        hydrateBoundaryNow(best);
      }
    }

    function scheduleDrain(): void {
      if (drainScheduled) return;
      drainScheduled = true;
      scheduler.schedule("default", drainPendingHydrations);
    }

    function hydrateBoundaryNow(node: MountedSuspense<THostNode, TTextNode>): boolean {
      if (!node.mounted || node.hydrateState !== 1) return false;
      const start = node.hydrateStart ?? null;
      const end = node.hydrateEnd ?? null;
      if (start === null || host.nextSibling === undefined) {
        removePendingHydration(node);
        return false;
      }
      if (host.commentData?.(start) === "$!") {
        deleteDehydrated(node);
        node.child = renderSuspenseChild(node, end);
        commitEffects();
        hostHooks.onHydrated?.(start);
        return false;
      }
      const prevCursors = hydrationCursors;
      const prevDefer = deferBoundaries;
      const prevInsert = pendingInsertIdx;
      pendingInsertIdx = pendingHydrations !== null ? pendingHydrations.indexOf(node) : -1;
      deferBoundaries = selectiveMode;
      hydrationCursors = new Map([[node.parentHost, host.nextSibling(start)]]);
      strictHydrateEffects = { layout: [], passive: [] };
      try {
        node.child = patchSuspenseBody(node, end);
        removePendingHydration(node);
        commitEffects();
        hostHooks.onHydrated?.(start);
        if (pendingReplay !== null && findPendingBoundary(pendingReplay.target) === null) {
          const { replay } = pendingReplay;
          pendingReplay = null;
          replay();
        }
        return false;
      } catch (err) {
        strictHydrateEffects = null;
        if (isThenable(err)) {
          attachWakeable(node.attachedPromises, err, scheduleDrain);
          return true;
        }
        hydrationCursors = null;
        deleteDehydrated(node);
        node.hydrateState = 2;
        showFallback(node, end);
        commitEffects();
        return false;
      } finally {
        hydrationCursors = prevCursors;
        deferBoundaries = prevDefer;
        pendingInsertIdx = prevInsert;
      }
    }

    function interceptPendingHydration(target: unknown, replay?: (() => void) | false): boolean {
      let b = findPendingBoundary(target);
      if (b === null) return false;
      if (replay !== undefined) {
        if (replay !== false) {
          b.hydratePri = Math.max(b.hydratePri ?? 0, 1);
          pendingReplay = { target, replay };
          scheduleDrain();
        }
        return true;
      }
      while (b !== null) {
        b.hydratePri = Math.max(b.hydratePri ?? 0, 2);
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
      const open = node.props["_a"] === true ? "&" : "$";
      const before = hydrationCursors.get(node.parentHost) ?? null;
      let cur: THostNode | TTextNode | null = rawFirst.call(host, node.parentHost);
      let start: THostNode | TTextNode | null = null;
      while (cur !== null && cur !== before) {
        if (commentData.call(host, cur)?.startsWith(open)) start = cur;
        cur = sib.call(host, cur);
      }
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
    ): boolean {
      const markers = findBoundaryMarkers(node);
      if (markers === null || hydrationCursors === null) return false;
      const [start, end] = markers;
      hydrationCursors.set(node.parentHost, host.nextSibling?.(end) ?? null);
      node.hydrateState = 1;
      node.hydrateStart = start;
      node.hydrateEnd = end;
      if (pendingHydrations === null) {
        pendingHydrations = [node];
        hostHooks.setPendingHydrationHandler?.(interceptPendingHydration);
      } else if (!pendingHydrations.includes(node)) {
        if (pendingInsertIdx >= 0) pendingHydrations.splice(++pendingInsertIdx, 0, node);
        else pendingHydrations.push(node);
      }
      if (thrown !== undefined) {
        attachWakeable(node.attachedPromises, thrown, scheduleDrain);
      } else {
        scheduleDrain();
      }
      return true;
    }

    function renderSuspenseChild(
      node: MountedSuspense<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      const at = positionAfter(node, anchor);
      const act = node.props["_a"] === true;
      const listCoord = act
        ? undefined
        : (node.contextMap.get(SUSPENSE_LIST_CONTEXT._id) as
            | {
                register(id: number): void;
                setSuspended(id: number, suspended: boolean): void;
                canReveal(id: number): boolean;
              }
            | undefined);
      listCoord?.register(node.id);
      waitingOn.delete(node);
      if (deferBoundaries && deferHydrationBoundary(node)) return node.child;
      if (hydrationCursors !== null && !act) {
        const markers = findBoundaryMarkers(node);
        if (markers !== null && host.commentData?.(markers[0]) === "$!") {
          const [start, end] = markers;
          clearBoundarySlice(start, end);
          hydrationCursors.set(node.parentHost, host.nextSibling?.(end) ?? null);
          const saved = hydrationCursors;
          hydrationCursors = null;
          try {
            return renderSuspenseChild(node, end);
          } finally {
            hydrationCursors = saved;
          }
        }
      }
      if (hydrationCursors === null && node.hydrateState === 1) deleteDehydrated(node);
      try {
        node.suspended = false;
        listCoord?.setSuspended(node.id, false);
        if (listCoord !== undefined && !listCoord.canReveal(node.id)) {
          node.fallbackNode = patchSingleChild(
            node.parentHost,
            node.fallbackNode,
            holdPlace(node.props.fallback),
            at,
            node.contextMap,
            node.boundary,
            `${node.treePath}.sf`,
          );
          return node.child;
        }
        const nextChild = patchSuspenseBody(node, at);
        restoreSuspendedElements(node);
        return nextChild;
      } catch (thrown) {
        if (hydrationCursors !== null) {
          if (isThenable(thrown) && deferHydrationBoundary(node, thrown)) return node.child;
          throw thrown;
        }
        if (act || !isThenable(thrown)) throw thrown;
        const inTrans = isRenderingTransition();
        if (inTrans && node.child !== null) {
          // Keep committed DOM visible during a suspended transition; only evaluate
          // the fallback tree (side-effect-free) so speculative renders still run.
          // Do not attach a Suspense-level wakeable; the transition owner retries.
          prewarmSuspenseTree(
            node.props.fallback,
            node.contextMap,
            `${node.treePath}.sf`,
            () => {},
          );
          throw thrown;
        }
        listCoord?.setSuspended(node.id, true);
        if (node.child !== null) markSubtreeStale(node.child);
        wakeSuspense(node, thrown);
        showFallback(node, at);
        if (!inTrans) {
          prewarmSuspenseTree(node.props.children, node.contextMap, node.treePath, (p) =>
            wakeSuspense(node, p),
          );
        }
        return node.child;
      }
    }

    function prewarmSuspenseTree(
      input: unknown,
      contextMap: ReadonlyMap<symbol, unknown>,
      treePath: string,
      onSuspend: (promise: PromiseLike<unknown>) => void,
    ): void {
      if (Array.isArray(input)) {
        for (let i = 0; i < input.length; i += 1) {
          prewarmSuspenseTree(input[i], contextMap, `${treePath}.${i}`, onSuspend);
        }
        return;
      }
      if (!isVerifiedVNode(input)) return;
      const flags = input.flags ?? resolveFlags(input.type);
      if ((flags & VNodeFlag.Element) !== 0 || (flags & VNodeFlag.Fragment) !== 0) {
        prewarmSuspenseTree(input.props["children"], contextMap, treePath, onSuspend);
        return;
      }
      if ((flags & VNodeFlag.FunctionComponent) === 0) return;
      if (isContextProvider(input.type)) {
        const nextMap = new Map(contextMap).set(input.type._context._id, input.props["value"]);
        prewarmSuspenseTree(input.props["children"], nextMap, `${treePath}.p`, onSuspend);
        return;
      }
      prewarmComponent(input.type, input.props, input.ref, [], contextMap, treePath, onSuspend);
    }

    function prewarmComponent(
      type: VNodeType,
      props: Readonly<Record<string, unknown>>,
      ref: RefTarget<unknown> | null,
      hooks: HookSlot[],
      contextMap: ReadonlyMap<symbol, unknown>,
      treePath: string,
      onSuspend: (promise: PromiseLike<unknown>) => void,
    ): void {
      const noop = (): void => {};
      const ctx: ActiveComponentContext = {
        owner: { id: 0, scheduleUpdate: noop },
        treePath,
        hooks,
        hookIndex: 0,
        idCounter: 0,
        isServer: false,
        idPrefix: hostHooks.identifierPrefix,
        readContext<T>(c: Context<T>): T {
          return readCtx(contextMap, c);
        },
        queueEffect: noop,
      };
      try {
        const out = runWithHookContext(ctx, () => invokeFunctionType(type, props, ref));
        prewarmSuspenseTree(out, contextMap, `${treePath}.0`, onSuspend);
      } catch (err) {
        if (isThenable(err)) onSuspend(err);
      }
    }

    function applyStateQueue(
      node: MountedClassComponent<THostNode, TTextNode>,
      state: Readonly<Record<string, unknown>>,
      props: Readonly<Record<string, unknown>>,
    ): Readonly<Record<string, unknown>> {
      const queue = node.queue;
      if (queue.length === 0) return state;
      node.queue = [];
      return mergeStatePartials(state, queue, props);
    }

    function queueLayout(run: () => void): void {
      queueEffect({
        timing: "layout",
        create: () => {
          run();
          return undefined;
        },
        cleanup: undefined,
        deps: undefined,
        pending: true,
      });
    }

    function queueClassCallbacks(node: MountedClassComponent<THostNode, TTextNode>): void {
      const callbacks = node.callbacks;
      if (callbacks.length === 0) return;
      node.callbacks = [];
      for (const callback of callbacks) queueLayout(() => callback.call(node.instance));
    }

    /** The one update path, for a new element, `setState`, `forceUpdate` and context alike. */
    function updateClass(
      node: MountedClassComponent<THostNode, TTextNode>,
      nextProps: Readonly<Record<string, unknown>>,
      anchor: THostNode | TTextNode | null,
    ): void {
      const inst = node.instance;
      const prevProps = node.props;
      const prevState = inst.state;
      const gdsfp = node.ctor.getDerivedStateFromProps;
      if (typeof gdsfp !== "function" && nextProps !== prevProps) {
        inst.UNSAFE_componentWillReceiveProps?.(nextProps);
      }
      let state = applyStateQueue(node, prevState, nextProps);
      if (typeof gdsfp === "function") {
        const derived = gdsfp(nextProps, state);
        if (derived !== null) state = Object.assign({}, state, derived);
      }
      const context = resolveClassContext(node.ctor, node.contextMap);
      const changed =
        nextProps !== prevProps || state !== prevState || context !== inst.context || node.force;
      const shouldUpdate =
        changed &&
        (node.force ||
          context !== inst.context ||
          (inst.shouldComponentUpdate?.(nextProps, state) ?? true));
      if (shouldUpdate && typeof gdsfp !== "function") {
        inst.UNSAFE_componentWillUpdate?.(nextProps, state);
      }
      node.props = nextProps;
      inst.props = nextProps;
      inst.state = state;
      inst.context = context;
      node.dirty = false;
      if (shouldUpdate) {
        let snapshot: unknown;
        // Stays set if the render throws or suspends, so the retry is not skipped.
        node.force = true;
        node.child = renderClassChild(node, anchor, () => {
          snapshot = inst.getSnapshotBeforeUpdate?.(prevProps, prevState);
        });
        node.force = false;
        if (typeof inst.componentDidUpdate === "function") {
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
      const patch = (out: unknown, suffix: string) =>
        patchSingleChild(
          node.parentHost,
          node.child,
          holdPlace(out),
          at,
          node.contextMap,
          node.boundary,
          `${node.treePath}${suffix}`,
        );
      // Outside the `try`: a boundary catches its descendants' errors, never its own.
      const out = node.instance.render();
      beforeCommit?.();
      const catches =
        typeof node.ctor.getDerivedStateFromError === "function" ||
        typeof node.instance.componentDidCatch === "function";
      if (!catches) return patch(out, ".c");
      const previous = activeErrorBoundary;
      // Descendants register under this boundary, so their later updates find it too.
      activeErrorBoundary = node;
      try {
        return patch(out, ".c");
      } catch (err) {
        if (isThenable(err) || hydrationCursors !== null || !handleClassError(node, err)) throw err;
        activeErrorBoundary = previous;
        return patch(node.instance.render(), ".cfb");
      } finally {
        activeErrorBoundary = previous;
      }
    }

    function renderComponentChild(
      comp: MountedComponent<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      comp.stale = true;
      const child = renderComponentBody(comp, positionAfter(comp, anchor));
      comp.stale = false;
      return child;
    }

    function renderComponentBody(
      comp: MountedComponent<THostNode, TTextNode>,
      anchor: THostNode | TTextNode | null,
    ): MountedNode<THostNode, TTextNode> | null {
      if (isContextProvider(comp.type)) {
        const ctx = comp.type._context;
        const nextMap = provideContext(comp, ctx._id, comp.props["value"]);
        return patchSingleChild(
          comp.parentHost,
          comp.child,
          holdPlace(comp.props["children"]),
          anchor,
          nextMap,
          comp.boundary,
          `${comp.treePath}.p`,
        );
      }

      if (isContextConsumer(comp.type)) {
        const ctx = comp.type._consumerContext;
        const value = readCtx(comp.contextMap, ctx);
        const renderChild = comp.props["children"] as (val: unknown) => unknown;
        const out = typeof renderChild === "function" ? renderChild(value) : null;
        return patchSingleChild(
          comp.parentHost,
          comp.child,
          holdPlace(out),
          anchor,
          comp.contextMap,
          comp.boundary,
          `${comp.treePath}.cn`,
        );
      }

      const rendered = renderComponentOutput(comp);
      const ownEffects = lastOwnEffects;
      lastOwnEffects = undefined;
      const mountedChild =
        isVerifiedVNode(rendered) && rendered.type === ERROR_BOUNDARY_SYMBOL
          ? renderErrorBoundary(comp, rendered.props as ErrorBoundaryProps, anchor)
          : patchSingleChild(
              comp.parentHost,
              comp.child,
              holdPlace(rendered),
              anchor,
              comp.contextMap,
              comp.boundary,
              `${comp.treePath}.0`,
            );
      if (ownEffects !== undefined && !isHidden(comp.contextMap)) {
        const inStrictHydrate =
          strictHydrateEffects !== null && comp.contextMap.get(STRICT_MODE_CONTEXT._id) === true;
        for (let i = 0; i < ownEffects.length; i += 1) {
          const rec = ownEffects[i];
          if (rec !== undefined) {
            queueEffect(rec);
            if (inStrictHydrate) {
              if (rec.timing === "layout") strictHydrateEffects?.layout.push(rec);
              else if (rec.timing === "passive") strictHydrateEffects?.passive.push(rec);
            }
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
      treePath: string,
    ): MountedNode<THostNode, TTextNode> | null {
      const normalized = normalizeChildren(nextRaw);
      if (normalized.length === 0) {
        if (prev !== null) unmountNode(prev);
        return null;
      }
      const isList = prev !== null && prev.kind === K_FRAGMENT && prev.implicit === true;
      const only = normalized.length === 1 ? normalized[0] : undefined;
      if (!isList && only !== undefined && only !== null) {
        return patchNormalizedChild(parentHost, prev, only, anchor, contextMap, boundary, treePath);
      }
      if (prev === null) {
        return {
          kind: K_FRAGMENT,
          key: null,
          implicit: true,
          children: mountChildren(parentHost, normalized, anchor, contextMap, boundary, treePath),
        };
      }
      // Growing from one child to several, or back, reconciles by key: nothing is remounted.
      const children = patchChildrenList(
        parentHost,
        isList ? (prev as MountedFragment<THostNode, TTextNode>).children : [prev],
        normalized,
        anchor,
        contextMap,
        boundary,
        treePath,
      );
      if (!isList) return { kind: K_FRAGMENT, key: null, implicit: true, children };
      (prev as MountedFragment<THostNode, TTextNode>).children = children;
      return prev;
    }

    function mountChildren(
      parentHost: THostNode,
      items: readonly NormalizedChild[],
      anchor: THostNode | TTextNode | null,
      contextMap: ReadonlyMap<symbol, unknown>,
      boundary: EventBoundary | null,
      treePath: string,
      sep = ".",
    ): MountedNode<THostNode, TTextNode>[] {
      const len = items.length;
      const out: MountedNode<THostNode, TTextNode>[] = new Array(len);
      try {
        for (let i = 0; i < len; i += 1) {
          const child = items[i];
          if (child !== undefined && child !== null) {
            out[i] = mountNormalizedChild(
              parentHost,
              child,
              anchor,
              contextMap,
              boundary,
              `${treePath}${sep}${i}`,
            );
          }
        }
      } catch (err) {
        const prevKeep = keepHostNodes;
        keepHostNodes = hydrationCursors !== null && isThenable(err);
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
      if (node.kind === K_TEXT || node.kind === K_ELEMENT) {
        host.insertBefore(parentHost, node.hostNode, anchor as THostNode | null);
      } else if (node.kind === K_COMPILED) {
        const hostEl = node.block.firstHostNode();
        if (hostEl !== null) {
          host.insertBefore(parentHost, hostEl, anchor as THostNode | null);
        }
      } else if (node.kind === K_FRAGMENT) {
        for (const child of node.children) {
          if (child !== undefined) insertMountedBefore(parentHost, child, anchor);
        }
      } else if (node.kind !== K_PORTAL) {
        if (node.child !== null) insertMountedBefore(parentHost, node.child, anchor);
        if (node.kind === K_SUSPENSE && node.fallbackNode !== null) {
          insertMountedBefore(parentHost, node.fallbackNode, anchor);
        }
      }
    }

    function mountNormalizedChild(
      parentHost: THostNode,
      item: string | VNode,
      anchor: THostNode | TTextNode | null,
      contextMap: ReadonlyMap<symbol, unknown>,
      boundary: EventBoundary | null,
      treePath: string,
    ): MountedNode<THostNode, TTextNode> {
      if (typeof item === "string") {
        if (hydrationCursors !== null && host.isTextNode !== undefined) {
          const cur = hydrationCursors.get(parentHost) ?? null;
          // The server writes nothing for "": it neither adopts a node nor mismatches.
          if (item !== "" && cur !== null && host.isTextNode(cur)) {
            hydrationCursors.set(parentHost, host.nextSibling?.(cur) ?? null);
            if (!suppressHydration) {
              if ((cur as { readonly nodeValue?: string }).nodeValue !== item) {
                reportHydrationMismatch(true);
              }
              host.setText(cur, item);
            }
            return { kind: K_TEXT, key: null, text: item, hostNode: cur };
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
          return { kind: K_TEXT, key: null, text: item, hostNode: textNode };
        }
        const textNode = host.createText(item);
        host.insertBefore(parentHost, textNode, anchor as THostNode | null);
        return { kind: K_TEXT, key: null, text: item, hostNode: textNode };
      }

      const vnode = item;
      const flags = vnode.flags ?? resolveFlags(vnode.type);

      if ((flags & VNodeFlag.CompiledBlock) !== 0) {
        const compiledVNode = vnode as CompiledBlockVNode<THostNode>;
        const block = compiledVNode.factory(compiledVNode.slots);
        block.mount(parentHost, anchor as THostNode | null);
        return {
          kind: K_COMPILED,
          key: vnode.key,
          factory: compiledVNode.factory,
          block,
        };
      }

      if ((flags & VNodeFlag.Element) !== 0) {
        const tag = vnode.type as string;
        const prevNs = currentNamespace;
        const elementNs = resolveElementNs(tag, prevNs);
        const childNs = resolveChildNs(tag, elementNs);

        let el: THostNode;
        let adopted = false;
        let wrapperMode: 1 | 2 | undefined;
        if (hydrationCursors !== null && host.isMatchingElement !== undefined) {
          const cur = hydrationCursors.get(parentHost) ?? null;
          wrapperMode = getHydrationWrapperMode(vnode.props);
          if (wrapperMode === 1) {
            el = host.createElement(tag, elementNs);
            hydrationCursors.set(el, cur);
          } else if (wrapperMode === 2) {
            el = host.createElement(tag, elementNs);
          } else if (cur !== null && host.isMatchingElement(cur, tag)) {
            el = cur;
            adopted = true;
            hydrationCursors.set(parentHost, host.nextSibling?.(cur) ?? null);
            hydrationCursors.set(el, host.firstChild?.(el) ?? null);
          } else if (
            elementNs === undefined &&
            (isHeadHoistTag(tag) ||
              (tag === "div" &&
                vnode.props["hidden"] === true &&
                cur !== null &&
                host.isMatchingElement(cur, "html")))
          ) {
            el = host.createElement(tag, elementNs);
          } else {
            reportHydrationMismatch();
            const savedCursors = hydrationCursors;
            let insertBefore = cur ?? anchor;
            if (cur !== null && host.isTextNode?.(cur)) {
              const next = host.nextSibling?.(cur) ?? null;
              savedCursors.set(parentHost, next);
              host.removeNode(cur);
              insertBefore = next ?? anchor;
            }
            hydrationCursors = null;
            try {
              return mountNormalizedChild(
                parentHost,
                item,
                insertBefore,
                contextMap,
                boundary,
                treePath,
              );
            } finally {
              hydrationCursors = savedCursors;
            }
          }
        } else {
          el = host.createElement(tag, elementNs);
        }

        const [appliedProps, childContextMap, formChannel] = bindFormAction(
          tag,
          vnode.props,
          contextMap,
          actionErrorHandler(),
          queueFormReset,
        );

        if (boundary !== null) hostHooks.attachEventBoundary?.(el, boundary);
        applyElementProps(el, EMPTY_RECORD, appliedProps, tag, adopted);

        const rawChildren = vnode.props["children"];
        let mountedChildren: MountedNode<THostNode, TTextNode>[];
        // Scripting is on, so the client never builds <noscript> content (its images would load).
        if (tag === "noscript") {
          mountedChildren = [];
        } else {
          const savedHydration = wrapperMode === 2 ? hydrationCursors : undefined;
          if (savedHydration !== undefined) hydrationCursors = null;
          const prevAdopt = adoptIntoWrapper;
          const prevSuppress = suppressHydration;
          if (wrapperMode === 1) adoptIntoWrapper = true;
          else if (wrapperMode === 2) adoptIntoWrapper = false;
          if (adopted && vnode.props["suppressHydrationWarning"] === true) {
            suppressHydration = true;
          }
          currentNamespace = childNs;
          try {
            if (
              rawChildren === null ||
              rawChildren === undefined ||
              typeof rawChildren === "boolean"
            ) {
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
            } else if (!adopted && wrapperMode !== 1 && isTextVal(rawChildren)) {
              const text = String(rawChildren);
              const textNode = host.createText(text);
              host.insertBefore(el, textNode, null);
              mountedChildren = [{ kind: K_TEXT, key: null, text, hostNode: textNode }];
            } else if (isVerifiedVNode(rawChildren) && rawChildren.type !== REACT_FRAGMENT_SYMBOL) {
              mountedChildren = [
                mountNormalizedChild(
                  el,
                  rawChildren,
                  null,
                  childContextMap,
                  boundary,
                  `${treePath}.0`,
                ),
              ];
            } else {
              mountedChildren = mountChildren(
                el,
                normalizeChildren(rawChildren),
                null,
                childContextMap,
                boundary,
                treePath,
              );
            }
          } finally {
            currentNamespace = prevNs;
            adoptIntoWrapper = prevAdopt;
            suppressHydration = prevSuppress;
            if (savedHydration !== undefined) hydrationCursors = savedHydration;
          }
        }
        if (wrapperMode === 1 && hydrationCursors !== null) {
          hydrationCursors.set(parentHost, hydrationCursors.get(el) ?? null);
          hydrationCursors.delete(el);
        }
        if (tag === "select") {
          const selVal = appliedProps["value"] ?? appliedProps["defaultValue"];
          if (selVal !== undefined) {
            host.setProp(el, "value" as SafePropKey, undefined, selVal);
          }
        }
        let hoisted = false;
        if (adopted) {
          const textIsValue =
            tag === "textarea" && (rawChildren === null || rawChildren === undefined);
          if (
            vnode.props["dangerouslySetInnerHTML"] === undefined &&
            tag !== "noscript" &&
            !textIsValue
          ) {
            trimHydrationSiblings(el);
          } else {
            hydrationCursors?.delete(el);
          }
          if (adoptIntoWrapper) {
            host.insertBefore(parentHost, el, anchor as THostNode | null);
          }
        } else if (
          elementNs === undefined &&
          isHeadHoistTag(tag) &&
          hostHooks.mountHeadNode?.(tag, el, appliedProps)
        ) {
          hoisted = true;
        } else {
          host.insertBefore(parentHost, el, anchor as THostNode | null);
        }
        const mounted: MountedElement<THostNode, TTextNode> = {
          kind: K_ELEMENT,
          key: vnode.key,
          tag,
          props: appliedProps,
          ref: null,
          refCleanup: undefined,
          hostNode: el,
          children: mountedChildren,
        };
        if (vnode.ref !== null) scheduleRef(mounted, vnode.ref, el);
        if (formChannel !== undefined) mounted.formChannel = formChannel;
        if (hoisted) mounted.hoisted = true;
        return mounted;
      }

      if ((flags & VNodeFlag.Portal) !== 0) {
        const portalVNode = vnode as PortalVNode;
        const targetContainer = portalVNode.container as THostNode;
        const portalBoundary: EventBoundary = hostHooks.createPortalBoundary?.(
          targetContainer,
          parentHost,
          boundary,
        ) ?? {
          parentBoundary: boundary,
          dispatchSynthetic(): void {},
        };
        return {
          kind: K_PORTAL,
          key: vnode.key,
          container: targetContainer,
          boundary: portalBoundary,
          children: mountChildren(
            targetContainer,
            normalizeChildren(portalVNode.props["children"]),
            null,
            contextMap,
            portalBoundary,
            treePath,
            ".P",
          ),
        };
      }

      if ((flags & VNodeFlag.Suspense) !== 0) {
        const suspenseNode: MountedSuspense<THostNode, TTextNode> = {
          kind: K_SUSPENSE,
          id: nextComponentId++,
          treePath,
          key: vnode.key,
          props: vnode.props as SuspenseProps,
          contextMap,
          boundary,
          parentHost,
          child: null,
          fallbackNode: null,
          hiddenDisplays: null,
          suspended: false,
          mounted: true,
          attachedPromises: new WeakSet(),
        };
        recordBoundaries(suspenseNode);
        suspenseNode.child = renderSuspenseChild(suspenseNode, anchor);
        return suspenseNode;
      }

      if ((flags & VNodeFlag.Fragment) !== 0) {
        return {
          kind: K_FRAGMENT,
          key: vnode.key,
          children: mountChildren(
            parentHost,
            fragmentChildren(vnode.props["children"]),
            anchor,
            contextMap,
            boundary,
            treePath,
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
          kind: K_CLASS,
          id: nextComponentId++,
          treePath,
          key: vnode.key,
          ctor: Ctor,
          instance,
          props: resolvedProps,
          elementProps: vnode.props,
          queue: [],
          callbacks: [],
          force: false,
          ref: null,
          refCleanup: undefined,
          contextMap,
          boundary,
          parentHost,
          child: null,
          dirty: false,
          mounted: true,
        };
        instance._updater = {
          enqueueSetState(_inst, partial, callback): void {
            if (!classNode.mounted) return;
            classNode.queue.push(partial);
            if (callback !== undefined) classNode.callbacks.push(callback);
            scheduleDirtyNode(classNode, isInTransition() ? "transition" : "default");
          },
          enqueueForceUpdate(_inst, callback): void {
            if (!classNode.mounted) return;
            classNode.force = true;
            if (callback !== undefined) classNode.callbacks.push(callback);
            scheduleDirtyNode(classNode, isInTransition() ? "transition" : "default");
          },
        };
        const gdsfpMount = Ctor.getDerivedStateFromProps;
        if (typeof gdsfpMount === "function") {
          const derived = gdsfpMount(resolvedProps, instance.state);
          if (derived !== null) instance.state = Object.assign({}, instance.state, derived);
        } else {
          instance.UNSAFE_componentWillMount?.();
          instance.state = applyStateQueue(classNode, instance.state, resolvedProps);
          classNode.dirty = false;
          dirtyComponents.delete(classNode);
        }
        recordBoundaries(classNode);
        classNode.child = renderClassChild(classNode, anchor);
        classNode.force = false;
        if (vnode.ref !== null) scheduleRef(classNode, vnode.ref, instance);
        if (typeof instance.componentDidMount === "function") {
          queueEffect({
            timing: "layout",
            create: () => {
              instance.componentDidMount?.();
              return undefined;
            },
            cleanup: undefined,
            deps: [],
            pending: true,
          });
        }
        return classNode;
      }

      if ((flags & VNodeFlag.FunctionComponent) !== 0) {
        const comp: MountedComponent<THostNode, TTextNode> = {
          kind: K_COMPONENT,
          id: nextComponentId++,
          treePath,
          key: vnode.key,
          type: vnode.type,
          props: vnode.props,
          ref: vnode.ref,
          hooks: [],
          contextMap,
          boundary,
          parentHost,
          child: null,
          dirty: false,
          mounted: true,
          errorCaught: false,
          caughtError: undefined,
        };
        recordBoundaries(comp);
        comp.child = renderComponentChild(comp, anchor);
        return comp;
      }

      const got = vnode.type === null ? "null" : typeof vnode.type;
      throw new EngineInvariantError(`Element type is invalid: got ${got}.`);
    }

    function canReuseNode(prev: MountedNode<THostNode, TTextNode>, next: NormalizedChild): boolean {
      if (next === null) return false;
      if (typeof next === "string") {
        return prev.key === null && prev.kind === K_TEXT;
      }
      if (prev.key !== next.key) return false;
      const vnode = next;
      const flags = vnode.flags ?? resolveFlags(vnode.type);
      if ((flags & VNodeFlag.CompiledBlock) !== 0) {
        return (
          prev.kind === K_COMPILED &&
          prev.factory === (vnode as CompiledBlockVNode<THostNode>).factory
        );
      }
      if ((flags & VNodeFlag.Element) !== 0) {
        return prev.kind === K_ELEMENT && prev.tag === vnode.type;
      }
      if ((flags & VNodeFlag.FunctionComponent) !== 0) {
        return prev.kind === K_COMPONENT && prev.type === vnode.type;
      }
      if ((flags & VNodeFlag.ClassComponent) !== 0) {
        return prev.kind === K_CLASS && prev.ctor === vnode.type;
      }
      if ((flags & VNodeFlag.Suspense) !== 0) {
        return prev.kind === K_SUSPENSE;
      }
      if ((flags & VNodeFlag.Fragment) !== 0) {
        return prev.kind === K_FRAGMENT;
      }
      if ((flags & VNodeFlag.Portal) !== 0) {
        return prev.kind === K_PORTAL && prev.container === (vnode as PortalVNode).container;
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
      treePath: string,
    ): MountedNode<THostNode, TTextNode> {
      if (prev === null || !canReuseNode(prev, next)) {
        if (prev !== null) unmountNode(prev);
        return mountNormalizedChild(parentHost, next, anchor, contextMap, boundary, treePath);
      }

      if (prev.kind === K_TEXT && typeof next === "string") {
        if (prev.text !== next) {
          prev.text = next;
          host.setText(prev.hostNode, next);
        }
        return prev;
      }

      if (typeof next !== "string") {
        const vnode = next;
        if (prev.kind === K_COMPILED) {
          const compiledVNode = vnode as CompiledBlockVNode<THostNode>;
          prev.block.patch(compiledVNode.slots);
          return prev;
        }

        if (prev.kind === K_ELEMENT) {
          const [nextPropsToApply, childContextMap, formChannel] = bindFormAction(
            prev.tag,
            vnode.props,
            contextMap,
            actionErrorHandler(),
            queueFormReset,
            prev.formChannel,
          );
          if (formChannel !== undefined) prev.formChannel = formChannel;
          const isSelect = prev.tag === "select";
          const prevMultiple = isSelect && Boolean(prev.props["multiple"]);
          applyElementProps(prev.hostNode, prev.props, nextPropsToApply, prev.tag);
          prev.props = nextPropsToApply;
          const rawChildren = prev.tag === "noscript" ? null : vnode.props["children"];
          const prevNs = currentNamespace;
          currentNamespace = resolveChildNs(prev.tag, resolveElementNs(prev.tag, prevNs));
          try {
            const prevOnly = prev.children.length === 1 ? prev.children[0] : undefined;
            if (
              isTextVal(rawChildren) &&
              prevOnly !== undefined &&
              prevOnly.kind === K_TEXT &&
              prevOnly.key === null
            ) {
              const text = String(rawChildren);
              if (prevOnly.text !== text) {
                prevOnly.text = text;
                host.setText(prevOnly.hostNode, text);
              }
            } else if (
              isVerifiedVNode(rawChildren) &&
              rawChildren.type !== REACT_FRAGMENT_SYMBOL &&
              prevOnly !== undefined
            ) {
              prev.children[0] = patchNormalizedChild(
                prev.hostNode,
                prevOnly,
                rawChildren,
                null,
                childContextMap,
                boundary,
                `${treePath}.0`,
              );
            } else {
              prev.children = patchChildrenList(
                prev.hostNode,
                prev.children,
                normalizeChildren(rawChildren),
                null,
                childContextMap,
                boundary,
                treePath,
                true,
              );
            }
          } finally {
            currentNamespace = prevNs;
          }
          if (isSelect) {
            const selVal =
              nextPropsToApply["value"] !== undefined
                ? nextPropsToApply["value"]
                : prevMultiple !== Boolean(nextPropsToApply["multiple"])
                  ? nextPropsToApply["defaultValue"]
                  : undefined;
            if (selVal !== undefined) {
              host.setProp(prev.hostNode, "value" as SafePropKey, undefined, selVal);
            }
          }
          if (prev.ref !== vnode.ref) scheduleRef(prev, vnode.ref, prev.hostNode);
          return prev;
        }

        if (prev.kind === K_FRAGMENT) {
          const at = positionAfter(prev, anchor);
          prev.children = patchChildrenList(
            parentHost,
            prev.children,
            fragmentChildren(vnode.props["children"]),
            at,
            contextMap,
            boundary,
            treePath,
          );
          return prev;
        }

        if (prev.kind === K_PORTAL) {
          const nextChildren = normalizeChildren(vnode.props["children"]);
          prev.children = patchChildrenList(
            prev.container,
            prev.children,
            nextChildren,
            null,
            contextMap,
            prev.boundary,
            treePath,
          );
          return prev;
        }

        if (prev.kind === K_SUSPENSE) {
          prev.props = vnode.props as SuspenseProps;
          prev.contextMap = contextMap;
          prev.boundary = boundary;
          prev.parentHost = parentHost;
          prev.child = renderSuspenseChild(prev, anchor);
          return prev;
        }

        if (prev.kind === K_CLASS) {
          const reused =
            prev.elementProps === vnode.props && prev.contextMap === contextMap && !prev.dirty;
          prev.contextMap = contextMap;
          prev.boundary = boundary;
          prev.parentHost = parentHost;
          if (prev.ref !== vnode.ref) scheduleRef(prev, vnode.ref, prev.instance);
          if (!reused) {
            const nextProps = resolveDefaultProps(prev.ctor, vnode.props);
            prev.elementProps = vnode.props;
            updateClass(prev, nextProps, anchor);
          }
          return prev;
        }

        if (prev.kind === K_COMPONENT) {
          const prevMap = prev.contextMap;
          if (
            prev.ref === vnode.ref &&
            !prev.stale &&
            ((prev.props === vnode.props && !prev.dirty) ||
              (isMemoType(prev.type) && prev.type.compare(prev.props, vnode.props)) ||
              (isRenderingTransition() &&
                prev.readsFormStatus === true &&
                prevMap === contextMap &&
                !prev.dirty &&
                shallowEqualRecords(prev.props, vnode.props)))
          ) {
            // Context can still reach consumers below a skipped component.
            if (prevMap !== contextMap) propagateContext(prev, contextMap, anchor);
            return prev;
          }
          prev.props = vnode.props;
          prev.ref = vnode.ref;
          prev.contextMap = contextMap;
          prev.boundary = boundary;
          prev.parentHost = parentHost;
          prev.dirty = false;
          syncActivityEffects(prev, prevMap, contextMap, queueEffect);
          prev.child = renderComponentChild(prev, anchor);
          return prev;
        }
      }

      unmountNode(prev);
      return mountNormalizedChild(parentHost, next, anchor, contextMap, boundary, treePath);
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
      treePath: string,
      allowBulkClear = false,
    ): MountedNode<THostNode, TTextNode>[] {
      const prevLen = prevChildren.length;
      const nextLen = nextChildren.length;
      if (nextLen === 0) {
        if (prevLen === 0) return prevChildren;
        const clearFn = allowBulkClear && endAnchor === null ? host.clearChildren : undefined;
        for (let k = 0; k < prevLen; k += 1) {
          const oldNode = prevChildren[k];
          if (oldNode !== undefined) unmountNode(oldNode, clearFn === undefined);
        }
        clearFn?.(parentHost);
        return [];
      }

      const nextMounted: MountedNode<THostNode, TTextNode>[] = new Array(nextLen);
      let start = 0;
      let prevEnd = prevLen - 1;
      let nextEnd = nextLen - 1;

      // 1. Common prefix scan (zero Map allocations, zero DOM moves)
      while (start <= prevEnd && start <= nextEnd) {
        const oldNode = prevChildren[start];
        const nextItem = nextChildren[start];
        if (isNil(oldNode) || isNil(nextItem) || !canReuseNode(oldNode, nextItem)) {
          break;
        }
        nextMounted[start] = patchNormalizedChild(
          parentHost,
          oldNode,
          nextItem,
          endAnchor,
          contextMap,
          boundary,
          `${treePath}.${start}`,
        );
        start += 1;
      }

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
          `${treePath}.${nextEnd}`,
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
            `${treePath}.${k}`,
          );
        }
        return nextMounted;
      }

      // 4. Pure removal in the middle
      if (start > nextEnd) {
        for (let k = start; k <= prevEnd; k += 1) {
          const oldNode = prevChildren[k];
          if (oldNode !== undefined) unmountNode(oldNode);
        }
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
            `${treePath}.${k}`,
          );
        } else {
          if (matchedOld !== null) unmountNode(matchedOld);
          nextMounted[k] = mountNormalizedChild(
            parentHost,
            nextItem,
            suffixAnchor,
            contextMap,
            boundary,
            `${treePath}.${k}`,
          );
        }
      }

      for (const leftoverIdx of keyedOld.values()) {
        const leftover = prevChildren[leftoverIdx];
        if (leftover !== undefined) unmountNode(leftover);
      }
      for (let i = unkeyedCursor; i < unkeyedOld.length; i += 1) {
        const leftoverIdx = unkeyedOld[i];
        if (leftoverIdx !== undefined && leftoverIdx >= 0) {
          const leftover = prevChildren[leftoverIdx];
          if (leftover !== undefined) unmountNode(leftover);
        }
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

    function propagateContext(
      node: MountedNode<THostNode, TTextNode>,
      contextMap: ReadonlyMap<symbol, unknown>,
      anchor: THostNode | TTextNode | null,
    ): void {
      if (node.kind === K_TEXT || node.kind === K_COMPILED) return;
      if (node.kind === K_ELEMENT || node.kind === K_FRAGMENT || node.kind === K_PORTAL) {
        const list = node.children;
        for (let i = 0; i < list.length; i += 1) {
          const child = list[i];
          if (child !== undefined) propagateContext(child, contextMap, anchor);
        }
        return;
      }
      if (node.kind === K_SUSPENSE) {
        node.contextMap = contextMap;
        if (node.child !== null) propagateContext(node.child, contextMap, anchor);
        return;
      }
      if (node.kind === K_CLASS) {
        node.contextMap = contextMap;
        const nextCtx = resolveClassContext(node.ctor, contextMap);
        if (node.ctor.contextType !== undefined && node.instance.context !== nextCtx) {
          updateClass(node, node.props, anchor);
        } else if (node.child !== null) {
          propagateContext(node.child, contextMap, anchor);
        }
        return;
      }
      const prevMap = node.contextMap;
      node.contextMap = contextMap;
      if (isContextProvider(node.type)) {
        const nextMap = provideContext(node, node.type._context._id, node.props["value"]);
        if (node.child !== null) propagateContext(node.child, nextMap, anchor);
        return;
      }
      syncActivityEffects(node, prevMap, contextMap, queueEffect);
      if (isContextConsumer(node.type) || node.readsContext) {
        node.dirty = false;
        node.child = renderComponentChild(node, anchor);
        return;
      }
      if (node.child !== null) propagateContext(node.child, contextMap, anchor);
    }

    function unmountNode(node: MountedNode<THostNode, TTextNode>, removeHost = true): void {
      const remove = removeHost && !keepHostNodes;
      if (node.kind === K_TEXT) {
        if (remove) host.removeNode(node.hostNode);
      } else if (node.kind === K_COMPILED) {
        if (remove) node.block.unmount();
      } else if (node.kind === K_ELEMENT || node.kind === K_FRAGMENT || node.kind === K_PORTAL) {
        if (node.kind === K_PORTAL) node.boundary.release?.();
        if (node.kind === K_ELEMENT && (node.ref !== null || node.refCleanup !== undefined)) {
          detachRef(node.ref, node.refCleanup);
        }
        const rmChild =
          node.kind === K_PORTAL ? true : node.kind === K_ELEMENT ? false : removeHost;
        // Portal content was never server rendered, so it is always taken down.
        const prevKeep = keepHostNodes;
        if (node.kind === K_PORTAL) keepHostNodes = false;
        for (let i = 0; i < node.children.length; i += 1) {
          const child = node.children[i];
          if (child !== undefined) unmountNode(child, rmChild);
        }
        keepHostNodes = prevKeep;
        if (node.kind === K_ELEMENT && (remove || node.hoisted)) host.removeNode(node.hostNode);
      } else {
        node.mounted = false;
        dirtyComponents.delete(node);
        continuousDirty.delete(node);
        if (node.kind === K_CLASS) {
          node.instance.componentWillUnmount?.();
          node.instance._updater = null;
          detachRef(node.ref, node.refCleanup);
        }
        if (node.kind === K_COMPONENT) cleanupHooks(node.hooks);
        if (node.kind === K_SUSPENSE) {
          if (node.hydrateState === 1) deleteDehydrated(node, remove, true);
          if (node.fallbackNode !== null) {
            unmountNode(node.fallbackNode, removeHost);
            node.fallbackNode = null;
            node.hiddenDisplays = null;
          }
        }
        if (node.child !== null) {
          unmountNode(node.child, removeHost);
          node.child = null;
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
      if (hostHooks.onUncaughtError !== undefined) {
        hostHooks.onUncaughtError(err, { componentStack: "0" });
        return;
      }
      throw err;
    }

    function resetPendingCommit(): void {
      pendingEffects = createEffectBuckets();
      strictHydrateEffects = null;
      pendingRefs = null;
      pendingDetaches = null;
    }

    return {
      render(element: unknown): void {
        const renderPass = (next: unknown, fromTransition: boolean): void => {
          // An update before hydration finished replaces the server HTML, as in React.
          let earlyHandler: ((error: unknown) => void) | undefined;
          if (hydrationPending) {
            hydrationPending = false;
            earlyHandler = pendingErrorHandler;
            pendingErrorHandler = undefined;
            host.clearChildren?.(container);
          }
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
        const run = (hasCause: boolean, cause?: unknown): boolean => {
          hydrationPending = false;
          pendingErrorHandler = undefined;
          hydrationReported = false;
          suppressHydration = false;
          recoveryCaught = false;
          selectiveMode = !hasCause && deferTarget !== undefined;
          deferBoundaries = selectiveMode;
          hydrationCursors = hasCause ? null : new Map([[container, first(container)]]);
          hydrationErrorHandler = onRecoverableError;
          strictHydrateEffects = hasCause ? null : { layout: [], passive: [] };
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
            } else {
              trimHydrationSiblings(container);
            }
          } catch (err) {
            resetPendingCommit();
            if (isThenable(err)) {
              hydrationPending = true;
              pendingErrorHandler = onRecoverableError;
              reportUncaughtError(err, () => {
                if (hydrationPending) run(hasCause, cause);
              });
              return true;
            }
            if (!hasCause) {
              if (rootNode !== null) {
                unmountNode(rootNode);
                rootNode = null;
              }
              return run(true, err);
            }
            reportUncaughtError(err);
            return false;
          } finally {
            deferBoundaries = false;
            hydrationCursors = null;
            hydrationErrorHandler = undefined;
          }
          commitEffects();
          if (hasCause && !recoveryCaught) {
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

      scheduleHydration(target: unknown, replay?: () => void): void {
        if (replay !== undefined) {
          interceptPendingHydration(target, replay);
          return;
        }
        const b = findPendingBoundary(target);
        if (b !== null) {
          b.hydratePri = ++explicitPri;
          scheduleDrain();
        }
      },

      unmount(): void {
        if (hydrationPending) {
          hydrationPending = false;
          host.clearChildren?.(container);
        }
        if (rootNode !== null) {
          unmountNode(rootNode);
          rootNode = null;
        }
        dirtyComponents.clear();
        continuousDirty.clear();
        selectiveMode = false;
        pendingReplay = null;
        if (pendingHydrations !== null) {
          pendingHydrations = null;
          hostHooks.setPendingHydrationHandler?.(undefined);
        }
        resetPendingCommit();
      },

      flushSync(): void {
        try {
          scheduler.flushSync();
          flushDirtyComponents();
          scheduler.flushSync();
        } catch (err) {
          reportUncaughtError(err);
        }
      },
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
  return v === null || v === undefined;
}

function isTextVal(v: unknown): v is string | number | bigint {
  return typeof v === "string" || typeof v === "number" || typeof v === "bigint";
}

const isHidden = (map: ReadonlyMap<symbol, unknown>): boolean =>
  map.get(ACTIVITY_HIDDEN_CONTEXT._id) === true;

function syncActivityEffects(
  comp: { readonly hooks: HookSlot[] },
  prevMap: ReadonlyMap<symbol, unknown>,
  nextMap: ReadonlyMap<symbol, unknown>,
  queue: (record: EffectRecord) => void,
): void {
  if (prevMap === nextMap) return;
  const was = isHidden(prevMap);
  const now = isHidden(nextMap);
  if (was === now) return;
  if (now) cleanupHooks(comp.hooks);
  else resumeHooks(comp.hooks, queue);
}

function isHeadHoistTag(tag: string): boolean {
  return tag === "title" || tag === "meta" || tag === "link";
}

function isReservedProp(k: string): boolean {
  return k === "children" || k === "key" || k === "ref";
}

function resolveElementNs(tag: string, prevNs: string | undefined): string | undefined {
  return tag === "svg" ? SVG_NAMESPACE : tag === "math" ? MATHML_NAMESPACE : prevNs;
}

function resolveChildNs(tag: string, elNs: string | undefined): string | undefined {
  return elNs === SVG_NAMESPACE && tag === "foreignObject" ? undefined : elNs;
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
    channel.publish(IDLE_FORM_STATUS);
    if (!handle(error)) throw error;
  };
  return (formData: FormData): unknown => {
    const reset = (): void => {
      channel.publish(IDLE_FORM_STATUS);
    };
    try {
      // Invoke the action synchronously inside a transition scope so sync form actions
      // stay transitions, and publish pending status when the action is async or
      // schedules a transition update that may suspend.
      const { result, updated } = runTransition(() => origAction(formData));
      if (isThenable(result)) {
        channel.publish({ pending: true, data: formData, method, action: origAction });
        return result.then((val) => {
          onTransitionIdle(reset);
          return val;
        }, fail);
      }
      if (updated) {
        channel.publish({ pending: true, data: formData, method, action: origAction });
        onTransitionIdle(reset, true);
        return result;
      }
      reset();
      return result;
    } catch (err) {
      fail(err);
      return undefined;
    }
  };
}

function coerceFormAction(action: unknown): FormStatus["action"] {
  if (
    typeof action === "symbol" ||
    typeof action === "boolean" ||
    action === null ||
    action === undefined
  ) {
    return null;
  }
  return action as FormStatus["action"];
}

const formChannelMaps = new WeakMap<
  FormStatusChannel,
  { readonly base: ReadonlyMap<symbol, unknown>; readonly map: ReadonlyMap<symbol, unknown> }
>();

function getFormContextMap(
  channel: FormStatusChannel,
  base: ReadonlyMap<symbol, unknown>,
): ReadonlyMap<symbol, unknown> {
  const cached = formChannelMaps.get(channel);
  if (cached !== undefined && cached.base === base) return cached.map;
  const map = new Map(base).set(FORM_STATUS_CONTEXT._id, channel);
  formChannelMaps.set(channel, { base, map });
  return map;
}

function bindFormAction(
  tag: string,
  props: Readonly<Record<string, unknown>>,
  contextMap: ReadonlyMap<symbol, unknown>,
  handle: (error: unknown) => boolean,
  onTransitionIdle: (fn: () => void, forceDefer?: boolean) => void,
  existing?: FormStatusChannel,
): readonly [
  Readonly<Record<string, unknown>>,
  ReadonlyMap<symbol, unknown>,
  FormStatusChannel | undefined,
] {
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
      patched = Object.assign({}, props, {
        action: wrapActionFn(
          props["action"] as (formData: FormData) => unknown,
          method,
          channel,
          handle,
          onTransitionIdle,
        ),
      });
    }
    const origOnSubmit = props["onSubmit"];
    if (typeof origOnSubmit === "function") {
      const target = patched ?? Object.assign({}, props);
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
      handle,
      onTransitionIdle,
    );
    return [Object.assign({}, props, { formAction: wrapped }), contextMap, channel];
  }
  return [props, contextMap, undefined];
}

function readCtx<T>(
  map: ReadonlyMap<symbol, unknown>,
  ctx: { readonly _id: symbol; readonly _defaultValue: T },
): T {
  return map.has(ctx._id) ? (map.get(ctx._id) as T) : ctx._defaultValue;
}

function resolveClassContext(
  ctor: ClassComponentCtor,
  contextMap: ReadonlyMap<symbol, unknown>,
): unknown {
  const ctxType = ctor.contextType;
  if (ctxType === undefined) return undefined;
  return readCtx(contextMap, ctxType);
}
