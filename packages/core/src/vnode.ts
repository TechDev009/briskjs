import type { VerifiedVNodeBrand } from "@reactant/security";
import {
  REACT_FRAGMENT_SYMBOL,
  REACT_PORTAL_SYMBOL,
  REACT_SUSPENSE_SYMBOL,
  REACT_TRANSITIONAL_ELEMENT_SYMBOL,
  VNodeFlag,
  type VNodeFlagMask,
} from "@reactant/shared";
import {
  type ClassComponentCtor,
  isClassComponent,
  shallowEqualRecords,
} from "./class-component.ts";
import type { RefTarget, RenderNode } from "./contracts.ts";

export type ComponentFn<TProps extends Record<string, unknown> = Record<string, unknown>> = (
  props: TProps,
) => unknown;

/**
 * Contravariant component signature accepted by createElement/jsx without using `any`.
 */
export type AnyComponentFn = (props: never) => unknown;

export type ForwardRefRenderFn<
  TInstance,
  TProps extends Record<string, unknown> = Record<string, unknown>,
> = (props: TProps, ref: RefTarget<TInstance> | null) => unknown;

export interface ForwardRefComponent<
  TInstance = unknown,
  TProps extends Record<string, unknown> = Record<string, unknown>,
> {
  readonly $$typeof: symbol;
  readonly render: ForwardRefRenderFn<TInstance, TProps>;
  displayName?: string;
}

export type AnyForwardRefComponent = {
  readonly $$typeof: symbol;
  readonly render: (props: never, ref: never) => unknown;
  displayName?: string;
};

export interface MemoComponent<TType extends VNodeType = VNodeType> {
  readonly $$typeof: symbol;
  readonly type: TType;
  readonly compare: (
    prevProps: Readonly<Record<string, unknown>>,
    nextProps: Readonly<Record<string, unknown>>,
  ) => boolean;
}

export type CompiledBlockFactory<THostNode = unknown> = (
  slots: readonly unknown[],
) => RenderNode<THostNode, readonly unknown[]>;

export type VNodeType =
  | string
  | symbol
  | AnyComponentFn
  | ClassComponentCtor
  | AnyForwardRefComponent
  | MemoComponent
  | LazyComponent;

export type VNodeKey = string | number | null;

export const FORWARD_REF_SYMBOL: symbol = Symbol.for("react.forward_ref");
export const MEMO_SYMBOL: symbol = Symbol.for("react.memo");
export const LAZY_SYMBOL: symbol = Symbol.for("react.lazy");

export interface LazyComponent {
  readonly $$typeof: symbol;
  readonly _payload: unknown;
  readonly _init: (payload: unknown) => unknown;
}

export function isLazyType(value: unknown): value is LazyComponent {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { $$typeof?: unknown }).$$typeof === LAZY_SYMBOL &&
    typeof (value as { _init?: unknown })._init === "function"
  );
}

export function forwardRef<
  TInstance,
  TProps extends Record<string, unknown> = Record<string, unknown>,
>(render: ForwardRefRenderFn<TInstance, TProps>): ForwardRefComponent<TInstance, TProps> {
  return {
    $$typeof: FORWARD_REF_SYMBOL,
    render,
  };
}

export function memo<TType extends VNodeType>(
  type: TType,
  compare: (
    prevProps: Readonly<Record<string, unknown>>,
    nextProps: Readonly<Record<string, unknown>>,
  ) => boolean = shallowEqualRecords,
): MemoComponent<TType> {
  return {
    $$typeof: MEMO_SYMBOL,
    type,
    compare,
  };
}

export function isForwardRefType(value: unknown): value is ForwardRefComponent {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { $$typeof?: unknown }).$$typeof === FORWARD_REF_SYMBOL
  );
}

export function isMemoType(value: unknown): value is MemoComponent {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { $$typeof?: unknown }).$$typeof === MEMO_SYMBOL
  );
}

/**
 * Fixed-shape monomorphic VNode. Every field is always initialized in the same order
 * so V8/JSC hidden classes remain monomorphic across all reconciler call sites.
 */
export interface VNode extends VerifiedVNodeBrand {
  readonly $$typeof: symbol;
  readonly flags: VNodeFlagMask;
  readonly type: VNodeType;
  readonly props: Readonly<Record<string, unknown>>;
  readonly key: VNodeKey;
  readonly ref: RefTarget<unknown> | null;
}

export interface PortalVNode extends VNode {
  readonly container: unknown;
}

export interface CompiledBlockVNode<THostNode = unknown> extends VNode {
  readonly factory: CompiledBlockFactory<THostNode>;
  readonly slots: readonly unknown[];
}

const EMPTY_PROPS: Readonly<Record<string, unknown>> = Object.freeze({});

const CONTEXT_SYMBOL: symbol = Symbol.for("engine.context");

export function resolveFlags(type: VNodeType): VNodeFlagMask {
  if (typeof type === "string") return VNodeFlag.Element;
  if (typeof type === "function") {
    return isClassComponent(type) ? VNodeFlag.ClassComponent : VNodeFlag.FunctionComponent;
  }
  if (type === REACT_FRAGMENT_SYMBOL) return VNodeFlag.Fragment;
  if (type === REACT_PORTAL_SYMBOL) return VNodeFlag.Portal;
  if (type === REACT_SUSPENSE_SYMBOL) return VNodeFlag.Suspense;
  if (
    isForwardRefType(type) ||
    isMemoType(type) ||
    isLazyType(type) ||
    (typeof type === "object" &&
      type !== null &&
      (type as { $$typeof?: unknown }).$$typeof === CONTEXT_SYMBOL)
  ) {
    return VNodeFlag.FunctionComponent;
  }
  return VNodeFlag.None;
}

export function createVNode(
  type: VNodeType,
  props: Readonly<Record<string, unknown>> | null,
  key: VNodeKey = null,
  ref: RefTarget<unknown> | null = null,
  explicitFlags?: VNodeFlagMask,
): VNode {
  return {
    $$typeof: REACT_TRANSITIONAL_ELEMENT_SYMBOL,
    flags: explicitFlags ?? resolveFlags(type),
    type,
    // A component needs its own object: "same props" is how an unchanged element is recognised.
    props: props ?? (typeof type === "string" ? EMPTY_PROPS : {}),
    key,
    ref,
  } as VNode;
}

export function createPortalVNode<TContainer>(
  children: unknown,
  container: TContainer,
  key: VNodeKey = null,
): PortalVNode {
  const raw: unknown = {
    $$typeof: REACT_TRANSITIONAL_ELEMENT_SYMBOL,
    flags: VNodeFlag.Portal,
    type: REACT_PORTAL_SYMBOL,
    props: { children },
    key,
    ref: null,
    container,
  };
  return raw as PortalVNode;
}

export function createCompiledBlockVNode<THostNode>(
  factory: CompiledBlockFactory<THostNode>,
  slots: readonly unknown[],
  key: VNodeKey = null,
): CompiledBlockVNode<THostNode> {
  const raw: unknown = {
    $$typeof: REACT_TRANSITIONAL_ELEMENT_SYMBOL,
    flags: VNodeFlag.CompiledBlock,
    type: REACT_FRAGMENT_SYMBOL,
    props: EMPTY_PROPS,
    key,
    ref: null,
    factory,
    slots,
  };
  return raw as CompiledBlockVNode<THostNode>;
}

export function isVerifiedVNode(value: unknown): value is VNode {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { $$typeof?: unknown }).$$typeof === REACT_TRANSITIONAL_ELEMENT_SYMBOL
  );
}
