import { REACT_FRAGMENT_SYMBOL, VNodeFlag } from "@graftdom/shared";
import type { RefTarget } from "./contracts.ts";
import { classOwner, stringRef } from "./legacy.ts";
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

function extractSpecialProps(
  props: Readonly<Record<string, unknown>>,
): readonly [Record<string, unknown>, VNodeKey, RefTarget<unknown> | null] {
  const clean: Record<string, unknown> = {};
  let key: VNodeKey = null;
  let ref: RefTarget<unknown> | null = null;
  for (const propName in props) {
    if (!Object.hasOwn(props, propName)) continue;
    const val = props[propName];
    if (propName === "key") {
      if (typeof val === "string" || typeof val === "number") key = val;
    } else if (propName === "ref") {
      if (val !== null && val !== undefined) {
        const owner = classOwner.c;
        ref = (
          typeof val === "string" && owner !== null ? stringRef(owner, val) : val
        ) as RefTarget<unknown>;
      }
    } else if (propName === "__proto__") {
      Object.defineProperty(clean, propName, {
        value: val,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    } else {
      clean[propName] = val;
    }
  }
  return [clean, key, ref];
}

export function jsx(
  type: VNodeType,
  props: Readonly<Record<string, unknown>> | null,
  maybeKey?: string | number,
): VNode {
  if (props == null) return createVNode(type, null, maybeKey ?? null, null);
  if (!Object.hasOwn(props, "key") && !Object.hasOwn(props, "ref")) {
    return createVNode(type, props, maybeKey ?? null, null);
  }
  const [clean, propKey, ref] = extractSpecialProps(props);
  return createVNode(type, clean, maybeKey ?? propKey, ref);
}

export const jsxs: typeof jsx = jsx;
export const jsxDEV: typeof jsx = jsx;

export function createElement(
  type: VNodeType,
  rawProps?: Readonly<Record<string, unknown>> | null,
  ...children: unknown[]
): VNode {
  const childCount = children.length;
  const childValue = childCount === 1 ? children[0] : children;
  // As in React 19, `createElement` applies `defaultProps` to any type; `jsx` does not.
  const defaults = (type as { defaultProps?: Record<string, unknown> } | null | undefined)
    ?.defaultProps;
  if (rawProps == null && defaults === undefined) {
    return createVNode(type, childCount > 0 ? { children: childValue } : null, null, null);
  }
  const [clean, key, ref] = extractSpecialProps(rawProps ?? {});
  if (childCount > 0) clean["children"] = childValue;
  for (const name in defaults) {
    if (clean[name] === undefined) clean[name] = defaults?.[name];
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
