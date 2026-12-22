import { REACT_FRAGMENT_SYMBOL, VNodeFlag } from "@reactant/shared";
import type { RefTarget } from "./contracts.ts";
import {
  type PortalVNode,
  type VNode,
  type VNodeKey,
  type VNodeType,
  createPortalVNode,
  createVNode,
} from "./vnode.ts";

export const Fragment: symbol = REACT_FRAGMENT_SYMBOL;

export type { PortalVNode };

export interface ErrorBoundaryProps extends Record<string, unknown> {
  readonly fallback: unknown | ((error: unknown) => unknown);
  readonly onError?: (error: unknown) => void;
  readonly children?: unknown;
}

type HostProps = Record<string, unknown> & {
  // biome-ignore lint/suspicious/noExplicitAny: handlers name the event type they expect.
  [handler: `on${string}`]: ((event: any) => void) | null | undefined;
};

/** Lets TypeScript check TSX under `jsxImportSource`. Host props are deliberately loose. */
export declare namespace JSX {
  type Element = VNode;
  type ElementType = VNodeType;
  interface ElementAttributesProperty {
    props: object;
  }
  interface ElementChildrenAttribute {
    children: object;
  }
  interface IntrinsicAttributes {
    key?: string | number | null | undefined;
  }
  interface IntrinsicClassAttributes<T> {
    ref?: RefTarget<T> | null | undefined;
  }
  interface IntrinsicElements {
    [tag: string]: HostProps;
  }
}

export const ERROR_BOUNDARY_SYMBOL: symbol = Symbol.for("engine.errorBoundary");

export function ErrorBoundary(props: ErrorBoundaryProps): VNode {
  return createVNode(ERROR_BOUNDARY_SYMBOL, props, null, null, VNodeFlag.Fragment);
}

export function jsx(
  type: VNodeType,
  props: Readonly<Record<string, unknown>> | null,
  maybeKey?: string | number,
): VNode {
  if (props === null || props === undefined) {
    return createVNode(type, null, maybeKey !== undefined ? maybeKey : null, null);
  }
  const hasKeyProp = Object.hasOwn(props, "key");
  const hasRefProp = Object.hasOwn(props, "ref");
  if (!hasKeyProp && !hasRefProp) {
    return createVNode(type, props, maybeKey !== undefined ? maybeKey : null, null);
  }
  const clean: Record<string, unknown> = {};
  let propKey: VNodeKey = null;
  let ref: RefTarget<unknown> | null = null;
  for (const propName in props) {
    if (!Object.hasOwn(props, propName)) continue;
    if (propName === "key") {
      const k = props[propName];
      if (typeof k === "string" || typeof k === "number") propKey = k;
    } else if (propName === "ref") {
      const r = props[propName];
      if (r !== null && r !== undefined) ref = r as RefTarget<unknown>;
    } else if (propName === "__proto__") {
      Object.defineProperty(clean, propName, {
        value: props[propName],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      clean[propName] = props[propName];
    }
  }
  return createVNode(type, clean, maybeKey !== undefined ? maybeKey : propKey, ref);
}

export const jsxs: typeof jsx = jsx;
export const jsxDEV: typeof jsx = jsx;

export function createElement(
  type: VNodeType,
  rawProps?: Readonly<Record<string, unknown>> | null,
  ...children: unknown[]
): VNode {
  const childCount = children.length;
  const hasChildren = childCount > 0;
  const childValue = childCount === 1 ? children[0] : children;

  if (rawProps === null || rawProps === undefined) {
    return createVNode(type, hasChildren ? { children: childValue } : null, null, null);
  }

  const clean: Record<string, unknown> = {};
  let key: VNodeKey = null;
  let ref: RefTarget<unknown> | null = null;

  for (const propName in rawProps) {
    if (!Object.hasOwn(rawProps, propName)) continue;
    if (propName === "key") {
      const k = rawProps[propName];
      if (typeof k === "string" || typeof k === "number") key = k;
    } else if (propName === "ref") {
      const r = rawProps[propName];
      if (r !== null && r !== undefined) ref = r as RefTarget<unknown>;
    } else if (propName === "__proto__") {
      Object.defineProperty(clean, propName, {
        value: rawProps[propName],
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      clean[propName] = rawProps[propName];
    }
  }

  if (hasChildren) {
    clean["children"] = childValue;
  }

  return createVNode(type, clean, key, ref);
}

export function createPortal<TContainer>(
  children: unknown,
  container: TContainer,
  key: VNodeKey = null,
): PortalVNode {
  return createPortalVNode(children, container, key);
}
