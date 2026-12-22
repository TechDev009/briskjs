import type { CompiledBlockFactory, RenderNode } from "@reactant/core";
import { type SecuritySink, createSecuritySink, needsUrlSanitizing } from "@reactant/security";
import { isInlineEventAttr, isStringBooleanAttr, normalizeHtmlAttrName } from "@reactant/shared";
import { normalizeEventName } from "./events.ts";

export type BlockSlotTarget =
  | { readonly kind: "text"; readonly path: readonly number[] }
  | { readonly kind: "attr"; readonly path: readonly number[]; readonly attrName: string }
  | { readonly kind: "event"; readonly path: readonly number[]; readonly eventName: string }
  | { readonly kind: "spread"; readonly path: readonly number[] }
  | { readonly kind: "html"; readonly path: readonly number[] };

type SlotResolver = (root: Element) => Node | null;
type SlotSetter = (target: Node, value: unknown) => void;

interface CompiledSlot {
  readonly resolve: SlotResolver;
  readonly set: SlotSetter;
}

function walkStep(node: Node | null, index: number): Node | null {
  if (node === null) return null;
  let child: Node | null = node.firstChild;
  for (let i = 0; i < index && child !== null; i += 1) {
    child = child.nextSibling;
  }
  return child;
}

function compileResolver(path: readonly number[]): SlotResolver {
  const len = path.length;
  if (len === 0) return (root) => root;
  const p0 = path[0] ?? 0;
  if (len === 1) return (root) => walkStep(root, p0);
  const p1 = path[1] ?? 0;
  if (len === 2) return (root) => walkStep(walkStep(root, p0), p1);
  const p2 = path[2] ?? 0;
  if (len === 3) return (root) => walkStep(walkStep(walkStep(root, p0), p1), p2);
  return (root) => {
    let cur: Node | null = root;
    for (let i = 0; i < len && cur !== null; i += 1) {
      cur = walkStep(cur, path[i] ?? 0);
    }
    return cur;
  };
}

function applyAttrValue(
  el: Element,
  safeKey: string,
  htmlAttr: string,
  val: unknown,
  security: SecuritySink,
): boolean {
  // `aria-expanded={false}` is a value, not a removal.
  const removes = val === false && !isStringBooleanAttr(htmlAttr);
  if (val === null || val === undefined || removes || isInlineEventAttr(htmlAttr)) {
    el.removeAttribute(htmlAttr);
    return false;
  }
  if (isStringBooleanAttr(htmlAttr)) {
    el.setAttribute(htmlAttr, String(val));
    return true;
  }
  if (htmlAttr === "class") {
    // Not `el.className`: on SVG elements it is a read-only object.
    el.setAttribute("class", val === true ? "" : String(val));
    return true;
  }
  if (needsUrlSanitizing(safeKey, val, el.localName)) {
    el.setAttribute(htmlAttr, security.sanitizeUrl(val, safeKey));
    return true;
  }
  el.setAttribute(htmlAttr, val === true ? "" : String(val));
  return true;
}

function createTemplateCache(templateHtml: string): (doc: Document) => Element | null {
  let cachedDoc: Document | null = null;
  let cachedProto: Element | null = null;
  return (doc: Document): Element | null => {
    if (cachedDoc !== doc || cachedProto === null) {
      const tpl = doc.createElement("template");
      tpl.innerHTML = templateHtml;
      cachedDoc = doc;
      cachedProto = tpl.content.firstElementChild;
    }
    return cachedProto;
  };
}

/** One listener per element, swapped when the handler changes. */
function compileEventSetter(eventName: string): SlotSetter {
  const bound = new WeakMap<Node, readonly [string, EventListener]>();
  return (node, val) => {
    const previous = bound.get(node);
    if (previous !== undefined) node.removeEventListener(previous[0], previous[1]);
    if (typeof val !== "function") {
      bound.delete(node);
      return;
    }
    const name = normalizeEventName(node as Element, eventName.toLowerCase());
    node.addEventListener(name, val as EventListener);
    bound.set(node, [name, val as EventListener]);
  };
}

function compileSetter(
  target: BlockSlotTarget,
  security: SecuritySink,
  listen: boolean,
): SlotSetter {
  // Block lists delegate events from their container instead of binding per element.
  if (target.kind === "event") {
    return listen ? compileEventSetter(target.eventName) : () => {};
  }
  if (target.kind === "text") {
    return (node, val) => {
      // Booleans render nothing, as they do in the VDOM.
      node.nodeValue =
        val === null || val === undefined || typeof val === "boolean" ? "" : String(val);
    };
  }
  if (target.kind === "html") {
    return (node, val) => {
      if (node.nodeType !== 1) return;
      const el = node as Element;
      if (val === null || val === undefined) {
        el.innerHTML = "";
        return;
      }
      if (typeof val === "object" && "__html" in val) {
        const raw = (val as { readonly __html?: unknown }).__html;
        el.innerHTML = security.sanitizeHtml(typeof raw === "string" ? raw : "");
      }
    };
  }
  if (target.kind === "spread") {
    const prevKeysByEl = new WeakMap<Element, string[]>();
    return (node, val) => {
      if (node.nodeType !== 1) return;
      const el = node as Element;
      const prevKeys = prevKeysByEl.get(el);
      const nextProps =
        val !== null && typeof val === "object" ? (val as Readonly<Record<string, unknown>>) : null;
      if (prevKeys !== undefined) {
        for (let i = 0; i < prevKeys.length; i += 1) {
          const oldKey = prevKeys[i];
          if (oldKey !== undefined && (nextProps === null || !(oldKey in nextProps))) {
            el.removeAttribute(normalizeHtmlAttrName(oldKey));
          }
        }
      }
      if (nextProps === null) {
        prevKeysByEl.delete(el);
        return;
      }
      const applied: string[] = [];
      for (const rawKey of Object.keys(nextProps)) {
        if (rawKey === "children" || rawKey === "key" || rawKey === "ref") continue;
        const safeKey = security.validatePropKey(rawKey);
        if (safeKey === null) continue;
        if (
          applyAttrValue(el, safeKey, normalizeHtmlAttrName(safeKey), nextProps[rawKey], security)
        ) {
          applied.push(safeKey);
        }
      }
      prevKeysByEl.set(el, applied);
    };
  }
  const safeKey = security.validatePropKey(target.attrName);
  if (safeKey === null) return () => {};
  const htmlAttr = normalizeHtmlAttrName(safeKey);
  return (node, val) => {
    if (node.nodeType !== 1) return;
    applyAttrValue(node as Element, safeKey, htmlAttr, val, security);
  };
}

/**
 * Creates a CSP-safe `RenderNode<Element, readonly unknown[]>` factory backed by a
 * hoisted `<template>` clone + pre-compiled monomorphic slot resolvers and setters.
 * Zero VDOM tree allocation, zero per-row key validation, and zero slot array cloning on mount.
 */
export function createDomCompiledBlockFactory(
  templateHtml: string,
  bindings: readonly BlockSlotTarget[],
  security: SecuritySink = createSecuritySink(),
): CompiledBlockFactory<Element> {
  const slotCount = bindings.length;
  const slots: CompiledSlot[] = new Array(slotCount);
  for (let i = 0; i < slotCount; i += 1) {
    const b = bindings[i];
    if (b === undefined) continue;
    slots[i] = {
      resolve: compileResolver(b.path),
      set: compileSetter(b, security, true),
    };
  }

  const getTemplatePrototype = createTemplateCache(templateHtml);

  return (initialSlots: readonly unknown[]): RenderNode<Element, readonly unknown[]> => {
    let rootEl: Element | null = null;
    let resolvedNodes: (Node | null)[] | null = null;
    let prevSlots: readonly unknown[] = initialSlots;

    return {
      mount(parent: Element, anchor: Element | null): void {
        const proto = getTemplatePrototype(parent.ownerDocument);
        if (proto === null) return;
        const cloned = proto.cloneNode(true) as Element;
        rootEl = cloned;

        const nodes = new Array<Node | null>(slotCount);
        for (let i = 0; i < slotCount; i += 1) {
          const slot = slots[i];
          if (slot === undefined) continue;
          const node = slot.resolve(cloned);
          nodes[i] = node;
          if (node !== null) slot.set(node, initialSlots[i]);
        }
        resolvedNodes = nodes;

        if (anchor === null) parent.appendChild(cloned);
        else parent.insertBefore(cloned, anchor);
      },

      patch(nextSlots: readonly unknown[]): void {
        if (resolvedNodes === null) return;
        for (let i = 0; i < slotCount; i += 1) {
          const nextVal = nextSlots[i];
          if (!Object.is(prevSlots[i], nextVal)) {
            const node = resolvedNodes[i];
            const slot = slots[i];
            if (node !== null && node !== undefined && slot !== undefined) {
              slot.set(node, nextVal);
            }
          }
        }
        prevSlots = nextSlots;
      },

      unmount(): void {
        if (rootEl !== null) {
          rootEl.parentNode?.removeChild(rootEl);
          rootEl = null;
        }
        resolvedNodes = null;
      },

      firstHostNode(): Element | null {
        return rootEl;
      },
    };
  };
}

export interface BlockListController<T> {
  update(items: readonly T[]): void;
  clear(): void;
  dispose(): void;
}

/**
 * Direct compiled block-list controller: mounts, updates, swaps, and clears keyed
 * rows with zero intermediate VNode wrappers and zero per-row closure allocations.
 * Uses the same pre-compiled CSP-safe resolvers and SecuritySink-validated setters.
 */
export function createDomCompiledBlockListFactory<T>(
  templateHtml: string,
  bindings: readonly BlockSlotTarget[],
  getKey: (item: T) => string | number,
  getSlots: (item: T) => readonly unknown[],
  security: SecuritySink = createSecuritySink(),
): (container: Element) => BlockListController<T> {
  const slotCount = bindings.length;
  const slots: CompiledSlot[] = new Array(slotCount);
  const eventSlots: { readonly index: number; readonly eventName: string }[] = [];
  for (let i = 0; i < slotCount; i += 1) {
    const b = bindings[i];
    if (b === undefined) continue;
    if (b.kind === "event") {
      eventSlots.push({ index: i, eventName: b.eventName.toLowerCase() });
    }
    slots[i] = {
      resolve: compileResolver(b.path),
      set: compileSetter(b, security, false),
    };
  }
  const hasEvents = eventSlots.length > 0;

  const getTemplatePrototype = createTemplateCache(templateHtml);

  function mountRow(
    proto: Element,
    item: T,
  ): readonly [Element, (Node | null)[], readonly unknown[]] {
    const cloned = proto.cloneNode(true) as Element;
    const vals = getSlots(item);
    const nodes = new Array<Node | null>(slotCount);
    for (let i = 0; i < slotCount; i += 1) {
      const slot = slots[i];
      if (slot === undefined) continue;
      const node = slot.resolve(cloned);
      nodes[i] = node;
      if (node !== null) slot.set(node, vals[i]);
    }
    return [cloned, nodes, vals];
  }

  function patchRow(
    nodes: (Node | null)[],
    prevVals: readonly unknown[],
    nextVals: readonly unknown[],
  ): void {
    for (let i = 0; i < slotCount; i += 1) {
      const nextVal = nextVals[i];
      if (!Object.is(prevVals[i], nextVal)) {
        const node = nodes[i];
        const slot = slots[i];
        if (node !== null && node !== undefined && slot !== undefined) {
          slot.set(node, nextVal);
        }
      }
    }
  }

  return (container: Element): BlockListController<T> => {
    let keys: (string | number)[] = [];
    let els: Element[] = [];
    let slotNodes: (Node | null)[][] = [];
    let prevSlots: (readonly unknown[])[] = [];
    const handlersByNode = hasEvents ? new WeakMap<Node, Map<string, (ev: Event) => void>>() : null;
    const containerListeners = new Map<string, EventListener>();

    if (handlersByNode !== null) {
      const uniqueEvents = new Set<string>();
      for (const es of eventSlots) uniqueEvents.add(es.eventName);
      for (const eventName of uniqueEvents) {
        const listener: EventListener = (ev: Event): void => {
          let cur: Node | null = ev.target instanceof Node ? ev.target : null;
          while (cur !== null && cur !== container) {
            const fn = handlersByNode.get(cur)?.get(eventName);
            if (fn !== undefined) {
              fn(ev);
              return;
            }
            cur = cur.parentNode;
          }
        };
        const useCapture = eventName === "focus" || eventName === "blur" || eventName === "scroll";
        container.addEventListener(eventName, listener, useCapture);
        containerListeners.set(eventName, listener);
      }
    }

    function syncEventHandlers(nodes: (Node | null)[], vals: readonly unknown[]): void {
      if (handlersByNode === null) return;
      for (const es of eventSlots) {
        const node = nodes[es.index];
        if (node === null || node === undefined) continue;
        const val = vals[es.index];
        let map = handlersByNode.get(node);
        if (typeof val === "function") {
          if (map === undefined) {
            map = new Map<string, (ev: Event) => void>();
            handlersByNode.set(node, map);
          }
          map.set(es.eventName, val as (ev: Event) => void);
        } else {
          map?.delete(es.eventName);
        }
      }
    }

    function clear(): void {
      if (els.length === 0) return;
      container.textContent = "";
      keys = [];
      els = [];
      slotNodes = [];
      prevSlots = [];
    }

    function dispose(): void {
      clear();
      for (const [eventName, listener] of containerListeners) {
        const useCapture = eventName === "focus" || eventName === "blur" || eventName === "scroll";
        container.removeEventListener(eventName, listener, useCapture);
      }
      containerListeners.clear();
    }

    function update(items: readonly T[]): void {
      const nextLen = items.length;
      if (nextLen === 0) {
        clear();
        return;
      }

      const proto = getTemplatePrototype(container.ownerDocument);
      if (proto === null) return;

      const prevLen = keys.length;
      // Fast initial mount: zero VNode objects, zero per-row closures, single fragment append.
      if (prevLen === 0) {
        const nextKeys = new Array<string | number>(nextLen);
        const nextEls = new Array<Element>(nextLen);
        const nextNodes = new Array<(Node | null)[]>(nextLen);
        const nextVals = new Array<readonly unknown[]>(nextLen);
        for (let i = 0; i < nextLen; i += 1) {
          const item = items[i] as T;
          nextKeys[i] = getKey(item);
          const [el, nodes, vals] = mountRow(proto, item);
          if (hasEvents) syncEventHandlers(nodes, vals);
          nextEls[i] = el;
          nextNodes[i] = nodes;
          nextVals[i] = vals;
          container.appendChild(el);
        }
        keys = nextKeys;
        els = nextEls;
        slotNodes = nextNodes;
        prevSlots = nextVals;
        return;
      }

      let start = 0;
      let prevEnd = prevLen - 1;
      let nextEnd = nextLen - 1;

      while (start <= prevEnd && start <= nextEnd) {
        const item = items[start] as T;
        if (keys[start] !== getKey(item)) break;
        const nodes = slotNodes[start];
        const prev = prevSlots[start];
        const vals = getSlots(item);
        if (nodes !== undefined && prev !== undefined) {
          patchRow(nodes, prev, vals);
          if (hasEvents) syncEventHandlers(nodes, vals);
        }
        prevSlots[start] = vals;
        start += 1;
      }

      while (prevEnd >= start && nextEnd >= start) {
        const item = items[nextEnd] as T;
        if (keys[prevEnd] !== getKey(item)) break;
        const nodes = slotNodes[prevEnd];
        const prev = prevSlots[prevEnd];
        const vals = getSlots(item);
        if (nodes !== undefined && prev !== undefined) {
          patchRow(nodes, prev, vals);
          if (hasEvents) syncEventHandlers(nodes, vals);
        }
        prevSlots[prevEnd] = vals;
        prevEnd -= 1;
        nextEnd -= 1;
      }

      if (start > prevEnd && start > nextEnd) return;

      // Fast end-swap path (exactly 2 DOM moves, zero Map allocations)
      if (
        prevEnd - start === nextEnd - start &&
        nextEnd - start >= 1 &&
        keys[start] === getKey(items[nextEnd] as T) &&
        keys[prevEnd] === getKey(items[start] as T)
      ) {
        let interiorOk = true;
        for (let k = start + 1; k < prevEnd; k += 1) {
          if (keys[k] !== getKey(items[k] as T)) {
            interiorOk = false;
            break;
          }
        }
        if (interiorOk) {
          const elStart = els[start];
          const elEnd = els[prevEnd];
          const nodesStart = slotNodes[start];
          const nodesEnd = slotNodes[prevEnd];
          const prevStart = prevSlots[start];
          const prevEndVals = prevSlots[prevEnd];
          const newStartVals = getSlots(items[start] as T);
          const newEndVals = getSlots(items[nextEnd] as T);

          if (elStart !== undefined && elEnd !== undefined) {
            const afterEnd = elEnd.nextSibling;
            container.insertBefore(elEnd, elStart);
            container.insertBefore(elStart, afterEnd === elStart ? elEnd : afterEnd);
          }

          const tmpKey = keys[start] as string | number;
          keys[start] = keys[prevEnd] as string | number;
          keys[prevEnd] = tmpKey;
          els[start] = elEnd as Element;
          els[prevEnd] = elStart as Element;
          slotNodes[start] = nodesEnd as (Node | null)[];
          slotNodes[prevEnd] = nodesStart as (Node | null)[];
          if (nodesEnd !== undefined && prevEndVals !== undefined) {
            patchRow(nodesEnd, prevEndVals, newStartVals);
            if (hasEvents) syncEventHandlers(nodesEnd, newStartVals);
          }
          if (nodesStart !== undefined && prevStart !== undefined) {
            patchRow(nodesStart, prevStart, newEndVals);
            if (hasEvents) syncEventHandlers(nodesStart, newEndVals);
          }
          prevSlots[start] = newStartVals;
          prevSlots[prevEnd] = newEndVals;

          for (let k = start + 1; k < prevEnd; k += 1) {
            const item = items[k] as T;
            const nodes = slotNodes[k];
            const prev = prevSlots[k];
            const vals = getSlots(item);
            if (nodes !== undefined && prev !== undefined) {
              patchRow(nodes, prev, vals);
              if (hasEvents) syncEventHandlers(nodes, vals);
            }
            prevSlots[k] = vals;
          }
          return;
        }
      }

      // General keyed reconcile fallback
      const oldMap = new Map<string | number, number>();
      for (let k = start; k <= prevEnd; k += 1) {
        const key = keys[k];
        if (key === undefined) continue;
        // A later duplicate key shadows this row, so nothing else would remove it.
        const shadowed = oldMap.get(key);
        if (shadowed !== undefined) els[shadowed]?.remove();
        oldMap.set(key, k);
      }

      const nextKeys = new Array<string | number>(nextLen);
      const nextEls = new Array<Element>(nextLen);
      const nextNodes = new Array<(Node | null)[]>(nextLen);
      const nextVals = new Array<readonly unknown[]>(nextLen);

      for (let i = 0; i < start; i += 1) {
        nextKeys[i] = keys[i] as string | number;
        nextEls[i] = els[i] as Element;
        nextNodes[i] = slotNodes[i] as (Node | null)[];
        nextVals[i] = prevSlots[i] as readonly unknown[];
      }
      const suffixCount = prevLen - 1 - prevEnd;
      for (let i = 0; i < suffixCount; i += 1) {
        const pIdx = prevEnd + 1 + i;
        const nIdx = nextEnd + 1 + i;
        nextKeys[nIdx] = keys[pIdx] as string | number;
        nextEls[nIdx] = els[pIdx] as Element;
        nextNodes[nIdx] = slotNodes[pIdx] as (Node | null)[];
        nextVals[nIdx] = prevSlots[pIdx] as readonly unknown[];
      }

      let anchor: Node | null = nextEnd + 1 < nextLen ? (nextEls[nextEnd + 1] ?? null) : null;
      for (let k = nextEnd; k >= start; k -= 1) {
        const item = items[k] as T;
        const key = getKey(item);
        const foundIdx = oldMap.get(key);
        nextKeys[k] = key;
        if (foundIdx !== undefined) {
          oldMap.delete(key);
          const el = els[foundIdx] as Element;
          const nodes = slotNodes[foundIdx] as (Node | null)[];
          const prev = prevSlots[foundIdx] as readonly unknown[];
          const vals = getSlots(item);
          patchRow(nodes, prev, vals);
          if (hasEvents) syncEventHandlers(nodes, vals);
          container.insertBefore(el, anchor);
          nextEls[k] = el;
          nextNodes[k] = nodes;
          nextVals[k] = vals;
          anchor = el;
        } else {
          const [el, nodes, vals] = mountRow(proto, item);
          if (hasEvents) syncEventHandlers(nodes, vals);
          container.insertBefore(el, anchor);
          nextEls[k] = el;
          nextNodes[k] = nodes;
          nextVals[k] = vals;
          anchor = el;
        }
      }

      for (const oldIdx of oldMap.values()) {
        els[oldIdx]?.parentNode?.removeChild(els[oldIdx]);
      }

      keys = nextKeys;
      els = nextEls;
      slotNodes = nextNodes;
      prevSlots = nextVals;
    }

    return { update, clear, dispose };
  };
}
