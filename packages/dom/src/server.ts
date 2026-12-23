import {
  ACTIVITY_HIDDEN_CONTEXT,
  type ActiveComponentContext,
  type ClassComponentCtor,
  type ComponentFn,
  type Context,
  ERROR_BOUNDARY_SYMBOL,
  type ErrorBoundaryProps,
  type SetStatePartial,
  SuspenseList,
  type VNode,
  getHydrationWrapperMode,
  isContextConsumer,
  isContextProvider,
  isForwardRefType,
  isLazyType,
  isMemoType,
  isThenable,
  isVerifiedVNode,
  mergeStatePartials,
  resolveDefaultProps,
  rootTreePath,
  runWithHookContext,
  use,
} from "@reactant/core";
import {
  type SecurityPolicy,
  type SecuritySink,
  createSecuritySink,
  needsUrlSanitizing,
} from "@reactant/security";
import {
  REACT_FRAGMENT_SYMBOL,
  VNodeFlag,
  acceptsBoolean,
  cssPropertyName,
  isBooleanAttr,
  isInlineEventAttr,
  isSafeAttributeName,
  isSafeTagName,
  isStringBooleanAttr,
  normalizeHtmlAttrName,
} from "@reactant/shared";

export const version: string = "19.0.0";

const VOID_ELEMENTS_RE =
  /^(?:area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/;

const HTML_ESCAPE_RE = /["&'<>]/;

function escapeHtml(raw: string): string {
  if (!HTML_ESCAPE_RE.test(raw)) return raw;
  const len = raw.length;
  let lastIndex = 0;
  let out = "";
  for (let i = 0; i < len; i += 1) {
    let escaped: string;
    switch (raw.charCodeAt(i)) {
      case 34:
        escaped = "&quot;";
        break;
      case 38:
        escaped = "&amp;";
        break;
      case 39:
        escaped = "&#x27;";
        break;
      case 60:
        escaped = "&lt;";
        break;
      case 62:
        escaped = "&gt;";
        break;
      default:
        continue;
    }
    if (lastIndex !== i) {
      out += raw.slice(lastIndex, i);
    }
    out += escaped;
    lastIndex = i + 1;
  }
  if (lastIndex === 0) return raw;
  return lastIndex !== len ? out + raw.slice(lastIndex) : out;
}

const UNITLESS_CSS_PROPS: ReadonlySet<string> = new Set([
  "animationIterationCount",
  "aspectRatio",
  "borderImageOutset",
  "borderImageSlice",
  "borderImageWidth",
  "boxFlex",
  "boxFlexGroup",
  "boxOrdinalGroup",
  "columnCount",
  "columns",
  "flex",
  "flexGrow",
  "flexPositive",
  "flexShrink",
  "flexNegative",
  "flexOrder",
  "gridArea",
  "gridRow",
  "gridRowEnd",
  "gridRowSpan",
  "gridRowStart",
  "gridColumn",
  "gridColumnEnd",
  "gridColumnSpan",
  "gridColumnStart",
  "fontWeight",
  "lineClamp",
  "lineHeight",
  "opacity",
  "order",
  "orphans",
  "scale",
  "tabSize",
  "widows",
  "zIndex",
  "zoom",
  "fillOpacity",
  "floodOpacity",
  "stopOpacity",
  "strokeDasharray",
  "strokeDashoffset",
  "strokeMiterlimit",
  "strokeOpacity",
  "strokeWidth",
]);

function serializeStyle(style: Readonly<Record<string, unknown>>): string {
  let out = "";
  for (const key in style) {
    if (!Object.hasOwn(style, key)) continue;
    const val = style[key];
    if (val === null || val === undefined || typeof val === "boolean" || val === "") continue;
    const isCustom = key.startsWith("--");
    const prop = cssPropertyName(key);
    const str =
      typeof val === "number" && val !== 0 && !isCustom && !UNITLESS_CSS_PROPS.has(key)
        ? `${val}px`
        : String(val);
    out += out.length === 0 ? `${prop}:${str}` : `;${prop}:${str}`;
  }
  return out;
}

export interface ServerRenderOptions {
  readonly securityPolicy?: SecurityPolicy;
  readonly identifierPrefix?: string;
  readonly nonce?: string;
  readonly signal?: AbortSignal;
  readonly hoistHead?: boolean;
  readonly unstable_suspenseThrottle?: number;
  readonly onError?: (error: unknown, errorInfo?: unknown) => string | undefined;
}

export interface NodeWritableLike {
  write(chunk: Uint8Array | string): boolean;
  once?(event: "drain" | "close", listener: () => void): unknown;
  end(): void;
  destroy?(error?: Error): void;
}

export interface PipeableStream {
  pipe<W extends NodeWritableLike>(destination: W): W;
  abort(reason?: unknown): void;
}

export interface RenderToPipeableStreamOptions extends ServerRenderOptions {
  readonly onShellReady?: () => void;
  readonly onShellError?: (error: unknown) => void;
  readonly onAllReady?: () => void;
}

export interface ReactDOMServerReadableStream extends ReadableStream<Uint8Array> {
  readonly allReady: Promise<void>;
}

interface PendingSuspenseBoundary {
  readonly id: number;
  readonly promise: PromiseLike<unknown>;
  readonly children: unknown;
  readonly contextMap: ReadonlyMap<symbol, unknown>;
  readonly treePath: string;
  readonly attempts: number;
  readonly throttle?: number;
  readonly resolvedHtml?: string;
  readonly flushGate?: PromiseLike<unknown>;
}

const MAX_SUSPEND_RETRIES = 1000;

interface SuspenseStreamCollector {
  nextId: number;
  readonly onError: ((error: unknown) => unknown) | undefined;
  readonly pending: PendingSuspenseBoundary[];
  hasFormAction?: boolean;
  readonly resumeMap?: ReadonlyMap<string, number>;
  readonly unresolved?: Map<number, string>;
}

/** State shared by one synchronous render pass. */
interface RenderPass {
  readonly security: SecuritySink;
  readonly collector: SuspenseStreamCollector | null;
  readonly staticMarkup: boolean;
  /** Where hoisted `<title>` / `<meta>` / `<link>` go, or `null` to leave them in place. */
  readonly head: string[] | null;
  /** Depth inside `<svg>` / `<noscript>`, where those tags are not document metadata. */
  noHoist: number;
  selectValue: unknown;
  activeList: ActiveSuspenseList | null;
  actionId: number;
}

const HOISTABLE_TAGS: ReadonlySet<string> = new Set(["title", "meta", "link"]);

function createPass(
  security: SecuritySink,
  collector: SuspenseStreamCollector | null,
  staticMarkup: boolean,
  head: string[] | null,
): RenderPass {
  return {
    security,
    collector,
    staticMarkup,
    head,
    noHoist: 0,
    selectValue: undefined,
    activeList: null,
    actionId: 0,
  };
}

function createServerHookContext(
  treePath: string,
  contextMap: ReadonlyMap<symbol, unknown>,
  scheduleUpdate: () => void,
): ActiveComponentContext {
  return {
    owner: { id: 0, scheduleUpdate },
    treePath,
    hooks: [],
    hookIndex: 0,
    idCounter: 0,
    isServer: true,
    readContext<T>(ctx: Context<T>): T {
      if (contextMap.has(ctx._id)) {
        return contextMap.get(ctx._id) as T;
      }
      return ctx._defaultValue;
    },
    queueEffect(): void {},
  };
}

const EMPTY_SERVER_CONTEXT: ReadonlyMap<symbol, unknown> = new Map();

interface TextCursor {
  prevWasText: boolean;
}

/*
 * Tree paths feed `useId`, so they must follow the client reconciler exactly: a lone child
 * keeps its parent's path, while list, element and fragment children are indexed.
 */
function flattenChildren(input: unknown, out: unknown[]): unknown[] {
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i += 1) flattenChildren(input[i], out);
    return out;
  }
  if (isLazyType(input)) return flattenChildren(input._init(input._payload), out);
  if (isThenable(input)) return flattenChildren(use(input), out);
  // As on the client, data is never a child; passed through, it would recurse forever.
  if (typeof input === "object" && input !== null && !isVerifiedVNode(input)) {
    throw new Error("Objects are not valid as a child: only elements, strings and numbers are.");
  }
  out.push(input);
  return out;
}

function renderText(text: string, pass: RenderPass, cursor?: TextCursor): string {
  // An empty string leaves no node, so it must not count as the previous text.
  if (cursor === undefined || text === "") return escapeHtml(text);
  const separator = !pass.staticMarkup && cursor.prevWasText ? "<!-- -->" : "";
  cursor.prevWasText = true;
  return separator + escapeHtml(text);
}

function renderChild(
  input: unknown,
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  if (typeof input === "string") return renderText(input, pass, cursor);
  if (typeof input === "number" || typeof input === "bigint") {
    return renderText(String(input), pass, cursor);
  }
  if (isVerifiedVNode(input)) {
    // Mirrors the client, which treats an unkeyed fragment here as its children.
    const unkeyedFragment =
      input.type === REACT_FRAGMENT_SYMBOL &&
      input.key === null &&
      (input.flags & VNodeFlag.CompiledBlock) === 0;
    if (unkeyedFragment) {
      const children = input.props["children"];
      if (!isVerifiedVNode(children)) {
        return renderChild(children, pass, contextMap, treePath, cursor);
      }
    }
    return renderVNodeToString(input, pass, contextMap, treePath, cursor);
  }
  if (input === null || input === undefined || typeof input !== "object") return "";
  const flat = flattenChildren(input, []);
  if (flat.length === 1) return renderChild(flat[0], pass, contextMap, treePath, cursor);
  return renderItems(flat, pass, contextMap, treePath, cursor);
}

function renderItems(
  items: readonly unknown[],
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor: TextCursor = { prevWasText: false },
): string {
  let out = "";
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (typeof item === "string") out += renderText(item, pass, cursor);
    else if (typeof item === "number" || typeof item === "bigint") {
      out += renderText(String(item), pass, cursor);
    } else if (isVerifiedVNode(item)) {
      out += renderVNodeToString(item, pass, contextMap, `${treePath}.${i}`, cursor);
    }
  }
  return out;
}

function renderList(
  input: unknown,
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  return renderItems(flattenChildren(input, []), pass, contextMap, treePath, cursor);
}

/** `<style>` and `<script>` are raw text: escaping entities corrupts them. */
function escapeRawText(tag: "style" | "script", text: string): string {
  // Break up the tag name so the content can neither close nor reopen the element.
  return tag === "script"
    ? text.replace(/(<\/?)(s)(?=cript)/gi, (_, open, s) => `${open}\\u00${s === "s" ? "73" : "53"}`)
    : text.replace(/(<\/?)(s)(?=tyle)/gi, (_, open, s) => `${open}\\${s === "s" ? "73" : "53"} `);
}

function isUnwritable(value: unknown): boolean {
  return typeof value === "boolean" || typeof value === "function" || typeof value === "symbol";
}

/** React writes these attributes of an `<input>` after all others, in this order. */
function inputAttributeOrder(props: VNode["props"]): VNode["props"] {
  const { name, formAction, formEncType, formMethod, formTarget, ...others } = props;
  const { checked, defaultChecked, value, defaultValue, ...rest } = others;
  const last = { name, formAction, formEncType, formMethod, formTarget };
  return { ...rest, ...last, checked, defaultChecked, value, defaultValue };
}

function renderAttributes(tag: string, props: VNode["props"], pass: RenderPass): string {
  let out = "";
  for (const rawKey in props) {
    if (
      rawKey === "children" ||
      rawKey === "key" ||
      rawKey === "ref" ||
      rawKey === "dangerouslySetInnerHTML" ||
      rawKey === "suppressHydrationWarning" ||
      rawKey === "suppressContentEditableWarning"
    ) {
      continue;
    }

    const val = props[rawKey];
    if (rawKey === "className") {
      if (val !== null && val !== undefined && !isUnwritable(val)) {
        out += ` class="${escapeHtml(String(val))}"`;
      }
      continue;
    }

    if (!Object.hasOwn(props, rawKey)) continue;
    if (isInlineEventAttr(rawKey)) continue;

    const safeKey = pass.security.validatePropKey(rawKey);
    if (safeKey === null) continue;

    if (rawKey === "style" && typeof val === "object" && val !== null) {
      const css = serializeStyle(val as Readonly<Record<string, unknown>>);
      if (css.length > 0) out += ` style="${escapeHtml(css)}"`;
      continue;
    }

    if (val === null || val === undefined) continue;
    const valType = typeof val;
    if (
      valType === "function" ||
      valType === "symbol" ||
      (valType === "object" && tag.includes("-"))
    ) {
      continue;
    }

    // A textarea's value is its content, and a select's is carried by its options.
    if (
      (safeKey === "value" || safeKey === "defaultValue") &&
      (tag === "select" || tag === "textarea")
    ) {
      continue;
    }

    // A controlled prop wins over its default, and each attribute is written once.
    if (safeKey === "defaultChecked") {
      if (val && props["checked"] === undefined) out += ' checked=""';
      continue;
    }

    if (safeKey === "defaultValue" && tag === "input") {
      if ((props["value"] ?? null) === null) out += ` value="${escapeHtml(String(val))}"`;
      continue;
    }

    const attrName = normalizeHtmlAttrName(safeKey);
    if (!isSafeAttributeName(attrName)) continue;
    if (isStringBooleanAttr(attrName)) {
      out += ` ${attrName}="${escapeHtml(String(val))}"`;
      continue;
    }

    if (typeof val === "boolean" && !acceptsBoolean(attrName, tag)) continue;
    if (val === false) continue;

    const boolean = isBooleanAttr(attrName);
    if (boolean && !val) continue;
    if (boolean || val === true) {
      out += ` ${attrName}=""`;
      continue;
    }

    if (needsUrlSanitizing(safeKey, val, tag)) {
      out += ` ${attrName}="${escapeHtml(pass.security.sanitizeUrl(val, safeKey))}"`;
      continue;
    }

    if (rawKey === "selected" && tag === "option" && pass.selectValue !== undefined) continue;

    out += ` ${attrName}="${escapeHtml(String(val))}"`;
  }

  if (tag === "option" && pass.selectValue !== undefined) {
    const rawChild = props["children"];
    const optVal =
      props["value"] !== undefined
        ? String(props["value"])
        : typeof rawChild === "string" ||
            typeof rawChild === "number" ||
            typeof rawChild === "bigint"
          ? String(rawChild)
          : "";
    const selected = pass.selectValue;
    const isSelected = Array.isArray(selected)
      ? selected.some((v) => String(v) === optVal)
      : String(selected) === optVal;
    if (isSelected) out += ' selected=""';
  }

  return out;
}

/** The markup between the open and close tags, or `null` when there is none. */
function renderElementContent(
  tag: string,
  props: VNode["props"],
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
): string | null {
  const html = props["dangerouslySetInnerHTML"];
  if (html !== null && html !== undefined) {
    if (props["children"] !== null && props["children"] !== undefined) {
      throw new Error("Can only set one of `children` or `props.dangerouslySetInnerHTML`.");
    }
    const inner = (html as { readonly __html?: unknown }).__html;
    const raw = typeof inner === "string" ? inner : "";
    return tag === "style" ? escapeRawText(tag, raw) : pass.security.sanitizeHtml(raw);
  }

  const children = props["children"];
  if (tag === "textarea") {
    const value = props["value"] ?? props["defaultValue"] ?? children;
    if (value === null || value === undefined) return null;
    const text = String(value);
    // The HTML parser drops one leading newline, so add one for it to drop.
    return escapeHtml(text.startsWith("\n") ? `\n${text}` : text);
  }
  if (children === null || children === undefined || typeof children === "boolean") return null;

  if (tag === "style" || tag === "script") {
    const parts = flattenChildren(children, []).filter(
      (part) => typeof part === "string" || typeof part === "number" || typeof part === "bigint",
    );
    return escapeRawText(tag, parts.join(""));
  }

  if (typeof children === "string") return escapeHtml(children);
  if (typeof children === "number" || typeof children === "bigint") return String(children);
  return renderList(children, pass, contextMap, treePath);
}

interface ServerFormAction {
  readonly action?: string;
  readonly name?: string;
  readonly method?: string;
  readonly encType?: string;
  readonly target?: string;
  readonly data?: FormData;
}

function resolveFormAction(fn: unknown, pass: RenderPass): ServerFormAction | null {
  if (typeof fn !== "function") return null;
  const getAction = (fn as { readonly $$FORM_ACTION?: (prefix: string) => ServerFormAction })
    .$$FORM_ACTION;
  if (typeof getAction !== "function") return null;
  pass.actionId += 1;
  return getAction.call(fn, `$ACTION_${pass.actionId}:`) ?? null;
}

function renderHiddenActionFields(data: FormData | undefined): string {
  if (data === undefined) return "";
  let out = "";
  data.forEach((value, key) => {
    if (typeof value === "string") {
      out += `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}"/>`;
    }
  });
  return out;
}

function renderElement(
  vnode: VNode,
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  const tag = vnode.type as string;
  if (!isSafeTagName(tag)) throw new Error(`Invalid tag: ${tag}`);
  let props = vnode.props;
  if (getHydrationWrapperMode(props) !== undefined) {
    return renderChild(props["children"], pass, contextMap, treePath, cursor);
  }
  const hoisted =
    pass.head !== null &&
    pass.noHoist === 0 &&
    HOISTABLE_TAGS.has(tag) &&
    props["itemProp"] === undefined;
  // A hoisted tag leaves no markup behind, so the surrounding text stays adjacent.
  if (!hoisted && cursor !== undefined) cursor.prevWasText = false;

  let formPrefix = "";
  let actionSuffix = "";
  if (tag === "form") {
    const fa = resolveFormAction(props["action"], pass);
    if (fa !== null) {
      props = {
        ...props,
        ...(fa.action !== undefined ? { action: fa.action } : {}),
        method: props["method"] ?? fa.method,
        encType: props["encType"] ?? fa.encType,
        target: props["target"] ?? fa.target,
      };
      formPrefix =
        (fa.name ? `<input type="hidden" name="${escapeHtml(fa.name)}"/>` : "") +
        renderHiddenActionFields(fa.data);
    } else if (typeof props["action"] === "function" && pass.collector !== null) {
      pass.collector.hasFormAction = true;
    }
  } else if (tag === "button" || tag === "input") {
    const fa = resolveFormAction(props["formAction"], pass);
    if (fa !== null) {
      props = {
        ...props,
        ...(fa.action !== undefined ? { formAction: fa.action } : {}),
        formMethod: props["formMethod"] ?? fa.method,
        formEncType: props["formEncType"] ?? fa.encType,
        formTarget: props["formTarget"] ?? fa.target,
        name: props["name"] ?? fa.name,
      };
      actionSuffix = renderHiddenActionFields(fa.data);
    } else if (typeof props["formAction"] === "function" && pass.collector !== null) {
      pass.collector.hasFormAction = true;
    }
  }

  const open = `<${tag}${renderAttributes(tag, tag === "input" ? inputAttributeOrder(props) : props, pass)}`;
  const previousSelect = pass.selectValue;
  const blocksHoist = tag === "svg" || tag === "noscript";
  if (tag === "select") {
    pass.selectValue = props["value"] ?? props["defaultValue"] ?? previousSelect;
  }
  if (blocksHoist) pass.noHoist += 1;
  let content: string | null;
  try {
    content = renderElementContent(tag, props, pass, contextMap, treePath);
  } finally {
    pass.selectValue = previousSelect;
    if (blocksHoist) pass.noHoist -= 1;
  }

  const inner = formPrefix !== "" ? formPrefix + (content ?? "") : content;
  const markup =
    inner === null && VOID_ELEMENTS_RE.test(tag)
      ? `${open}/>${actionSuffix}`
      : `${open}>${inner ?? ""}</${tag}>${actionSuffix}`;
  if (!hoisted) return markup;
  pass.head?.push(markup);
  return "";
}

/** Runs `render`, discarding anything it hoisted if it throws. */
function attempt(pass: RenderPass, render: () => string): string {
  const mark = pass.head?.length ?? 0;
  try {
    return render();
  } catch (err) {
    if (pass.head !== null) pass.head.length = mark;
    throw err;
  }
}

interface SuspenseListEntry {
  readonly vnode: VNode;
  readonly contextMap: ReadonlyMap<symbol, unknown>;
  readonly treePath: string;
  readonly html: string;
  readonly thrown: unknown;
  readonly suspended: boolean;
  readonly hasError: boolean;
}

interface ActiveSuspenseList {
  readonly entries: SuspenseListEntry[];
}

const SUSPENSE_RENDER_TO_STRING_MSG =
  'The server used "renderToString" which does not support Suspense. If you intended for this Suspense boundary to render the fallback content on the server consider throwing an Error somewhere within the Suspense boundary. If you intended to have the server wait for the suspended component please switch to "renderToPipeableStream" which supports Suspense on the server';

function readThrottle(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function renderSuspense(
  vnode: VNode,
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  const children = vnode.props["children"];
  // The markers delimit the boundary for streaming swaps and hydration, as React does.
  const [open, close] = pass.staticMarkup ? ["", ""] : ["<!--$-->", "<!--/$-->"];
  if (cursor !== undefined) cursor.prevWasText = false;

  if (pass.activeList !== null && pass.collector !== null) {
    let html = "";
    let thrown: unknown;
    let suspended = false;
    let hasError = false;
    try {
      html = attempt(pass, () => renderChild(children, pass, contextMap, `${treePath}.s`));
    } catch (err) {
      if (isThenable(err)) {
        suspended = true;
        thrown = err;
      } else {
        hasError = true;
        pass.collector.onError?.(err);
      }
    }
    const idx = pass.activeList.entries.length;
    pass.activeList.entries.push({
      vnode,
      contextMap,
      treePath,
      html,
      thrown,
      suspended,
      hasError,
    });
    return `\0SL:${idx}\0`;
  }

  const resumeId = pass.collector?.resumeMap?.get(treePath);
  const throttle = readThrottle(vnode.props["unstable_throttle"]);
  try {
    const content = attempt(pass, () =>
      renderChild(children, pass, contextMap, `${treePath}.s`, cursor),
    );
    if (cursor !== undefined) cursor.prevWasText = false;
    if (resumeId !== undefined && pass.collector !== null) {
      pass.collector.pending.push({
        id: resumeId,
        promise: Promise.resolve(),
        children,
        contextMap,
        treePath: `${treePath}.s`,
        attempts: 0,
        resolvedHtml: content,
        ...(throttle !== undefined ? { throttle } : {}),
      });
    }
    return `${open}${content}${close}`;
  } catch (thrown) {
    // As in React, a boundary whose content throws ships its fallback and the client retries.
    const suspended = isThenable(thrown);
    if (!suspended) pass.collector?.onError?.(thrown);
    if (cursor !== undefined) cursor.prevWasText = false;
    const fallback = renderChild(vnode.props["fallback"], pass, contextMap, `${treePath}.sf`);
    if (suspended && pass.collector !== null) {
      const id = resumeId ?? pass.collector.nextId++;
      pass.collector.unresolved?.set(id, treePath);
      pass.collector.pending.push({
        id,
        promise: thrown,
        children,
        contextMap,
        treePath: `${treePath}.s`,
        attempts: 0,
        ...(throttle !== undefined ? { throttle } : {}),
      });
      return `<!--$?--><template id="B:${id}"></template>${fallback}<!--/$-->`;
    }
    if (suspended && !pass.staticMarkup) {
      return `<!--$!--><template data-msg="${escapeHtml(SUSPENSE_RENDER_TO_STRING_MSG)}"></template>${fallback}<!--/$-->`;
    }
    return pass.staticMarkup ? fallback : `<!--$!--><template></template>${fallback}<!--/$-->`;
  }
}

function flattenSuspenseListChildren(node: unknown, out: unknown[]): void {
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      flattenSuspenseListChildren(node[i], out);
    }
    return;
  }
  if (
    isVerifiedVNode(node) &&
    (node.flags & VNodeFlag.Fragment) !== 0 &&
    node.type !== ERROR_BOUNDARY_SYMBOL
  ) {
    flattenSuspenseListChildren(node.props["children"], out);
    return;
  }
  if (node !== null && node !== undefined && typeof node !== "boolean") {
    out.push(node);
  }
}

function renderSuspenseListBody(
  children: unknown,
  bodyOrder: "forwards" | "backwards" | "legacy-backwards",
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
): string {
  if (bodyOrder === "forwards") {
    return renderChild(children, pass, contextMap, `${treePath}.sl`);
  }
  const items: unknown[] = [];
  flattenSuspenseListChildren(children, items);
  const len = items.length;
  if (len === 0) return "";
  const outputs: string[] = new Array<string>(len);
  if (bodyOrder === "legacy-backwards") {
    for (let i = len - 1; i >= 0; i -= 1) {
      outputs[i] = renderChild(items[i], pass, contextMap, `${treePath}.sl${i}`);
    }
  } else {
    for (let i = 0; i < len; i += 1) {
      outputs[len - 1 - i] = renderChild(items[i], pass, contextMap, `${treePath}.sl${i}`);
    }
  }
  return outputs.join("");
}

function renderSuspenseList(
  vnode: VNode,
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  const children = vnode.props["children"];
  const rawOrder = vnode.props["revealOrder"];
  const bodyOrder =
    rawOrder === "unstable_legacy-backwards"
      ? "legacy-backwards"
      : rawOrder === "backwards"
        ? "backwards"
        : "forwards";
  if (pass.collector === null) {
    return renderSuspenseListBody(children, bodyOrder, pass, contextMap, treePath);
  }
  if (cursor !== undefined) cursor.prevWasText = false;
  const revealOrder =
    rawOrder === "together" || rawOrder === "independent" || rawOrder === "backwards"
      ? rawOrder
      : "forwards";

  if (pass.activeList !== null) {
    return renderSuspenseListBody(children, bodyOrder, pass, contextMap, treePath);
  }

  const activeList: ActiveSuspenseList = { entries: [] };
  pass.activeList = activeList;
  let bodyHtml: string;
  try {
    bodyHtml = renderSuspenseListBody(children, bodyOrder, pass, contextMap, treePath);
  } finally {
    pass.activeList = null;
  }

  const entries = activeList.entries;
  const len = entries.length;
  if (len === 0) return bodyHtml;

  const allSuspended: PromiseLike<unknown>[] = [];
  if (revealOrder === "together") {
    for (let i = 0; i < len; i += 1) {
      const entry = entries[i] as SuspenseListEntry;
      if (entry.suspended) allSuspended.push(entry.thrown as PromiseLike<unknown>);
    }
  }

  const priorSuspended: PromiseLike<unknown>[] = [];
  let seenSuspended = false;
  const replacements: string[] = new Array<string>(len);

  for (let i = 0; i < len; i += 1) {
    const entry = entries[i] as SuspenseListEntry;
    const sv = entry.vnode;
    const showFallback =
      entry.suspended ||
      entry.hasError ||
      (revealOrder === "together" && allSuspended.length > 0) ||
      (revealOrder !== "independent" && seenSuspended);
    if (entry.suspended) seenSuspended = true;

    if (!showFallback) {
      if (revealOrder === "together") {
        renderChild(sv.props["fallback"], pass, entry.contextMap, `${entry.treePath}.sf`);
      }
      replacements[i] = `<!--$-->${entry.html}<!--/$-->`;
      continue;
    }

    const fallback = renderChild(
      sv.props["fallback"],
      pass,
      entry.contextMap,
      `${entry.treePath}.sf`,
    );

    if (entry.hasError) {
      replacements[i] = `<!--$!--><template></template>${fallback}<!--/$-->`;
      continue;
    }

    const id = pass.collector.nextId++;
    const ownPromise = entry.suspended ? (entry.thrown as PromiseLike<unknown>) : Promise.resolve();
    const throttle = entry.suspended ? readThrottle(sv.props["unstable_throttle"]) : undefined;
    const gate =
      revealOrder === "together"
        ? allSuspended.length > 0
          ? Promise.all(allSuspended)
          : ownPromise
        : revealOrder !== "independent" && priorSuspended.length > 0
          ? Promise.all(entry.suspended ? [...priorSuspended, ownPromise] : [...priorSuspended])
          : ownPromise;
    if (entry.suspended) priorSuspended.push(ownPromise);
    pass.collector.pending.push({
      id,
      promise: ownPromise,
      children: sv.props["children"],
      contextMap: entry.contextMap,
      treePath: `${entry.treePath}.s`,
      attempts: 0,
      ...(throttle !== undefined ? { throttle } : {}),
      ...(entry.suspended ? {} : { resolvedHtml: entry.html }),
      ...(gate !== ownPromise || !entry.suspended ? { flushGate: gate } : {}),
    });
    replacements[i] = `<!--$?--><template id="B:${id}"></template>${fallback}<!--/$-->`;
  }

  return bodyHtml.replace(/\0SL:(\d+)\0/g, (_match, rawIdx: string) => {
    const idx = Number(rawIdx);
    return replacements[idx] ?? "";
  });
}

const MAX_SERVER_RENDER_PASSES = 50;

function renderComponent(
  vnode: VNode,
  type: VNode["type"],
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  let curVnode = vnode;
  let curType = type;
  let curPath = treePath;
  for (;;) {
    if (isContextProvider(curType)) {
      if (
        curType._context._id === ACTIVITY_HIDDEN_CONTEXT._id &&
        curVnode.props["value"] === true
      ) {
        return "";
      }
      const nextMap = new Map(contextMap);
      nextMap.set(curType._context._id, curVnode.props["value"]);
      const inner = renderChild(curVnode.props["children"], pass, nextMap, `${curPath}.p`, cursor);
      if (curType._context._id === ACTIVITY_HIDDEN_CONTEXT._id && !pass.staticMarkup) {
        if (cursor !== undefined) cursor.prevWasText = false;
        return `<!--&-->${inner}<!--/&-->`;
      }
      return inner;
    }
    if (isContextConsumer(curType)) {
      const context = curType._consumerContext;
      const value = contextMap.has(context._id)
        ? contextMap.get(context._id)
        : context._defaultValue;
      const render = curVnode.props["children"] as (value: unknown) => unknown;
      return renderChild(render(value), pass, contextMap, `${curPath}.cn`, cursor);
    }
    if (isMemoType(curType)) {
      curType = curType.type;
      continue;
    }

    const activeType = curType;
    const curProps = curVnode.props;
    let fn: () => unknown;
    if (isForwardRefType(activeType)) fn = () => activeType.render(curProps, curVnode.ref);
    else if (typeof activeType === "function") fn = () => (activeType as ComponentFn)(curProps);
    else return "";

    let updated = false;
    const hooks = createServerHookContext(curPath, contextMap, () => {
      updated = true;
    });
    let output: unknown;
    // A `setState` during render re-runs the component, as it does on the client.
    for (let passes = 0; passes === 0 || updated; passes += 1) {
      if (passes >= MAX_SERVER_RENDER_PASSES)
        throw new Error(
          "Too many re-renders. React limits the number of renders to prevent an infinite loop.",
        );
      updated = false;
      output = runWithHookContext(hooks, fn);
    }
    // A returned error boundary takes the component's own place in the tree.
    const isBoundary = isVerifiedVNode(output) && output.type === ERROR_BOUNDARY_SYMBOL;
    const nextPath = isBoundary ? curPath : `${curPath}.0`;
    if (
      isVerifiedVNode(output) &&
      (output.flags & VNodeFlag.FunctionComponent) !== 0 &&
      output.type !== SuspenseList
    ) {
      curVnode = output;
      curType = output.type;
      curPath = nextPath;
      continue;
    }
    return renderChild(output, pass, contextMap, nextPath, cursor);
  }
}

function renderClass(
  vnode: VNode,
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  const Ctor = vnode.type as ClassComponentCtor;
  const ctxType = Ctor.contextType;
  const ctxVal =
    ctxType !== undefined
      ? contextMap.has(ctxType._id)
        ? contextMap.get(ctxType._id)
        : ctxType._defaultValue
      : undefined;
  const props = resolveDefaultProps(Ctor, vnode.props);
  const inst = new Ctor(props, ctxVal);
  if (ctxVal !== undefined && inst.context === undefined) {
    inst.context = ctxVal;
  }
  const queue: SetStatePartial[] = [];
  inst._updater = {
    enqueueSetState(_instance, partial): void {
      queue.push(partial);
    },
    enqueueForceUpdate(): void {},
  };
  const derive = Ctor.getDerivedStateFromProps;
  if (typeof derive === "function") {
    const derived = derive(props, inst.state);
    if (derived !== null) inst.state = Object.assign({}, inst.state, derived);
  } else {
    inst.UNSAFE_componentWillMount?.();
    inst.state = mergeStatePartials(inst.state, queue, props);
  }
  try {
    return attempt(pass, () =>
      renderChild(inst.render(), pass, contextMap, `${treePath}.c`, cursor),
    );
  } catch (err) {
    const gds = Ctor.getDerivedStateFromError;
    if (isThenable(err) || pass.collector !== null || typeof gds !== "function") throw err;
    const derived = gds(err);
    if (derived !== null) inst.state = Object.assign({}, inst.state, derived);
    return renderChild(inst.render(), pass, contextMap, `${treePath}.cfb`, cursor);
  }
}

function renderVNodeToString(
  vnode: VNode,
  pass: RenderPass,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  cursor?: TextCursor,
): string {
  const flags = vnode.flags;
  if ((flags & VNodeFlag.Element) !== 0) {
    return renderElement(vnode, pass, contextMap, treePath, cursor);
  }

  if ((flags & VNodeFlag.Fragment) !== 0) {
    if (vnode.type !== ERROR_BOUNDARY_SYMBOL) {
      return renderList(vnode.props["children"], pass, contextMap, treePath, cursor);
    }
    const boundary = vnode.props as ErrorBoundaryProps;
    try {
      return attempt(pass, () =>
        renderChild(boundary.children, pass, contextMap, `${treePath}.eb`, cursor),
      );
    } catch (err) {
      if (isThenable(err)) throw err;
      boundary.onError?.(err);
      const fallback =
        typeof boundary.fallback === "function" ? boundary.fallback(err) : boundary.fallback;
      return renderChild(fallback, pass, contextMap, `${treePath}.fb`, cursor);
    }
  }

  if ((flags & VNodeFlag.Suspense) !== 0) {
    if (vnode.props["_a"] === true) {
      return renderChild(vnode.props["children"], pass, contextMap, `${treePath}.s`, cursor);
    }
    return renderSuspense(vnode, pass, contextMap, treePath, cursor);
  }
  if ((flags & VNodeFlag.ClassComponent) !== 0) {
    return renderClass(vnode, pass, contextMap, treePath, cursor);
  }
  if ((flags & VNodeFlag.FunctionComponent) !== 0) {
    if (vnode.type === SuspenseList) {
      return renderSuspenseList(vnode, pass, contextMap, treePath, cursor);
    }
    return renderComponent(vnode, vnode.type, pass, contextMap, treePath, cursor);
  }
  if ((flags & VNodeFlag.Portal) !== 0) {
    throw new Error(
      "Portals are not currently supported by the server renderer. Render them conditionally so that they only appear on the client render.",
    );
  }
  if ((flags & VNodeFlag.CompiledBlock) === 0) {
    const got = vnode.type === null ? "null" : typeof vnode.type;
    throw new Error(`Element type is invalid: got ${got}.`);
  }
  // Compiled blocks clone live DOM templates; rendering nothing here would blank the page.
  throw new Error("Compiled blocks cannot be server rendered. Compile without `optimize` for SSR.");
}

function renderRootToString(
  element: unknown,
  options: ServerRenderOptions,
  staticMarkup: boolean,
  head: string[] | null = null,
): string {
  const pass = createPass(createSecuritySink(options.securityPolicy), null, staticMarkup, head);
  try {
    return renderChild(element, pass, EMPTY_SERVER_CONTEXT, rootTreePath(options));
  } catch (err) {
    if (isThenable(err)) {
      throw new Error(
        "A component suspended while responding to synchronous input. " +
          "This will cause the UI to be replaced with a loading indicator. " +
          "To fix, updates that suspend should be wrapped with startTransition.",
      );
    }
    throw err;
  }
}

export function renderToString(element: unknown, options: ServerRenderOptions = {}): string {
  return renderRootToString(element, options, false);
}

export function renderToStaticMarkup(element: unknown, options: ServerRenderOptions = {}): string {
  return renderRootToString(element, options, true);
}

// Removes the fallback up to this boundary's own closing marker (nested ones are counted),
// then moves the streamed content into its place. Coalesces pending reveals onto one timer,
// waits for boundary stylesheets when passed, and tracks nested template reveal times (`$RM`).
const STREAM_SWAP_RUNTIME =
  'var $RG=300,$RT=typeof performance!="undefined"?performance.now():0,$RM={},$RQ=[],$RX=0,$RD=0;function $RF(){$RX=0;var n=Math.max(typeof performance!="undefined"?performance.now():0,$RD),x=1/0,i=0,j=0,e;while(i<$RQ.length){e=$RQ[i++];if(e[0]<=n)e[1](n);else{if(e[0]<x)x=e[0];$RQ[j++]=e}}$RQ.length=j;if(x<1/0){$RD=x;$RX=setTimeout($RF,x-n)}}function $RS(d,n){if($RX){if(d>=$RD)return;clearTimeout($RX)}$RD=d;$RX=setTimeout($RF,d-n)}function $RC(b,s,m,g){var d=document,h=Array.isArray(m),w=typeof(h?g:m)=="number"?(h?g:m):$RG,r=function(u){var t=d.getElementById(b),c=d.getElementById(s),p,k=0,q,i,x;if(!t||!c)return;delete $RM[b];if(c.querySelectorAll){q=c.querySelectorAll(\'template[id^="B:"]\');for(i=0;i<q.length;i++)$RM[q[i].id]=u}p=t.parentNode;while(x=t.nextSibling){if(x.nodeType==8){if(x.data=="/$"){if(!k)break;k--}else if(x.data.charAt(0)=="$")k++}p.removeChild(x)}while(x=c.firstChild)p.insertBefore(x,t);t.remove();c.remove()},go=function(base){var n=typeof performance!="undefined"?performance.now():0;if(w>0){var a=base+w;if(a>n){$RQ.push([a,r]);$RS(a,n);return}}r(n)};if(h&&m.length){var c=d.getElementById(s),ls=c&&c.querySelectorAll?c.querySelectorAll(\'link[rel="stylesheet"]\'):[],rem=ls.length,i,el,done=function(){if(--rem<=0)go(typeof performance!="undefined"?performance.now():0)};if(rem){for(i=0;i<ls.length;i++){el=ls[i];el.onload=el.onerror=done;if(d.head)d.head.appendChild(el)}return}}go($RM[b]!==undefined?$RM[b]:$RT)}';

const FORM_REPLAY_RUNTIME =
  '(function(d){if(d.$rfl)return;var q=d.$rfq=[];d.$rfl=function(e){var f=e.target,s=e.submitter;if(f&&f.tagName=="FORM"&&(!s||!s.getAttribute("formaction"))&&!f.getAttribute("action")){e.preventDefault();q.push([f,s||null])}};d.addEventListener("submit",d.$rfl,true);d.$rfr=function(c){if(d.$rfl){d.removeEventListener("submit",d.$rfl,true);d.$rfl=0}for(var i=0,E=(d.defaultView&&d.defaultView.Event)||Event;i<q.length;){var x=q[i];if(c.contains(x[0])){q.splice(i,1);var e=new E("submit",{bubbles:true,cancelable:true});Object.defineProperty(e,"submitter",{value:x[1],configurable:true});x[0].dispatchEvent(e)}else i++}}})(document)';

function extractBoundaryStylesheets(html: string): string[][] {
  const sheets: string[][] = [];
  const re = /<link\b[^>]*\brel="stylesheet"[^>]*>/g;
  for (const match of html.matchAll(re)) {
    const tag = match[0];
    if (!/\bprecedence="/.test(tag)) continue;
    const href = /\bhref="([^"]+)"/.exec(tag)?.[1];
    if (href !== undefined) sheets.push([href]);
  }
  return sheets;
}

export interface ServerRenderWithHeadResult {
  readonly html: string;
  readonly head: string;
}

export interface PostponedState {
  readonly throttle?: number;
  readonly boundaries: Readonly<Record<string, string>>;
}

export interface NodeReadableLike {
  on(event: "data", listener: (chunk: Uint8Array) => void): this;
  on(event: "end", listener: () => void): this;
  on(event: "error", listener: (error: Error) => void): this;
}

export interface PrerenderNodeStreamResult {
  readonly prelude: NodeReadableLike;
  readonly postponed: PostponedState | null;
}

interface InternalStreamOptions extends ServerRenderOptions {
  readonly resumeMap?: ReadonlyMap<string, number>;
  readonly unresolved?: Map<number, string>;
  readonly skipShell?: boolean;
}

/**
 * Web Streams streaming SSR (`renderToReadableStream`) with out-of-order Suspense streaming
 * and optional React 19 document metadata hoisting (`hoistHead: true`).
 * Streams the shell immediately and flushes `<div hidden id="S:N">...</div><script>$RC(...)</script>`
 * chunks as suspended Promises resolve.
 */
export function renderToReadableStream(
  element: unknown,
  options: ServerRenderOptions = {},
): Promise<ReactDOMServerReadableStream> {
  return renderToReadableStreamInternal(element, options);
}

function renderToReadableStreamInternal(
  element: unknown,
  options: InternalStreamOptions = {},
): Promise<ReactDOMServerReadableStream> {
  if (options.signal?.aborted) {
    return Promise.reject(options.signal.reason ?? new Error("aborted"));
  }

  const security = createSecuritySink(options.securityPolicy);
  const collector: SuspenseStreamCollector = {
    nextId: 0,
    pending: [],
    onError: options.onError,
    ...(options.resumeMap !== undefined ? { resumeMap: options.resumeMap } : {}),
    ...(options.unresolved !== undefined ? { unresolved: options.unresolved } : {}),
  };
  const nonceAttr = options.nonce ? ` nonce="${escapeHtml(options.nonce)}"` : "";
  const throttle =
    typeof options.unstable_suspenseThrottle === "number" &&
    Number.isFinite(options.unstable_suspenseThrottle) &&
    options.unstable_suspenseThrottle >= 0
      ? options.unstable_suspenseThrottle
      : undefined;
  let emittedThrottle = false;

  const head: string[] | null = options.hoistHead === true ? [] : null;
  let shellHtml: string;
  try {
    const pass = createPass(security, collector, false, head);
    shellHtml = renderChild(element, pass, EMPTY_SERVER_CONTEXT, rootTreePath(options));
  } catch (err) {
    const digest = options.onError?.(err);
    if (digest === undefined) return Promise.reject(err);
    shellHtml = `<!--${escapeHtml(digest)}-->`;
    if (head !== null) head.length = 0;
  }

  const encoder = new TextEncoder();
  let resolveAllReady: () => void = () => {};
  const allReady = new Promise<void>((resolve) => {
    resolveAllReady = resolve;
  });

  let closed = false;
  let stopWatchingAbort: () => void = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller): void {
      if (options.skipShell !== true) {
        if (head !== null && head.length > 0) controller.enqueue(encoder.encode(head.join("")));
        controller.enqueue(encoder.encode(shellHtml));
        if (collector.hasFormAction === true) {
          controller.enqueue(encoder.encode(`<script${nonceAttr}>${FORM_REPLAY_RUNTIME}</script>`));
        }
      }

      const close = (): void => {
        closed = true;
        stopWatchingAbort();
        controller.close();
        resolveAllReady();
      };

      if (collector.pending.length === 0) {
        close();
        return;
      }

      if (options.skipShell !== true) {
        controller.enqueue(encoder.encode(`<script${nonceAttr}>${STREAM_SWAP_RUNTIME}</script>`));
      }

      let activeCount = 0;

      const finishIfDone = (): void => {
        if (!closed && activeCount === 0) close();
      };

      // Pending promises may never settle, so abort has to end the stream itself.
      const onAbort = (): void => {
        options.onError?.(options.signal?.reason);
        close();
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });
      stopWatchingAbort = () => options.signal?.removeEventListener("abort", onAbort);

      const scheduleBoundary = (boundary: PendingSuspenseBoundary): void => {
        activeCount += 1;
        const onSettled = (): void => {
          if (closed) return;
          const nestedCollector: SuspenseStreamCollector = {
            nextId: collector.nextId,
            pending: [],
            onError: collector.onError,
            ...(collector.unresolved !== undefined ? { unresolved: collector.unresolved } : {}),
          };
          try {
            const resolvedHtml =
              boundary.resolvedHtml ??
              renderChild(
                boundary.children,
                createPass(security, nestedCollector, false, null),
                boundary.contextMap,
                boundary.treePath,
              );
            collector.nextId = nestedCollector.nextId;
            collector.unresolved?.delete(boundary.id);
            const throttlePrefix =
              throttle !== undefined && throttle !== 300 && !emittedThrottle
                ? `$RG=${throttle};`
                : "";
            if (throttlePrefix !== "") emittedThrottle = true;
            const sheets = extractBoundaryStylesheets(resolvedHtml);
            const sheetsArg = sheets.length > 0 ? `,${JSON.stringify(sheets)}` : "";
            const throttleArg = boundary.throttle !== undefined ? `,${boundary.throttle}` : "";
            const chunk = `<div hidden id="S:${boundary.id}">${resolvedHtml}</div><script${nonceAttr}>${throttlePrefix}$RC("B:${boundary.id}","S:${boundary.id}"${sheetsArg}${throttleArg})</script>`;
            if (boundary.flushGate !== undefined) {
              activeCount += 1;
              const emit = (): void => {
                if (!closed) controller.enqueue(encoder.encode(chunk));
                activeCount -= 1;
                finishIfDone();
              };
              boundary.flushGate.then(emit, emit);
            } else {
              controller.enqueue(encoder.encode(chunk));
            }
            for (const nested of nestedCollector.pending) {
              scheduleBoundary(nested);
            }
          } catch (err) {
            // The component suspended again: wait for the next promise and retry. The cap
            // stops a promise created during render from spinning the event loop forever.
            if (isThenable(err) && boundary.attempts < MAX_SUSPEND_RETRIES) {
              scheduleBoundary({ ...boundary, promise: err, attempts: boundary.attempts + 1 });
            } else {
              options.onError?.(
                isThenable(err) ? new Error("Suspense boundary retried too many times.") : err,
              );
            }
          } finally {
            activeCount -= 1;
            finishIfDone();
          }
        };

        boundary.promise.then(onSettled, (err) => {
          if (closed) return;
          options.onError?.(err);
          activeCount -= 1;
          finishIfDone();
        });
      };

      for (const boundary of collector.pending) {
        scheduleBoundary(boundary);
      }
    },
    cancel(): void {
      // Settling promises must not touch a controller the consumer has cancelled.
      closed = true;
      stopWatchingAbort();
      resolveAllReady();
    },
  }) as ReactDOMServerReadableStream;

  Object.defineProperty(stream, "allReady", {
    value: allReady,
    enumerable: false,
  });

  return Promise.resolve(stream);
}

/**
 * Node-compatible streaming SSR (`renderToPipeableStream`) built directly over
 * `renderToReadableStream` with zero duplicated render logic and AbortController cleanup.
 */
export function renderToPipeableStream(
  element: unknown,
  options: RenderToPipeableStreamOptions = {},
): PipeableStream {
  return createPipeableStream(element, options);
}

function createPipeableStream(
  element: unknown,
  options: RenderToPipeableStreamOptions & InternalStreamOptions = {},
): PipeableStream {
  const abortController = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, abortController.signal])
    : abortController.signal;

  const streamPromise = renderToReadableStreamInternal(element, { ...options, signal });
  let started = false;

  streamPromise.then(
    (stream) => {
      options.onShellReady?.();
      stream.allReady.then(
        () => options.onAllReady?.(),
        () => {},
      );
    },
    (err) => {
      options.onShellError?.(err);
    },
  );

  return {
    pipe<W extends NodeWritableLike>(destination: W): W {
      if (started) return destination;
      started = true;
      let gone = false;
      let resume: () => void = () => {};
      // A disconnected client never drains: stop rendering for it.
      destination.once?.("close", () => {
        gone = true;
        abortController.abort();
        resume();
      });
      streamPromise.then(
        async (stream) => {
          const reader = stream.getReader();
          try {
            // Abort closes the source, so draining to `done` still flushes the shell.
            while (!gone) {
              const step = await reader.read();
              if (step.done) break;
              if (destination.write(step.value) !== false || !destination.once || gone) continue;
              await new Promise<void>((resolve) => {
                resume = resolve;
                destination.once?.("drain", resolve);
              });
            }
            if (!gone) destination.end();
          } catch (err) {
            destination.destroy?.(err instanceof Error ? err : new Error(String(err)));
          } finally {
            reader.releaseLock();
          }
        },
        (err) => {
          destination.destroy?.(err instanceof Error ? err : new Error(String(err)));
        },
      );
      return destination;
    },
    abort(reason?: unknown): void {
      abortController.abort(
        reason ?? new Error("The render was aborted by the server without a reason."),
      );
    },
  };
}

/**
 * React 19 document metadata hoisting for SSR: extracts `<title>`, `<meta>`,
 * and `<link>` elements into a separate `head` string while keeping body markup clean.
 */
export function renderToStringWithHead(
  element: unknown,
  options: ServerRenderOptions = {},
): ServerRenderWithHeadResult {
  const head: string[] = [];
  const html = renderRootToString(element, options, false, head);
  return { html, head: head.join("") };
}

/**
 * Static prerendering with postponed Suspense state for `resumeToPipeableStream`.
 * Captures the shell and unresolved boundary tree paths while preserving
 * `unstable_suspenseThrottle` across the resume.
 */
export async function prerenderToNodeStream(
  element: unknown,
  options: ServerRenderOptions = {},
): Promise<PrerenderNodeStreamResult> {
  const unresolved = new Map<number, string>();
  const stream = await renderToReadableStreamInternal(element, { ...options, unresolved });
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  while (true) {
    const step = await reader.read();
    if (step.done) break;
    chunks.push(step.value);
  }
  const boundaries: Record<string, string> = {};
  for (const [id, path] of unresolved) boundaries[String(id)] = path;
  const hasBoundaries = unresolved.size > 0;
  const postponed: PostponedState | null = hasBoundaries
    ? {
        ...(options.unstable_suspenseThrottle !== undefined
          ? { throttle: options.unstable_suspenseThrottle }
          : {}),
        boundaries,
      }
    : null;
  const prelude: NodeReadableLike = {
    on(event, listener) {
      if (event === "data") {
        queueMicrotask(() => {
          for (const c of chunks) (listener as (chunk: Uint8Array) => void)(c);
        });
      } else if (event === "end") {
        queueMicrotask(() => (listener as () => void)());
      }
      return this;
    },
  };
  return { prelude, postponed };
}

/**
 * Resumes a postponed prerender, flushing newly resolved Suspense boundaries
 * while preserving the prerender's `unstable_suspenseThrottle`.
 */
export function resumeToPipeableStream(
  element: unknown,
  postponedState: PostponedState,
  options: RenderToPipeableStreamOptions = {},
): PipeableStream {
  const resumeMap = new Map<string, number>();
  for (const [id, path] of Object.entries(postponedState.boundaries)) {
    resumeMap.set(path, Number(id));
  }
  const throttle = options.unstable_suspenseThrottle ?? postponedState.throttle;
  return createPipeableStream(element, {
    ...options,
    ...(throttle !== undefined ? { unstable_suspenseThrottle: throttle } : {}),
    resumeMap,
    skipShell: true,
  });
}
