import type { ReconcilerRoot } from "@reactant/core";

export const domRoots: Map<Element | Document, ReconcilerRoot> = new Map();
export const commitListeners: Set<() => void> = new Set();
