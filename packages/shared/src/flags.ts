/**
 * React 19 element identity symbols used to block JSON-injection attacks
 * (plain objects parsed from JSON cannot forge Symbols).
 */
export const REACT_TRANSITIONAL_ELEMENT_SYMBOL: symbol = Symbol.for("react.transitional.element");
export const REACT_FRAGMENT_SYMBOL: symbol = Symbol.for("react.fragment");
export const REACT_PORTAL_SYMBOL: symbol = Symbol.for("react.portal");
export const REACT_SUSPENSE_SYMBOL: symbol = Symbol.for("react.suspense");

/**
 * Bitmask flags for monomorphic VNode discrimination in hot reconciler paths.
 * Explicit literal powers of two satisfy --isolatedDeclarations cleanly.
 */
export const VNodeFlag = {
  None: 0,
  Element: 1,
  Text: 2,
  FunctionComponent: 4,
  ClassComponent: 8,
  Fragment: 16,
  Portal: 32,
  Suspense: 64,
  CompiledBlock: 128,
} as const;

export type VNodeFlagMask = number;
