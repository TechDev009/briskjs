// React 18's `react-dom` entry points that React 19 removed.
import { createRoot, flushSync } from "./client.ts";
import { hydrateRoot } from "./hydrate.ts";
import { domRoots } from "./root-registry.ts";

const legacyRoots = new WeakMap<Element | Document, { unmount(): void }>();

function mount(
  element: unknown,
  container: Element,
  callback: (() => void) | undefined,
  hydrating: boolean,
): unknown {
  const existing = legacyRoots.has(container);
  if (!existing) {
    if (hydrating) {
      const options = { deferHydration: false, legacyRoot: true };
      legacyRoots.set(container, hydrateRoot(container, element, options));
    } else {
      container.textContent = "";
      legacyRoots.set(container, createRoot(container, { legacyRoot: true }));
    }
  }
  const root = domRoots.get(container);
  // The reconciler's own render, since these commit synchronously even inside a continuous event.
  if (existing || !hydrating) root?.render(element);
  flushSync();
  const instance = root?.pi() ?? null;
  callback?.call(instance);
  return instance;
}

export function render(element: unknown, container: Element, callback?: () => void): unknown {
  return mount(element, container, callback, false);
}

export function hydrate(element: unknown, container: Element, callback?: () => void): unknown {
  return mount(element, container, callback, true);
}

export function unmountComponentAtNode(container: Element): boolean {
  const root = legacyRoots.get(container);
  if (root === undefined) return false;
  legacyRoots.delete(container);
  root.unmount();
  return true;
}

export function findDOMNode(target: unknown): Node | null {
  if (target === null || target === undefined) return null;
  const node = target as Partial<Node> & { readonly _updater?: { dn?(): unknown } | null };
  if (typeof node.nodeType === "number") return node as Node;
  const updater = node._updater;
  // The updater is cleared on unmount.
  if (updater === null) throw new Error("Unable to find node on an unmounted component.");
  if (updater?.dn === undefined) {
    throw new Error("Argument appears to not be a ReactComponent.");
  }
  return updater.dn() as Node | null;
}
