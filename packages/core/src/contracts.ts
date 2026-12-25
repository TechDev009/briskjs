import type { SafePropKey, SafeUrl, SecuritySink, TrustedHtml } from "@briskjs/security";

export type PriorityLane = "sync" | "default" | "transition";

export interface Mountable<THostNode> {
  mount(parent: THostNode, anchor: THostNode | null): void;
  unmount(): void;
  firstHostNode(): THostNode | null;
}

export interface Patchable<TNext> {
  patch(next: TNext): void;
}

/**
 * LSP contract shared identically by compiled fast-path blocks and VDOM fallback nodes.
 * Portals, Context, Suspense, and Error Boundaries depend only on this interface.
 */
/** A block's elements in JSX order, with its text stripped. */
export interface HostTree<THostNode> {
  readonly el: THostNode;
  readonly ch: readonly HostTree<THostNode>[];
}

export interface RenderNode<THostNode, TNext = unknown>
  extends Mountable<THostNode>,
    Patchable<TNext> {
  /** Adopt an existing host subtree during hydration; return `false` to bail out and remount. */
  hydrate?(existing: THostNode): boolean;
  /** Give the subtree up to the VDOM: drops listeners and text, leaving the elements in place. */
  release?(): HostTree<THostNode> | null;
}

export interface CompiledBlockContext<THostNode = unknown> {
  readonly security: SecuritySink;
  readonly setProp?: (
    node: THostNode,
    key: SafePropKey,
    prevValue: unknown,
    nextValue: unknown,
  ) => void;
}

export interface RefObject<T> {
  current: T | null;
}

export type RefCleanup = () => void;
export type RefCallback<T> = ((instance: T | null) => RefCleanup) | ((instance: T | null) => void);
export type RefTarget<T> = RefObject<T> | RefCallback<T>;

export interface EventBoundary {
  readonly parentBoundary: EventBoundary | null;
  dispatchSynthetic(eventType: string, nativeEvent: unknown): void;
  /** Called once the portal that asked for this boundary unmounts. */
  release?(): void;
}

export interface HookOwner {
  readonly id: number;
  scheduleUpdate(lane: PriorityLane): void;
}

export interface ScheduledTask {
  cancel(): void;
}

/**
 * DIP scheduler abstraction: defaults to microtask batching and activates
 * time-sliced yielding only when transition lanes are scheduled.
 */
export interface Scheduler {
  schedule(lane: PriorityLane, work: () => void): ScheduledTask;
  flushSync(): void;
}

/**
 * OCP/DIP host abstraction implemented by DOM client, streaming SSR, and headless test hosts.
 */
export interface HostConfig<THostNode, TTextNode = THostNode> {
  readonly security: SecuritySink;
  createElement(tag: string, namespace?: string, props?: Record<string, unknown>): THostNode;
  /** The namespace that elements placed inside `parent` belong to; `undefined` for HTML. */
  childNamespace(parent: THostNode): string | undefined;
  createText(content: string): TTextNode;
  setText(node: TTextNode, content: string): void;
  insertBefore(parent: THostNode, child: THostNode | TTextNode, anchor: THostNode | null): void;
  removeNode(node: THostNode | TTextNode): void;
  clearChildren?(parent: THostNode): void;
  setProp(node: THostNode, key: SafePropKey, prevValue: unknown, nextValue: unknown): void;
  setUrlProp(node: THostNode, key: SafePropKey, safeUrl: SafeUrl): void;
  /** A prop hydration left as the server wrote it, for a host that must still remember it. */
  adoptProp?(node: THostNode, key: SafePropKey, value: unknown): void;
  setTrustedHtml(node: THostNode, html: TrustedHtml): void;
  firstChild?(parent: THostNode): THostNode | TTextNode | null;
  rawFirstChild?(parent: THostNode): THostNode | TTextNode | null;
  nextSibling?(node: THostNode | TTextNode): THostNode | TTextNode | null;
  /** The very next node, skipping nothing: where a component that updates itself inserts. */
  siblingAfter?(node: THostNode | TTextNode): THostNode | TTextNode | null;
  isMatchingElement?(node: THostNode | TTextNode, tag: string): node is THostNode;
  isTextNode?(node: THostNode | TTextNode): node is TTextNode;
  /** Comment text if `node` is a comment node, otherwise `null` (for hydration boundary markers). */
  commentData?(node: THostNode | TTextNode): string | null;
}
