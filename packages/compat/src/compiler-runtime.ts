import { useMemo } from "@graftdom/core";

const EMPTY = Symbol.for("react.memo_cache_sentinel");

/** `react/compiler-runtime`: the slots React Compiler output keeps for one component instance. */
export function c(size: number): unknown[] {
  return useMemo(() => new Array<unknown>(size).fill(EMPTY), []);
}
