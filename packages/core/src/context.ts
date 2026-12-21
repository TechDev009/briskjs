import { VNodeFlag } from "@reactant/shared";
import { type ComponentFn, type VNode, createVNode } from "./vnode.ts";

export const CONTEXT_SYMBOL: symbol = Symbol.for("engine.context");

export interface ContextProviderProps<T> extends Record<string, unknown> {
  readonly value: T;
  readonly children?: unknown;
}

export interface ContextConsumerProps<T> extends Record<string, unknown> {
  readonly children: (value: T) => unknown;
}

export interface Context<T> {
  readonly $$typeof: symbol;
  readonly _id: symbol;
  readonly _defaultValue: T;
  readonly Provider: ComponentFn<ContextProviderProps<T>>;
  readonly Consumer: ComponentFn<ContextConsumerProps<T>>;
}

export function isContextObject(value: unknown): value is Context<unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { $$typeof?: unknown }).$$typeof === CONTEXT_SYMBOL
  );
}

export function isContextProvider(fn: unknown): fn is (
  | ComponentFn<ContextProviderProps<unknown>>
  | Context<unknown>
) & {
  readonly _context: Context<unknown>;
} {
  return (typeof fn === "function" || typeof fn === "object") && fn !== null && "_context" in fn;
}

export function isContextConsumer(fn: unknown): fn is ComponentFn<ContextConsumerProps<unknown>> & {
  readonly _consumerContext: Context<unknown>;
} {
  return typeof fn === "function" && "_consumerContext" in fn;
}

export function createContext<T>(defaultValue: T): Context<T> {
  const id = Symbol("context");

  const Provider = ((props: ContextProviderProps<T>): VNode => {
    return createVNode(id, props, null, null, VNodeFlag.Fragment);
  }) as ComponentFn<ContextProviderProps<T>> & { _context: Context<T> };

  const Consumer = ((props: ContextConsumerProps<T>): unknown => {
    return props.children(defaultValue);
  }) as ComponentFn<ContextConsumerProps<T>> & { _consumerContext: Context<T> };

  const context: Context<T> & { _context?: Context<T> } = {
    $$typeof: CONTEXT_SYMBOL,
    _id: id,
    _defaultValue: defaultValue,
    Provider,
    Consumer,
  };
  // React 19 allows rendering <Context value={...}> directly as a Provider.
  context._context = context;

  Provider._context = context;
  Consumer._consumerContext = context;
  return context;
}
