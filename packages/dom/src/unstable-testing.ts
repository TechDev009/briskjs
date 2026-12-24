import type { ReconcilerRoot } from "@graftdom/core";
import { commitListeners, domRoots } from "./root-registry.ts";

export {
  type CreateRootOptions,
  createRoot,
  default,
  flushSync,
  hydrateRoot,
  type ReactDomClientDefaultExport,
  version,
} from "./client.ts";

export interface ComponentSelector {
  readonly $$typeof: symbol;
  readonly value: unknown;
}

export interface HasPseudoClassSelector {
  readonly $$typeof: symbol;
  readonly value: readonly TestSelector[];
}

export interface RoleSelector {
  readonly $$typeof: symbol;
  readonly value: string;
}

export interface TextSelector {
  readonly $$typeof: symbol;
  readonly value: string;
}

export interface TestNameSelector {
  readonly $$typeof: symbol;
  readonly value: string;
}

export type TestSelector =
  | ComponentSelector
  | HasPseudoClassSelector
  | RoleSelector
  | TextSelector
  | TestNameSelector;

export interface BoundingRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface IntersectionObserverEntryRect {
  readonly rect: BoundingRect;
  readonly ratio: number;
}

export interface ObserveVisibleRectsResult {
  readonly disconnect: () => void;
}

const COMPONENT_SELECTOR_TYPE: symbol = Symbol.for("selector.component");
const HAS_PSEUDO_CLASS_SELECTOR_TYPE: symbol = Symbol.for("selector.has_pseudo_class");
const ROLE_SELECTOR_TYPE: symbol = Symbol.for("selector.role");
const TEXT_SELECTOR_TYPE: symbol = Symbol.for("selector.text");
const TEST_NAME_SELECTOR_TYPE: symbol = Symbol.for("selector.test_name");

const K_TEXT = 0;
const K_ELEMENT = 1;
const K_FRAGMENT = 2;
const K_PORTAL = 3;
const K_SUSPENSE = 5;
const K_CLASS = 6;
const K_COMPONENT = 7;

interface RawMountedNode {
  readonly k: number;
  readonly el?: Node;
  readonly tg?: string;
  readonly tx?: string;
  readonly type?: unknown;
  readonly ct?: { readonly displayName?: string; readonly name?: string };
  readonly props?: Readonly<Record<string, unknown>>;
  readonly ch?: readonly (RawMountedNode | undefined)[];
  readonly c?: RawMountedNode | null;
  readonly fb?: RawMountedNode | null;
  readonly h?: Map<unknown, unknown> | null;
}

const INVALID_HOST_ROOT_ERROR =
  "Invalid host root specified. Should be either a React container or a node with a testname attribute.";
const NO_CONTAINER_ERROR = "Could not find React container within specified host subtree.";

export function createComponentSelector(component: unknown): ComponentSelector {
  return { $$typeof: COMPONENT_SELECTOR_TYPE, value: component };
}

export function createHasPseudoClassSelector(
  selectors: readonly TestSelector[],
): HasPseudoClassSelector {
  return { $$typeof: HAS_PSEUDO_CLASS_SELECTOR_TYPE, value: selectors };
}

export function createRoleSelector(role: string): RoleSelector {
  return { $$typeof: ROLE_SELECTOR_TYPE, value: role };
}

export function createTextSelector(text: string): TextSelector {
  return { $$typeof: TEXT_SELECTOR_TYPE, value: text };
}

export function createTestNameSelector(id: string): TestNameSelector {
  return { $$typeof: TEST_NAME_SELECTOR_TYPE, value: id };
}

function getComponentName(type: unknown): string {
  if (typeof type === "function") {
    const fn = type as { readonly displayName?: string; readonly name?: string };
    return fn.displayName || fn.name || "Unknown";
  }
  if (typeof type === "object" && type !== null) {
    const obj = type as {
      readonly displayName?: string;
      readonly type?: unknown;
      readonly render?: unknown;
    };
    if (obj.displayName) return obj.displayName;
    if (obj.type !== undefined) return getComponentName(obj.type);
    if (obj.render !== undefined) return getComponentName(obj.render);
  }
  return "Unknown";
}

function selectorToString(selector: TestSelector): string {
  if (selector.$$typeof === COMPONENT_SELECTOR_TYPE) {
    return `<${getComponentName(selector.value)}>`;
  }
  if (selector.$$typeof === HAS_PSEUDO_CLASS_SELECTOR_TYPE) {
    const inner = (selector.value as readonly TestSelector[]).map(selectorToString).join(" > ");
    return `:has(${inner})`;
  }
  if (selector.$$typeof === ROLE_SELECTOR_TYPE) {
    return `[role="${String(selector.value)}"]`;
  }
  if (selector.$$typeof === TEST_NAME_SELECTOR_TYPE) {
    return `[data-testname="${String(selector.value)}"]`;
  }
  return `"${String(selector.value)}"`;
}

function isElementNode(node: Node | undefined): node is Element {
  return node !== undefined && node.nodeType === 1;
}

function isElementHidden(el: Element): boolean {
  if (el.hasAttribute("hidden")) return true;
  const style = (el as { readonly style?: { readonly display?: string } }).style;
  return style?.display === "none";
}

function hasHiddenAncestor(el: Element): boolean {
  let cur: Element | null = el;
  while (cur !== null) {
    if (isElementHidden(cur)) return true;
    const parent: Node | null = cur.parentNode;
    cur = parent !== null && parent.nodeType === 1 ? (parent as Element) : null;
  }
  return false;
}

function isSuspenseHidden(node: RawMountedNode): boolean {
  return node.h !== null && node.h !== undefined;
}

const IMPLICIT_ROLES: Readonly<Record<string, string>> = {
  article: "article",
  aside: "complementary",
  button: "button",
  dialog: "dialog",
  footer: "contentinfo",
  form: "form",
  h1: "heading",
  h2: "heading",
  h3: "heading",
  h4: "heading",
  h5: "heading",
  h6: "heading",
  header: "banner",
  hr: "separator",
  img: "img",
  li: "listitem",
  main: "main",
  nav: "navigation",
  ol: "list",
  option: "option",
  progress: "progressbar",
  section: "region",
  table: "table",
  tbody: "rowgroup",
  td: "cell",
  textarea: "textbox",
  tfoot: "rowgroup",
  th: "columnheader",
  thead: "rowgroup",
  tr: "row",
  ul: "list",
};

function getImplicitRole(el: Element): string | null {
  const tag = el.tagName.toLowerCase();
  if (tag === "a") return el.hasAttribute("href") ? "link" : null;
  if (tag === "select") {
    const size = Number(el.getAttribute("size") ?? "0");
    return el.hasAttribute("multiple") || size > 1 ? "listbox" : "combobox";
  }
  if (tag === "input") {
    const type = (el.getAttribute("type") ?? "text").toLowerCase();
    if (type === "checkbox") return "checkbox";
    if (type === "radio") return "radio";
    if (type === "range") return "slider";
    if (type === "number") return "spinbutton";
    if (type === "search") return "searchbox";
    if (type === "button" || type === "submit" || type === "reset" || type === "image") {
      return "button";
    }
    return "textbox";
  }
  return IMPLICIT_ROLES[tag] ?? null;
}

function matchesRole(el: Element, role: string): boolean {
  const target = role.toLowerCase();
  const explicit = el.getAttribute("role");
  if (explicit !== null) {
    const tokens = explicit.trim().toLowerCase().split(/\s+/);
    if (tokens.includes(target)) return true;
    return false;
  }
  return getImplicitRole(el) === target;
}

function getTextContent(node: RawMountedNode): string {
  if (node.k === K_TEXT) return node.tx ?? "";
  if (node.k === K_ELEMENT) {
    if (isElementNode(node.el) && isElementHidden(node.el)) return "";
    let out = "";
    for (const ch of node.ch ?? []) {
      if (ch !== undefined) out += getTextContent(ch);
    }
    return out;
  }
  if (node.k === K_FRAGMENT || node.k === K_PORTAL) {
    let out = "";
    for (const ch of node.ch ?? []) {
      if (ch !== undefined) out += getTextContent(ch);
    }
    return out;
  }
  if (node.k === K_SUSPENSE) {
    const branch = isSuspenseHidden(node) ? node.fb : node.c;
    return branch !== null && branch !== undefined ? getTextContent(branch) : "";
  }
  if (node.k === K_COMPONENT || node.k === K_CLASS) {
    return node.c !== null && node.c !== undefined ? getTextContent(node.c) : "";
  }
  return "";
}

function childNodesOf(node: RawMountedNode): readonly RawMountedNode[] {
  if (node.k === K_ELEMENT || node.k === K_FRAGMENT || node.k === K_PORTAL) {
    const out: RawMountedNode[] = [];
    for (const ch of node.ch ?? []) {
      if (ch !== undefined) out.push(ch);
    }
    return out;
  }
  if (node.k === K_SUSPENSE) {
    const branch = isSuspenseHidden(node) || node.fb !== null ? node.fb : node.c;
    return branch !== null && branch !== undefined ? [branch] : [];
  }
  if (node.k === K_COMPONENT || node.k === K_CLASS) {
    return node.c !== null && node.c !== undefined ? [node.c] : [];
  }
  return [];
}

function collectHostElements(node: RawMountedNode, out: Element[]): void {
  if (node.k === K_ELEMENT) {
    if (isElementNode(node.el) && !isElementHidden(node.el)) {
      out.push(node.el);
    }
    return;
  }
  if (node.k === K_SUSPENSE) {
    const branch = isSuspenseHidden(node) || node.fb !== null ? node.fb : node.c;
    if (branch !== null && branch !== undefined) collectHostElements(branch, out);
    return;
  }
  for (const child of childNodesOf(node)) {
    collectHostElements(child, out);
  }
}

function matchesSingleSelector(node: RawMountedNode, selector: TestSelector): boolean {
  const kind = selector.$$typeof;
  if (kind === COMPONENT_SELECTOR_TYPE) {
    if (node.k === K_COMPONENT) return node.type === selector.value;
    if (node.k === K_CLASS) return node.ct === selector.value;
    return false;
  }
  if (kind === TEST_NAME_SELECTOR_TYPE) {
    return (
      node.k === K_ELEMENT &&
      isElementNode(node.el) &&
      !isElementHidden(node.el) &&
      node.el.getAttribute("data-testname") === selector.value
    );
  }
  if (kind === ROLE_SELECTOR_TYPE) {
    return (
      node.k === K_ELEMENT &&
      isElementNode(node.el) &&
      !isElementHidden(node.el) &&
      matchesRole(node.el, selector.value as string)
    );
  }
  if (kind === TEXT_SELECTOR_TYPE) {
    const text = selector.value as string;
    if (node.k === K_TEXT) return (node.tx ?? "").includes(text);
    if (node.k !== K_ELEMENT || !isElementNode(node.el) || isElementHidden(node.el)) {
      return false;
    }
    if (!getTextContent(node).includes(text)) return false;
    return !childNodesOf(node).some(
      (child) => child.k !== K_TEXT && getTextContent(child).includes(text),
    );
  }
  if (kind === HAS_PSEUDO_CLASS_SELECTOR_TYPE) {
    const subSelectors = selector.value as readonly TestSelector[];
    return subSelectors.length > 0 && findInSubtree(node, subSelectors).length > 0;
  }
  return false;
}

function findNodeMatches(
  node: RawMountedNode,
  selectors: readonly TestSelector[],
  index: number,
  out: RawMountedNode[],
): void {
  if (node.k === K_ELEMENT && isElementNode(node.el) && isElementHidden(node.el)) {
    return;
  }
  const current = selectors[index];
  if (current === undefined) return;

  if (matchesSingleSelector(node, current)) {
    let nextIndex = index + 1;
    while (nextIndex < selectors.length) {
      const nextSel = selectors[nextIndex];
      if (nextSel === undefined || nextSel.$$typeof !== HAS_PSEUDO_CLASS_SELECTOR_TYPE) break;
      if (!matchesSingleSelector(node, nextSel)) return;
      nextIndex += 1;
    }
    if (nextIndex === selectors.length) {
      out.push(node);
      return;
    }
    for (const child of childNodesOf(node)) {
      findNodeMatches(child, selectors, nextIndex, out);
    }
    return;
  }

  for (const child of childNodesOf(node)) {
    findNodeMatches(child, selectors, index, out);
  }
}

function findInSubtree(node: RawMountedNode, selectors: readonly TestSelector[]): RawMountedNode[] {
  if (selectors.length === 0) return [];
  const out: RawMountedNode[] = [];
  findNodeMatches(node, selectors, 0, out);
  return out;
}

function findNodeByElement(node: RawMountedNode, target: Element): RawMountedNode | null {
  if (node.k === K_ELEMENT && node.el === target) return node;
  for (const child of childNodesOf(node)) {
    const found = findNodeByElement(child, target);
    if (found !== null) return found;
  }
  return null;
}

function isNodeAncestor(ancestor: Node, target: Node): boolean {
  let cur: Node | null = target;
  while (cur !== null) {
    if (cur === ancestor) return true;
    cur = cur.parentNode;
  }
  return false;
}

function resolveSearchRoots(hostRoot: Element | Document): RawMountedNode[] {
  const direct = domRoots.get(hostRoot);
  if (direct !== undefined) {
    const rt = direct.rt() as RawMountedNode | null;
    return rt !== null ? [rt] : [];
  }

  // Check if hostRoot sits inside a registered React container.
  for (const [container, root] of domRoots) {
    if (isNodeAncestor(container, hostRoot)) {
      if (hostRoot.nodeType === 1 && (hostRoot as Element).hasAttribute("data-testname")) {
        const rt = root.rt() as RawMountedNode | null;
        if (rt !== null) {
          const match = findNodeByElement(rt, hostRoot as Element);
          if (match !== null) return [match];
        }
      }
      throw new Error(INVALID_HOST_ROOT_ERROR);
    }
  }

  // Otherwise check if hostRoot contains one or more registered React containers.
  const contained: RawMountedNode[] = [];
  for (const [container, root] of domRoots) {
    if (isNodeAncestor(hostRoot, container)) {
      const rt = root.rt() as RawMountedNode | null;
      if (rt !== null) contained.push(rt);
    }
  }
  if (contained.length > 0) return contained;

  throw new Error(NO_CONTAINER_ERROR);
}

function findMatchedMountedNodes(
  hostRoot: Element | Document,
  selectors: readonly TestSelector[],
): RawMountedNode[] {
  const roots = resolveSearchRoots(hostRoot);
  const matched: RawMountedNode[] = [];
  for (const root of roots) {
    for (const node of findInSubtree(root, selectors)) {
      matched.push(node);
    }
  }
  return matched;
}

export function findAllNodes(
  hostRoot: Element | Document,
  selectors: readonly TestSelector[],
): Element[] {
  const matchedNodes = findMatchedMountedNodes(hostRoot, selectors);
  const elements: Element[] = [];
  const seen = new Set<Element>();
  for (const node of matchedNodes) {
    const hosts: Element[] = [];
    collectHostElements(node, hosts);
    for (const el of hosts) {
      if (!seen.has(el)) {
        seen.add(el);
        elements.push(el);
      }
    }
  }
  return elements;
}

export function getFindAllNodesFailureDescription(
  hostRoot: Element | Document,
  selectors: readonly TestSelector[],
): string | null {
  if (findAllNodes(hostRoot, selectors).length > 0) {
    return null;
  }

  let matchedCount = 0;
  const roots = resolveSearchRoots(hostRoot);
  for (let i = 1; i <= selectors.length; i += 1) {
    const prefix = selectors.slice(0, i);
    const hasMatch = roots.some((root) => findInSubtree(root, prefix).length > 0);
    if (hasMatch) {
      matchedCount = i;
    } else {
      break;
    }
  }

  const matched = selectors.slice(0, matchedCount).map(selectorToString).join(" > ");
  const unmatched = selectors.slice(matchedCount).map(selectorToString).join(" > ");

  if (matchedCount === 0) {
    return `findAllNodes was unable to find a match for:\n  ${unmatched}`;
  }

  return (
    `findAllNodes was able to match part of the selector:\n  ${matched}\n\n` +
    `No matching component was found for:\n  ${unmatched}`
  );
}

function toBoundingRect(rect: {
  readonly x?: number;
  readonly y?: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}): BoundingRect {
  return {
    x: rect.x ?? rect.left,
    y: rect.y ?? rect.top,
    width: rect.width,
    height: rect.height,
  };
}

function rectContains(outer: BoundingRect, inner: BoundingRect): boolean {
  return (
    outer.x <= inner.x &&
    outer.y <= inner.y &&
    outer.x + outer.width >= inner.x + inner.width &&
    outer.y + outer.height >= inner.y + inner.height
  );
}

function tryMergeRects(a: BoundingRect, b: BoundingRect): BoundingRect | null {
  if (rectContains(a, b)) return a;
  if (rectContains(b, a)) return b;

  if (a.y === b.y && a.height === b.height) {
    const aEnd = a.x + a.width;
    const bEnd = b.x + b.width;
    if (a.x <= bEnd && b.x <= aEnd) {
      const x = Math.min(a.x, b.x);
      return { x, y: a.y, width: Math.max(aEnd, bEnd) - x, height: a.height };
    }
  }

  if (a.x === b.x && a.width === b.width) {
    const aEnd = a.y + a.height;
    const bEnd = b.y + b.height;
    if (a.y <= bEnd && b.y <= aEnd) {
      const y = Math.min(a.y, b.y);
      return { x: a.x, y, width: a.width, height: Math.max(aEnd, bEnd) - y };
    }
  }

  return null;
}

function mergeRects(rects: readonly BoundingRect[]): BoundingRect[] {
  const result: BoundingRect[] = [...rects];
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < result.length; i += 1) {
      const a = result[i];
      if (a === undefined) continue;
      for (let j = i + 1; j < result.length; j += 1) {
        const b = result[j];
        if (b === undefined) continue;
        const combined = tryMergeRects(a, b);
        if (combined !== null) {
          result[i] = combined;
          result.splice(j, 1);
          merged = true;
          break;
        }
      }
      if (merged) break;
    }
  }
  return result;
}

export function findBoundingRects(
  hostRoot: Element | Document,
  selectors: readonly TestSelector[],
): BoundingRect[] {
  const elements = findAllNodes(hostRoot, selectors);
  const rects = elements.map((el) => toBoundingRect(el.getBoundingClientRect()));
  return mergeRects(rects);
}

const FOCUSABLE_TAGS = new Set(["input", "select", "textarea", "button", "a"]);

function isFocusable(el: Element): boolean {
  if (isElementHidden(el) || hasHiddenAncestor(el)) return false;
  if (el.hasAttribute("disabled")) return false;
  const tabIndexAttr = el.getAttribute("tabindex");
  if (tabIndexAttr !== null) {
    const parsed = Number.parseInt(tabIndexAttr, 10);
    if (!Number.isNaN(parsed) && parsed >= 0) return true;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === "a") return el.hasAttribute("href");
  if (tag === "input") return (el.getAttribute("type") ?? "").toLowerCase() !== "hidden";
  return FOCUSABLE_TAGS.has(tag);
}

function findFirstFocusable(el: Element): Element | null {
  if (isElementHidden(el)) return null;
  if (isFocusable(el)) return el;
  const children = el.children;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child !== undefined) {
      const found = findFirstFocusable(child);
      if (found !== null) return found;
    }
  }
  return null;
}

export function focusWithin(
  hostRoot: Element | Document,
  selectors: readonly TestSelector[],
): boolean {
  const elements = findAllNodes(hostRoot, selectors);
  for (const el of elements) {
    const target = findFirstFocusable(el);
    if (target !== null) {
      (target as HTMLElement).focus();
      return true;
    }
  }
  return false;
}

export function observeVisibleRects(
  hostRoot: Element | Document,
  selectors: readonly TestSelector[],
  callback: (rects: readonly IntersectionObserverEntryRect[]) => void,
  thresholds?: readonly number[],
): ObserveVisibleRectsResult {
  const doc =
    hostRoot.nodeType === 9
      ? (hostRoot as Document)
      : (hostRoot.ownerDocument ?? globalThis.document);
  const win = doc.defaultView ?? globalThis;
  const ObserverCtor = (win as { readonly IntersectionObserver?: typeof IntersectionObserver })
    .IntersectionObserver;

  if (ObserverCtor === undefined) {
    return { disconnect: () => {} };
  }

  let targets: Element[] = [];
  let disconnected = false;

  const observer = new ObserverCtor(
    (entries: IntersectionObserverEntry[]) => {
      if (disconnected) return;
      const entryByTarget = new Map<Element, IntersectionObserverEntry>();
      for (const entry of entries) {
        entryByTarget.set(entry.target, entry);
      }
      const report: IntersectionObserverEntryRect[] = targets.map((target) => {
        const entry = entryByTarget.get(target);
        if (entry !== undefined) {
          return {
            rect: toBoundingRect(entry.boundingClientRect),
            ratio: entry.intersectionRatio,
          };
        }
        return {
          rect: toBoundingRect(target.getBoundingClientRect()),
          ratio: 0,
        };
      });
      callback(report);
    },
    thresholds !== undefined ? { threshold: [...thresholds] } : undefined,
  );

  const syncTargets = (): void => {
    if (disconnected) return;
    let nextTargets: Element[];
    try {
      nextTargets = findAllNodes(hostRoot, selectors);
    } catch {
      nextTargets = [];
    }
    const nextSet = new Set(nextTargets);
    for (const prev of targets) {
      if (!nextSet.has(prev)) {
        observer.unobserve(prev);
      }
    }
    const prevSet = new Set(targets);
    for (const next of nextTargets) {
      if (!prevSet.has(next)) {
        observer.observe(next);
      }
    }
    targets = nextTargets;
  };

  syncTargets();
  commitListeners.add(syncTargets);

  return {
    disconnect(): void {
      disconnected = true;
      commitListeners.delete(syncTargets);
      observer.disconnect();
    },
  };
}

// Re-export ReconcilerRoot type usage for isolatedDeclarations satisfaction.
export type { ReconcilerRoot };
