import type {
  CompiledBlockContext,
  CompiledBlockFactory,
  HostTree,
  RenderNode,
  VNode,
} from "@briskjs/core";
import { type SecuritySink, createSecuritySink, needsUrlSanitizing } from "@briskjs/security";
import { isInlineEventAttr, isStringBooleanAttr, normalizeHtmlAttrName } from "@briskjs/shared";
import { normalizeEventName } from "./events.ts";

export type BlockSlotTarget =
  | { readonly kind: "text"; readonly path: readonly number[] }
  | { readonly kind: "attr"; readonly path: readonly number[]; readonly attrName: string }
  | { readonly kind: "event"; readonly path: readonly number[]; readonly eventName: string }
  | { readonly kind: "spread"; readonly path: readonly number[] }
  | { readonly kind: "html"; readonly path: readonly number[] };

type SlotResolver = (root: Element) => Node | null;
type SlotSetter = (target: Node, value: unknown, prevValue?: unknown) => void;
type SlotCleaner = (target: Node, prevValue: unknown) => void;

interface CompiledSlot {
  readonly kind: BlockSlotTarget["kind"];
  readonly resolve: SlotResolver;
  readonly set: SlotSetter;
  readonly clear?: SlotCleaner;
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
  const isStrBool = isStringBooleanAttr(htmlAttr);
  if (val == null || (val === false && !isStrBool) || isInlineEventAttr(htmlAttr)) {
    el.removeAttribute(htmlAttr);
    return false;
  }
  el.setAttribute(
    htmlAttr,
    isStrBool
      ? String(val)
      : needsUrlSanitizing(safeKey, val, el.localName)
        ? security.sanitizeUrl(val, safeKey, el.localName)
        : val === true
          ? ""
          : String(val),
  );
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

/** Booleans render nothing, as they do in the VDOM. */
function slotText(val: unknown): string {
  return val == null || typeof val === "boolean" ? "" : String(val);
}

type Insert = readonly [parent: Node, node: Node, before: Node | null];

/**
 * Compares server markup with the template without touching it. The server omits empty text and
 * its separator, so those come back as inserts that restore the slot paths.
 */
function matchServerTree(
  proto: Node,
  server: Node,
  texts: ReadonlyMap<Node, string>,
  opaque: ReadonlySet<Node>,
  inserts: Insert[],
): boolean {
  if (opaque.has(proto)) return true;
  let actual = server.firstChild;
  for (let expected = proto.firstChild; expected !== null; expected = expected.nextSibling) {
    const text = texts.get(expected);
    if (text === "" || (expected.nodeType === 8 && actual?.nodeType !== 8)) {
      inserts.push([server, expected.cloneNode(), actual]);
      continue;
    }
    if (actual === null || actual.nodeType !== expected.nodeType) return false;
    if (expected.nodeType === 3) {
      if (actual.nodeValue !== (text ?? expected.nodeValue)) return false;
    } else if (expected.nodeType === 1) {
      if ((actual as Element).tagName !== (expected as Element).tagName) return false;
      if (!matchServerTree(expected, actual, texts, opaque, inserts)) return false;
    }
    actual = actual.nextSibling;
  }
  return actual === null;
}

/** One listener per element, swapped when the handler changes. */
function compileEventBinding(eventName: string): {
  readonly set: SlotSetter;
  readonly clear: SlotCleaner;
} {
  const bound = new WeakMap<Node, readonly [string, EventListener]>();
  const clear: SlotCleaner = (node) => {
    const previous = bound.get(node);
    if (previous !== undefined) {
      node.removeEventListener(previous[0], previous[1]);
      bound.delete(node);
    }
  };
  const set: SlotSetter = (node, val) => {
    clear(node, undefined);
    if (typeof val !== "function") return;
    const name = normalizeEventName(node as Element, eventName.toLowerCase());
    node.addEventListener(name, val as EventListener);
    bound.set(node, [name, val as EventListener]);
  };
  return { set, clear };
}

function toEventPropName(eventName: string): string {
  const lower = eventName.toLowerCase();
  return lower.length === 0 ? "on" : `on${lower[0]?.toUpperCase()}${lower.slice(1)}`;
}

function compileSetter(
  target: BlockSlotTarget,
  security: SecuritySink,
  listen: boolean,
  hostSetProp?: CompiledBlockContext<Element>["setProp"],
): { readonly set: SlotSetter; readonly clear?: SlotCleaner } {
  // Block lists delegate events from their container instead of binding per element.
  if (target.kind === "event") {
    if (!listen) return { set: () => {} };
    if (hostSetProp !== undefined) {
      const safeKey = security.validatePropKey(toEventPropName(target.eventName));
      if (safeKey === null) return { set: () => {} };
      return {
        set(node, val, prev) {
          if (node.nodeType !== 1) return;
          hostSetProp(node as Element, safeKey, prev, val);
        },
        clear(node, prev) {
          if (node.nodeType !== 1) return;
          hostSetProp(node as Element, safeKey, prev, undefined);
        },
      };
    }
    return compileEventBinding(target.eventName);
  }
  if (target.kind === "text") {
    return {
      set(node, val) {
        node.nodeValue = slotText(val);
      },
    };
  }
  if (target.kind === "html") {
    return {
      set(node, val) {
        if (node.nodeType !== 1) return;
        const el = node as Element;
        if (val == null) {
          el.innerHTML = "";
          return;
        }
        if (typeof val === "object" && "__html" in val) {
          const raw = (val as { readonly __html?: unknown }).__html;
          el.innerHTML = security.sanitizeHtml(typeof raw === "string" ? raw : "");
        }
      },
    };
  }
  if (target.kind === "spread") {
    const prevKeysByEl = new WeakMap<Element, string[]>();
    return {
      set(node, val) {
        if (node.nodeType !== 1) return;
        const el = node as Element;
        const prevKeys = prevKeysByEl.get(el);
        const nextProps =
          val !== null && typeof val === "object"
            ? (val as Readonly<Record<string, unknown>>)
            : null;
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
      },
    };
  }
  const safeKey = security.validatePropKey(target.attrName);
  if (safeKey === null) return { set: () => {} };
  const htmlAttr = normalizeHtmlAttrName(safeKey);
  return {
    set(node, val, prev) {
      if (node.nodeType !== 1) return;
      const el = node as Element;
      if (hostSetProp !== undefined && !needsUrlSanitizing(safeKey, val, el.localName)) {
        hostSetProp(el, safeKey, prev, val);
        return;
      }
      applyAttrValue(el, safeKey, htmlAttr, val, security);
    },
  };
}

/**
 * Creates a CSP-safe `RenderNode<Element, readonly unknown[]>` factory backed by a
 * hoisted `<template>` clone + pre-compiled monomorphic slot resolvers and setters.
 * Zero VDOM tree allocation, zero per-row key validation, and zero slot array cloning on mount.
 */
function compileSlots(
  bindings: readonly BlockSlotTarget[],
  security: SecuritySink,
  listen: boolean,
  hostSetProp?: CompiledBlockContext<Element>["setProp"],
): CompiledSlot[] {
  return bindings.map((b) => {
    const compiled = compileSetter(b, security, listen, hostSetProp);
    return {
      kind: b.kind,
      resolve: compileResolver(b.path),
      set: compiled.set,
      ...(compiled.clear !== undefined ? { clear: compiled.clear } : {}),
    };
  });
}

function mountClone(
  proto: Element,
  slots: readonly CompiledSlot[],
  vals: readonly unknown[],
): readonly [Element, (Node | null)[]] {
  const cloned = proto.cloneNode(true) as Element;
  const nodes = new Array<Node | null>(slots.length);
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i];
    if (slot === undefined) continue;
    const node = slot.resolve(cloned);
    nodes[i] = node;
    if (node !== null) slot.set(node, vals[i]);
  }
  return [cloned, nodes];
}

function patchSlots(
  slots: readonly CompiledSlot[],
  nodes: (Node | null)[],
  prevVals: readonly unknown[],
  nextVals: readonly unknown[],
): void {
  for (let i = 0; i < slots.length; i += 1) {
    const prevVal = prevVals[i];
    const nextVal = nextVals[i];
    if (!Object.is(prevVal, nextVal)) {
      const node = nodes[i];
      const slot = slots[i];
      if (node !== null && node !== undefined && slot !== undefined) {
        slot.set(node, nextVal, prevVal);
      }
    }
  }
}

/** Objects are elements, arrays or handlers, which only the VDOM knows how to render. */
function isScalar(val: unknown): boolean {
  const type = typeof val;
  return val === null || (type !== "object" && type !== "function" && type !== "symbol");
}

/** Drops text and comments so the VDOM can write its own between the elements. */
function stripText(el: Element): HostTree<Element> {
  const ch: HostTree<Element>[] = [];
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 1) ch.push(stripText(node as Element));
    else el.removeChild(node);
  }
  return { el, ch };
}

export function createDomCompiledBlockFactory(
  templateHtml: string,
  bindings: readonly BlockSlotTarget[],
  security: SecuritySink = createSecuritySink(),
  render?: (slots: readonly unknown[]) => VNode,
): CompiledBlockFactory<Element> {
  const defaultSlots = compileSlots(bindings, security, true);
  const slotsByCtx = new WeakMap<CompiledBlockContext<Element>, CompiledSlot[]>();
  const getTemplatePrototype = createTemplateCache(templateHtml);

  const getSlotsForContext = (ctx?: CompiledBlockContext<Element>): CompiledSlot[] => {
    if (ctx === undefined || (ctx.security === security && ctx.setProp === undefined)) {
      return defaultSlots;
    }
    let cached = slotsByCtx.get(ctx);
    if (cached === undefined) {
      cached = compileSlots(bindings, ctx.security, true, ctx.setProp);
      slotsByCtx.set(ctx, cached);
    }
    return cached;
  };

  const factory = (
    initialSlots: readonly unknown[],
    ctx?: CompiledBlockContext<Element>,
  ): RenderNode<Element, readonly unknown[]> => {
    const slots = getSlotsForContext(ctx);
    let rootEl: Element | null = null;
    let resolvedNodes: (Node | null)[] | null = null;
    let prevSlots: readonly unknown[] = initialSlots;

    const detach = (): void => {
      if (resolvedNodes === null) return;
      for (let i = 0; i < slots.length; i += 1) {
        const slot = slots[i];
        const node = resolvedNodes[i];
        if (slot?.clear !== undefined && node !== null && node !== undefined) {
          slot.clear(node, prevSlots[i]);
        }
      }
      resolvedNodes = null;
    };

    return {
      mount(parent: Element, anchor: Element | null): void {
        const proto = getTemplatePrototype(parent.ownerDocument);
        if (proto === null) return;
        [rootEl, resolvedNodes] = mountClone(proto, slots, initialSlots);
        if (anchor === null) parent.appendChild(rootEl);
        else parent.insertBefore(rootEl, anchor);
      },

      hydrate(existing: Element): boolean {
        const doc = existing.ownerDocument;
        if (doc === null) return false;
        const proto = getTemplatePrototype(doc);
        if (
          proto === null ||
          existing.nodeType !== 1 ||
          existing.tagName !== proto.tagName ||
          existing.namespaceURI !== proto.namespaceURI
        ) {
          return false;
        }
        const texts = new Map<Node, string>();
        const opaque = new Set<Node>();
        for (let i = 0; i < slots.length; i += 1) {
          const slot = slots[i];
          const target = slot?.resolve(proto);
          if (!target) continue;
          // The HTML parser turns CR and CRLF into LF in server markup.
          if (slot?.kind === "text") {
            texts.set(target, slotText(initialSlots[i]).replace(/\r\n?/g, "\n"));
          } else if (slot?.kind === "html") {
            opaque.add(target);
          }
        }
        const inserts: Insert[] = [];
        if (!matchServerTree(proto, existing, texts, opaque, inserts)) return false;
        for (const [parent, node, before] of inserts) parent.insertBefore(node, before);
        const nodes = slots.map((slot) => slot.resolve(existing));
        rootEl = existing;
        resolvedNodes = nodes;
        for (let i = 0; i < slots.length; i += 1) {
          const slot = slots[i];
          const node = nodes[i];
          if (slot !== undefined && node !== null && node !== undefined) {
            slot.set(node, initialSlots[i]);
          }
        }
        return true;
      },

      patch(nextSlots: readonly unknown[]): void {
        if (resolvedNodes === null) return;
        patchSlots(slots, resolvedNodes, prevSlots, nextSlots);
        prevSlots = nextSlots;
      },

      release(): HostTree<Element> | null {
        if (rootEl === null) return null;
        detach();
        const tree = stripText(rootEl);
        rootEl = null;
        return tree;
      },

      unmount(): void {
        detach();
        if (rootEl !== null) {
          rootEl.parentNode?.removeChild(rootEl);
          rootEl = null;
        }
      },

      firstHostNode(): Element | null {
        return rootEl;
      },
    };
  };
  if (render === undefined) return factory;
  const checked = bindings.flatMap((b, i) => (b.kind === "text" || b.kind === "attr" ? [i] : []));
  const fits = (vals: readonly unknown[]): boolean => checked.every((i) => isScalar(vals[i]));
  return Object.assign(factory, { fallback: { fits, render } });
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
  const slots = compileSlots(bindings, security, false);
  const eventSlots: { readonly index: number; readonly eventName: string }[] = [];
  for (let i = 0; i < bindings.length; i += 1) {
    const b = bindings[i];
    if (b?.kind === "event") eventSlots.push({ index: i, eventName: b.eventName.toLowerCase() });
  }
  const hasEvents = eventSlots.length > 0;

  const getTemplatePrototype = createTemplateCache(templateHtml);

  const mountRow = (
    proto: Element,
    item: T,
  ): readonly [Element, (Node | null)[], readonly unknown[]] => {
    const vals = getSlots(item);
    return [...mountClone(proto, slots, vals), vals];
  };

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
        container.addEventListener(eventName, listener, /^(focus|blur|scroll)$/.test(eventName));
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
        container.removeEventListener(eventName, listener, /^(focus|blur|scroll)$/.test(eventName));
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

      const patchAt = (idx: number, item: T): void => {
        const nodes = slotNodes[idx];
        const prev = prevSlots[idx];
        const vals = getSlots(item);
        if (nodes !== undefined && prev !== undefined) {
          patchSlots(slots, nodes, prev, vals);
          if (hasEvents) syncEventHandlers(nodes, vals);
        }
        prevSlots[idx] = vals;
      };

      while (start <= prevEnd && start <= nextEnd) {
        const item = items[start] as T;
        if (keys[start] !== getKey(item)) break;
        patchAt(start, item);
        start += 1;
      }

      while (prevEnd >= start && nextEnd >= start) {
        const item = items[nextEnd] as T;
        if (keys[prevEnd] !== getKey(item)) break;
        patchAt(prevEnd, item);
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
          const elStart = els[start] as Element;
          const elEnd = els[prevEnd] as Element;
          const afterEnd = elEnd.nextSibling;
          container.insertBefore(elEnd, elStart);
          container.insertBefore(elStart, afterEnd === elStart ? elEnd : afterEnd);
          [keys[start], keys[prevEnd]] = [
            keys[prevEnd] as string | number,
            keys[start] as string | number,
          ];
          [els[start], els[prevEnd]] = [elEnd, elStart];
          [slotNodes[start], slotNodes[prevEnd]] = [
            slotNodes[prevEnd] as (Node | null)[],
            slotNodes[start] as (Node | null)[],
          ];
          [prevSlots[start], prevSlots[prevEnd]] = [
            prevSlots[prevEnd] as readonly unknown[],
            prevSlots[start] as readonly unknown[],
          ];
          patchAt(start, items[start] as T);
          patchAt(prevEnd, items[nextEnd] as T);

          for (let k = start + 1; k < prevEnd; k += 1) patchAt(k, items[k] as T);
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
        let el: Element;
        let nodes: (Node | null)[];
        let vals: readonly unknown[];
        if (foundIdx !== undefined) {
          oldMap.delete(key);
          el = els[foundIdx] as Element;
          nodes = slotNodes[foundIdx] as (Node | null)[];
          vals = getSlots(item);
          patchSlots(slots, nodes, prevSlots[foundIdx] as readonly unknown[], vals);
        } else {
          [el, nodes, vals] = mountRow(proto, item);
        }
        if (hasEvents) syncEventHandlers(nodes, vals);
        container.insertBefore(el, anchor);
        nextEls[k] = el;
        nextNodes[k] = nodes;
        nextVals[k] = vals;
        anchor = el;
      }

      for (const oldIdx of oldMap.values()) els[oldIdx]?.remove();

      keys = nextKeys;
      els = nextEls;
      slotNodes = nextNodes;
      prevSlots = nextVals;
    }

    return { update, clear, dispose };
  };
}
