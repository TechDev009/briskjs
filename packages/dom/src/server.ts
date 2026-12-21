import {
  type ActiveComponentContext,
  type ClassComponentCtor,
  type ComponentFn,
  type Context,
  ERROR_BOUNDARY_SYMBOL,
  type ErrorBoundaryProps,
  type VNode,
  isContextProvider,
  isForwardRefType,
  isMemoType,
  isThenable,
  isVerifiedVNode,
  runWithHookContext,
} from "@reactant/core";
import {
  type SecurityPolicy,
  type SecuritySink,
  createSecuritySink,
  isUrlAttribute,
} from "@reactant/security";
import {
  BOOLEAN_ATTRIBUTES,
  VNodeFlag,
  isInlineEventAttr,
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
    if (val === null || val === undefined || val === false) continue;
    const isCustom = key.startsWith("--");
    const prop = isCustom ? key : key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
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
  readonly onError?: (error: unknown, errorInfo?: unknown) => string | undefined;
}

export interface NodeWritableLike {
  write(chunk: Uint8Array | string): boolean;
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
}

interface SuspenseStreamCollector {
  nextId: number;
  readonly pending: PendingSuspenseBoundary[];
}

function createServerHookContext(
  treePath: string,
  contextMap: ReadonlyMap<symbol, unknown>,
): ActiveComponentContext {
  return {
    owner: {
      id: 0,
      scheduleUpdate(): void {},
    },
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

let activeSelectValue: unknown;

function renderNodeToString(
  input: unknown,
  security: SecuritySink,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  collector: SuspenseStreamCollector | null,
  cursor?: TextCursor,
  staticMarkup = false,
): string {
  if (input === null || input === undefined || typeof input === "boolean") {
    return "";
  }
  if (typeof input === "string") {
    if (cursor !== undefined) {
      const prefix = !staticMarkup && cursor.prevWasText ? "<!-- -->" : "";
      cursor.prevWasText = true;
      return prefix + escapeHtml(input);
    }
    return escapeHtml(input);
  }
  if (typeof input === "number") {
    if (cursor !== undefined) {
      const prefix = !staticMarkup && cursor.prevWasText ? "<!-- -->" : "";
      cursor.prevWasText = true;
      return `${prefix}${input}`;
    }
    return String(input);
  }
  if (Array.isArray(input)) {
    let out = "";
    const state = cursor ?? { prevWasText: false };
    const len = input.length;
    for (let i = 0; i < len; i += 1) {
      const item = input[i];
      if (typeof item === "string") {
        if (!staticMarkup && state.prevWasText) out += "<!-- -->";
        out += escapeHtml(item);
        state.prevWasText = true;
      } else if (isVerifiedVNode(item)) {
        out += renderVNodeToString(
          item,
          security,
          contextMap,
          treePath,
          collector,
          state,
          staticMarkup,
        );
      } else if (typeof item === "number") {
        if (!staticMarkup && state.prevWasText) out += "<!-- -->";
        out += String(item);
        state.prevWasText = true;
      } else if (item !== null && item !== undefined && typeof item !== "boolean") {
        out += renderNodeToString(
          item,
          security,
          contextMap,
          `${treePath}.${i}`,
          collector,
          state,
          staticMarkup,
        );
      }
    }
    return out;
  }
  if (isVerifiedVNode(input)) {
    return renderVNodeToString(
      input,
      security,
      contextMap,
      treePath,
      collector,
      cursor,
      staticMarkup,
    );
  }
  return "";
}

function renderVNodeToString(
  vnode: VNode,
  security: SecuritySink,
  contextMap: ReadonlyMap<symbol, unknown>,
  treePath: string,
  collector: SuspenseStreamCollector | null,
  cursor?: TextCursor,
  staticMarkup = false,
): string {
  const flags = vnode.flags;
  if ((flags & VNodeFlag.Element) !== 0) {
    if (cursor !== undefined) cursor.prevWasText = false;
    const tag = vnode.type as string;
    const props = vnode.props;
    let out = `<${tag}`;
    let innerHtmlOverride: string | null = null;

    for (const rawKey in props) {
      if (
        rawKey === "children" ||
        rawKey === "key" ||
        rawKey === "ref" ||
        rawKey === "suppressHydrationWarning" ||
        rawKey === "suppressContentEditableWarning"
      ) {
        continue;
      }

      const val = props[rawKey];
      if (rawKey === "className") {
        if (val !== null && val !== undefined && val !== false) {
          out += ` class="${escapeHtml(String(val))}"`;
        }
        continue;
      }

      if (!Object.hasOwn(props, rawKey)) continue;
      if (isInlineEventAttr(rawKey)) continue;

      const safeKey = security.validatePropKey(rawKey);
      if (safeKey === null) continue;

      if (rawKey === "dangerouslySetInnerHTML") {
        if (val === null || val === undefined) continue;
        const htmlObj = val as { readonly __html?: unknown };
        const rawHtml = typeof htmlObj.__html === "string" ? htmlObj.__html : "";
        innerHtmlOverride = security.sanitizeHtml(rawHtml);
        continue;
      }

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

      if (safeKey === "defaultChecked") {
        if (val) out += ' checked=""';
        continue;
      }

      if (safeKey === "defaultValue" && tag === "input") {
        out += ` value="${escapeHtml(String(val))}"`;
        continue;
      }

      if ((safeKey === "value" || safeKey === "defaultValue") && tag === "select") {
        continue;
      }

      const attrName = normalizeHtmlAttrName(safeKey);
      if (isStringBooleanAttr(attrName)) {
        out += ` ${attrName}="${escapeHtml(String(val))}"`;
        continue;
      }

      if (val === false) continue;

      if (BOOLEAN_ATTRIBUTES.has(attrName) || val === true) {
        out += ` ${attrName}=""`;
        continue;
      }

      if (isUrlAttribute(safeKey) && typeof val === "string") {
        const safeUrl = security.sanitizeUrl(val, safeKey);
        out += ` ${attrName}="${escapeHtml(safeUrl)}"`;
        continue;
      }

      if (rawKey === "selected" && tag === "option" && activeSelectValue !== undefined) {
        continue;
      }

      out += ` ${attrName}="${escapeHtml(String(val))}"`;
    }

    if (tag === "option" && activeSelectValue !== undefined) {
      const rawChild = props["children"];
      const optVal =
        props["value"] !== undefined
          ? String(props["value"])
          : typeof rawChild === "string" || typeof rawChild === "number"
            ? String(rawChild)
            : "";
      const isSelected = Array.isArray(activeSelectValue)
        ? activeSelectValue.some((v) => String(v) === optVal)
        : String(activeSelectValue) === optVal;
      if (isSelected) out += ' selected=""';
    }

    if (innerHtmlOverride !== null) {
      return `${out}>${innerHtmlOverride}</${tag}>`;
    }

    const prevSelectValue = activeSelectValue;
    if (tag === "select") {
      const selVal = props["value"] ?? props["defaultValue"];
      if (selVal !== undefined) activeSelectValue = selVal;
    }
    try {
      const children = props["children"];
      if (children === null || children === undefined || typeof children === "boolean") {
        if (VOID_ELEMENTS_RE.test(tag)) {
          return `${out}/>`;
        }
        return `${out}></${tag}>`;
      }
      if (typeof children === "string") {
        return `${out}>${escapeHtml(children)}</${tag}>`;
      }
      if (typeof children === "number") {
        return `${out}>${children}</${tag}>`;
      }
      if (isVerifiedVNode(children)) {
        return `${out}>${renderVNodeToString(children, security, contextMap, treePath, collector, undefined, staticMarkup)}</${tag}>`;
      }
      if (Array.isArray(children)) {
        return `${out}>${renderNodeToString(children, security, contextMap, treePath, collector, undefined, staticMarkup)}</${tag}>`;
      }
      return `${out}>${renderNodeToString(children, security, contextMap, treePath, collector, undefined, staticMarkup)}</${tag}>`;
    } finally {
      activeSelectValue = prevSelectValue;
    }
  }

  if ((flags & VNodeFlag.Fragment) !== 0) {
    if (vnode.type === ERROR_BOUNDARY_SYMBOL) {
      const eb = vnode.props as ErrorBoundaryProps;
      try {
        return renderNodeToString(
          eb.children,
          security,
          contextMap,
          `${treePath}.eb`,
          collector,
          cursor,
          staticMarkup,
        );
      } catch (err) {
        if (isThenable(err)) throw err;
        eb.onError?.(err);
        const fb = typeof eb.fallback === "function" ? eb.fallback(err) : eb.fallback;
        return renderNodeToString(
          fb,
          security,
          contextMap,
          `${treePath}.fb`,
          collector,
          cursor,
          staticMarkup,
        );
      }
    }
    return renderNodeToString(
      vnode.props["children"],
      security,
      contextMap,
      treePath,
      collector,
      cursor,
      staticMarkup,
    );
  }

  if ((flags & VNodeFlag.Suspense) !== 0) {
    try {
      return renderNodeToString(
        vnode.props["children"],
        security,
        contextMap,
        `${treePath}.s`,
        collector,
        cursor,
        staticMarkup,
      );
    } catch (thrown) {
      if (isThenable(thrown)) {
        const fallbackHtml = renderNodeToString(
          vnode.props["fallback"],
          security,
          contextMap,
          `${treePath}.sf`,
          collector,
          undefined,
          staticMarkup,
        );
        if (collector !== null) {
          const id = collector.nextId++;
          collector.pending.push({
            id,
            promise: thrown,
            children: vnode.props["children"],
            contextMap,
            treePath: `${treePath}.s`,
          });
          return `<!--$?--><template id="B:${id}"></template>${fallbackHtml}<!--/$-->`;
        }
        return staticMarkup
          ? fallbackHtml
          : `<!--$!--><template></template>${fallbackHtml}<!--/$-->`;
      }
      throw thrown;
    }
  }

  if ((flags & VNodeFlag.ClassComponent) !== 0) {
    const Ctor = vnode.type as ClassComponentCtor;
    const ctxType = Ctor.contextType;
    const ctxVal =
      ctxType !== undefined
        ? contextMap.has(ctxType._id)
          ? contextMap.get(ctxType._id)
          : ctxType._defaultValue
        : undefined;
    const inst = new Ctor(vnode.props, ctxVal);
    if (ctxVal !== undefined && inst.context === undefined) {
      inst.context = ctxVal;
    }
    try {
      return renderNodeToString(
        inst.render(),
        security,
        contextMap,
        `${treePath}.c`,
        collector,
        cursor,
        staticMarkup,
      );
    } catch (err) {
      const gds = Ctor.getDerivedStateFromError;
      if (isThenable(err) || typeof gds !== "function") throw err;
      const derived = gds(err);
      if (derived !== null) inst.state = Object.assign({}, inst.state, derived);
      return renderNodeToString(
        inst.render(),
        security,
        contextMap,
        `${treePath}.cfb`,
        collector,
        cursor,
        staticMarkup,
      );
    }
  }

  if ((flags & VNodeFlag.FunctionComponent) !== 0) {
    const t = vnode.type;
    if (isContextProvider(t)) {
      const nextMap = new Map(contextMap);
      nextMap.set(t._context._id, vnode.props["value"]);
      return renderNodeToString(
        vnode.props["children"],
        security,
        nextMap,
        `${treePath}.p`,
        collector,
        cursor,
        staticMarkup,
      );
    }
    if (isMemoType(t)) {
      return renderVNodeToString(
        { ...vnode, type: t.type } as VNode,
        security,
        contextMap,
        treePath,
        collector,
        cursor,
        staticMarkup,
      );
    }
    const fn = isForwardRefType(t)
      ? () => t.render(vnode.props, null)
      : typeof t === "function"
        ? () => (t as ComponentFn)(vnode.props)
        : null;
    if (fn !== null) {
      return renderNodeToString(
        runWithHookContext(createServerHookContext(treePath, contextMap), fn),
        security,
        contextMap,
        `${treePath}.0`,
        collector,
        cursor,
        staticMarkup,
      );
    }
  }

  if ((flags & VNodeFlag.Portal) !== 0) {
    throw new Error(
      "Portals are not currently supported by the server renderer. Render them conditionally so that they only appear on the client render.",
    );
  }

  return "";
}

function renderRootToString(
  element: unknown,
  options: ServerRenderOptions,
  staticMarkup: boolean,
): string {
  try {
    return renderNodeToString(
      element,
      createSecuritySink(options.securityPolicy),
      EMPTY_SERVER_CONTEXT,
      options.identifierPrefix ? `${options.identifierPrefix}0` : "0",
      null,
      undefined,
      staticMarkup,
    );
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

const STREAM_SWAP_RUNTIME =
  'function $RC(b,s){var d=document,t=d.getElementById(b),c=d.getElementById(s),p,n;if(!t||!c)return;p=t.parentNode;while((n=t.nextSibling)&&(n.nodeType!=8||n.data!="/$"))p.removeChild(n);while(n=c.firstChild)p.insertBefore(n,t);t.remove();c.remove()}';

const HEAD_TAG_RE = /<(?:title\b[^>]*>[\s\S]*?<\/title>|(?:meta|link)\b[^>]*\/?>)/gi;

export interface ServerRenderWithHeadResult {
  readonly html: string;
  readonly head: string;
}

function extractHead(rawHtml: string): ServerRenderWithHeadResult {
  const headParts: string[] = [];
  const html = rawHtml.replace(HEAD_TAG_RE, (match) => {
    headParts.push(match);
    return "";
  });
  return { html, head: headParts.join("") };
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
  if (options.signal?.aborted) {
    return Promise.reject(options.signal.reason ?? new Error("aborted"));
  }

  const security = createSecuritySink(options.securityPolicy);
  const rootPath = options.identifierPrefix ? `${options.identifierPrefix}0` : "0";
  const collector: SuspenseStreamCollector = { nextId: 0, pending: [] };
  const nonceAttr = options.nonce ? ` nonce="${escapeHtml(options.nonce)}"` : "";

  let shellHtml: string;
  try {
    shellHtml = renderNodeToString(element, security, EMPTY_SERVER_CONTEXT, rootPath, collector);
  } catch (err) {
    const digest = options.onError?.(err);
    if (digest === undefined) return Promise.reject(err);
    shellHtml = `<!--${escapeHtml(digest)}-->`;
  }

  const encoder = new TextEncoder();
  let resolveAllReady: () => void = () => {};
  const allReady = new Promise<void>((resolve) => {
    resolveAllReady = resolve;
  });

  const stream = new ReadableStream<Uint8Array>({
    start(controller): void {
      if (options.hoistHead === true) {
        const hoisted = extractHead(shellHtml);
        if (hoisted.head.length > 0) controller.enqueue(encoder.encode(hoisted.head));
        controller.enqueue(encoder.encode(hoisted.html));
      } else {
        controller.enqueue(encoder.encode(shellHtml));
      }

      if (collector.pending.length === 0) {
        controller.close();
        resolveAllReady();
        return;
      }

      controller.enqueue(encoder.encode(`<script${nonceAttr}>${STREAM_SWAP_RUNTIME}</script>`));

      let activeCount = 0;
      let closed = false;

      const finishIfDone = (): void => {
        if (!closed && activeCount === 0) {
          closed = true;
          controller.close();
          resolveAllReady();
        }
      };

      const scheduleBoundary = (boundary: PendingSuspenseBoundary): void => {
        activeCount += 1;
        const onSettled = (): void => {
          if (closed || options.signal?.aborted) {
            activeCount -= 1;
            finishIfDone();
            return;
          }
          const nestedCollector: SuspenseStreamCollector = {
            nextId: collector.nextId,
            pending: [],
          };
          try {
            const resolvedHtml = renderNodeToString(
              boundary.children,
              security,
              boundary.contextMap,
              boundary.treePath,
              nestedCollector,
            );
            collector.nextId = nestedCollector.nextId;
            const chunk = `<div hidden id="S:${boundary.id}">${resolvedHtml}</div><script${nonceAttr}>$RC("B:${boundary.id}","S:${boundary.id}")</script>`;
            controller.enqueue(encoder.encode(chunk));
            for (const nested of nestedCollector.pending) {
              scheduleBoundary(nested);
            }
          } catch (err) {
            options.onError?.(err);
          } finally {
            activeCount -= 1;
            finishIfDone();
          }
        };

        boundary.promise.then(onSettled, (err) => {
          options.onError?.(err);
          activeCount -= 1;
          finishIfDone();
        });
      };

      for (const boundary of collector.pending) {
        scheduleBoundary(boundary);
      }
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
  const abortController = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, abortController.signal])
    : abortController.signal;

  const streamPromise = renderToReadableStream(element, { ...options, signal });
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
      streamPromise.then(
        async (stream) => {
          const reader = stream.getReader();
          try {
            while (!signal.aborted) {
              const step = await reader.read();
              if (step.done) break;
              destination.write(step.value);
            }
            destination.end();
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
      abortController.abort(reason);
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
  return extractHead(renderToString(element, options));
}
