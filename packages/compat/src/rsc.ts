import {
  Fragment,
  Suspense,
  type VNode,
  createElement,
  createVNode,
  isForwardRefType,
  isLazyType,
  isMemoType,
  isThenable,
  isVerifiedVNode,
} from "@graftdom/core";
import {
  type SecurityPolicy,
  SecurityViolationError,
  createSecuritySink,
  needsUrlSanitizing,
} from "@graftdom/security";
import { VNodeFlag, isInlineEventAttr } from "@graftdom/shared";

export interface FlightRenderOptions {
  readonly securityPolicy?: SecurityPolicy;
  readonly signal?: AbortSignal;
  readonly debugChannel?: { readonly writable: WritableStream<Uint8Array> };
  readonly filterStackFrame?: (url: string, functionName: string) => boolean;
  readonly onError?: (error: unknown) => string | undefined;
}

type SerializedNode =
  | null
  | boolean
  | number
  | string
  | {
      readonly $: "el";
      readonly t: string;
      readonly p: Record<string, unknown>;
      readonly k: string | number | null;
    }
  | { readonly $: "fr"; readonly c: unknown; readonly k: string | number | null }
  | {
      readonly $: "client";
      readonly id: string;
      readonly p: unknown;
      readonly k: string | number | null;
    }
  | {
      readonly $: "sus";
      readonly f: unknown;
      readonly c: unknown;
      readonly k: string | number | null;
    }
  | SerializedNode[];

function mapArray(
  items: readonly unknown[],
  security: ReturnType<typeof createSecuritySink>,
  fn: (item: unknown, sec: ReturnType<typeof createSecuritySink>) => unknown,
): unknown[] {
  return items.map((item) => fn(item, security));
}

function serializeValue(input: unknown, security: ReturnType<typeof createSecuritySink>): unknown {
  if (input === null || input === undefined || typeof input === "boolean") {
    return input ?? null;
  }
  if (typeof input === "string" || typeof input === "number") {
    return input;
  }
  if (Array.isArray(input)) {
    return mapArray(input, security, serializeValue);
  }
  if (isVerifiedVNode(input)) {
    return serializeVNode(input, security);
  }
  if (isThenable(input)) {
    throw new TypeError("Cannot encode a pending promise.");
  }
  if (typeof input === "object") {
    const record = input as Readonly<Record<string, unknown>>;
    const out: Record<string, unknown> = {};
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      const safeKey = security.validatePropKey(key);
      if (safeKey === null) continue;
      const val = record[key];
      if (typeof val === "function" || typeof val === "symbol") continue;
      // Only real elements may carry the `$` marker; data keys starting with `$` are escaped.
      out[safeKey.startsWith("$") ? `$${safeKey}` : safeKey] = serializeValue(val, security);
    }
    return out;
  }
  return null;
}

function serializeVNode(
  vnode: VNode,
  security: ReturnType<typeof createSecuritySink>,
): SerializedNode {
  const flags = vnode.flags;
  if (isClientReference(vnode.type)) {
    const props = serializeValue(vnode.props, security);
    return { $: "client", id: vnode.type.$$id, p: props, k: vnode.key };
  }
  if ((flags & VNodeFlag.Suspense) !== 0) {
    return {
      $: "sus",
      f: serializeValue(vnode.props["fallback"], security),
      c: serializeValue(vnode.props["children"], security),
      k: vnode.key,
    };
  }
  if ((flags & VNodeFlag.Element) !== 0) {
    const tag = vnode.type as string;
    const props: Record<string, unknown> = {};
    for (const rawKey in vnode.props) {
      if (!Object.hasOwn(vnode.props, rawKey)) continue;
      if (rawKey === "key" || rawKey === "ref") continue;
      if (isInlineEventAttr(rawKey)) continue;
      const safeKey = security.validatePropKey(rawKey);
      if (safeKey === null) continue;
      const val = vnode.props[rawKey];
      if (typeof val === "function" || typeof val === "symbol") continue;
      if (needsUrlSanitizing(safeKey, val, tag)) {
        props[safeKey] = security.sanitizeUrl(val, safeKey, tag);
      } else {
        props[safeKey] = serializeValue(val, security);
      }
    }
    return { $: "el", t: tag, p: props, k: vnode.key };
  }

  if ((flags & VNodeFlag.Fragment) !== 0) {
    return { $: "fr", c: serializeValue(vnode.props["children"], security), k: vnode.key };
  }

  if ((flags & VNodeFlag.FunctionComponent) !== 0) {
    if (isForwardRefType(vnode.type)) {
      return serializeValue(vnode.type.render(vnode.props, null), security) as SerializedNode;
    }
    if (isMemoType(vnode.type)) {
      const inner = { ...vnode, type: vnode.type.type } as VNode;
      return serializeVNode(inner, security);
    }
    if (typeof vnode.type === "function") {
      const fn = vnode.type as (props: Readonly<Record<string, unknown>>) => unknown;
      return serializeValue(fn(vnode.props), security) as SerializedNode;
    }
  }

  throw new TypeError("This element type cannot be sent over RSC.");
}

function isClientReference(value: unknown): value is ClientReference {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { readonly $$typeof?: unknown }).$$typeof === CLIENT_REFERENCE_SYMBOL
  );
}

/** Runs server components, awaiting async ones, until only encodable nodes are left. */
async function renderServerTree(input: unknown): Promise<unknown> {
  if (isThenable(input)) return renderServerTree(await input);
  if (Array.isArray(input)) return Promise.all(input.map(renderServerTree));
  if (typeof input !== "object" || input === null) return input;
  if (!isVerifiedVNode(input)) {
    const entries = await Promise.all(
      Object.entries(input).map(async ([key, value]) => [key, await renderServerTree(value)]),
    );
    // `fromEntries` defines own properties, so a `__proto__` key still reaches validation.
    return Object.fromEntries(entries);
  }

  let type: unknown = input.type;
  while (isMemoType(type) || isLazyType(type)) {
    type = isMemoType(type) ? type.type : type._init(type._payload);
  }
  if (isForwardRefType(type)) return renderServerTree(type.render(input.props, null));
  if (typeof type === "function") {
    if ((input.flags & VNodeFlag.ClassComponent) !== 0) {
      throw new TypeError("Class components cannot run in a server component tree.");
    }
    return renderServerTree((type as (props: unknown) => unknown)(input.props));
  }
  const props = (await renderServerTree({ ...input.props })) as Record<string, unknown>;
  return createVNode(input.type, props, input.key, null, input.flags);
}

function deserializeValue(
  input: unknown,
  security: ReturnType<typeof createSecuritySink>,
  allowElements: boolean,
  resolveClientReference?: (id: string) => unknown,
): unknown {
  const decode = (value: unknown): unknown =>
    deserializeValue(value, security, allowElements, resolveClientReference);
  if (input === null || input === undefined || typeof input === "boolean") {
    return input;
  }
  if (typeof input === "string" || typeof input === "number") {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map(decode);
  }
  if (typeof input === "object") {
    const rec = input as Readonly<Record<string, unknown>>;
    const marker = rec["$"];
    const isElement = marker === "el" || marker === "fr" || marker === "sus" || marker === "client";
    if (!allowElements && isElement) {
      throw new SecurityViolationError("forged_element", "Refused an element in a client reply.");
    }
    if (marker === "el" && typeof rec["t"] === "string") {
      const rawProps = (rec["p"] ?? {}) as Readonly<Record<string, unknown>>;
      const cleanProps: Record<string, unknown> = {};
      for (const rawKey in rawProps) {
        if (!Object.hasOwn(rawProps, rawKey)) continue;
        const safeKey = security.validatePropKey(rawKey);
        if (safeKey === null) continue;
        if (isInlineEventAttr(safeKey)) continue;
        const val = rawProps[rawKey];
        if (needsUrlSanitizing(safeKey, val, rec["t"])) {
          cleanProps[safeKey] = security.sanitizeUrl(val, safeKey, rec["t"]);
        } else {
          cleanProps[safeKey] = decode(val);
        }
      }
      const key = rec["k"];
      if (typeof key === "string" || typeof key === "number") {
        cleanProps["key"] = key;
      }
      return createElement(rec["t"], cleanProps);
    }
    if (marker === "fr") {
      const children = decode(rec["c"]);
      const key = rec["k"];
      const props =
        typeof key === "string" || typeof key === "number" ? { key, children } : { children };
      return createElement(Fragment, props);
    }
    if (marker === "sus" || marker === "client") {
      const key = rec["k"];
      const keyProps = typeof key === "string" || typeof key === "number" ? { key } : {};
      if (marker === "sus") {
        const props = { ...keyProps, fallback: decode(rec["f"]), children: decode(rec["c"]) };
        return createElement(Suspense as never, props);
      }
      const id = String(rec["id"]);
      const component = resolveClientReference?.(id);
      if (component === null || component === undefined) {
        throw new Error(`Unresolved client reference: ${id}`);
      }
      return createElement(component as never, {
        ...(decode(rec["p"]) as Record<string, unknown>),
        ...keyProps,
      });
    }
    const out: Record<string, unknown> = {};
    for (const rawKey in rec) {
      if (!Object.hasOwn(rec, rawKey)) continue;
      const safeKey = security.validatePropKey(rawKey);
      if (safeKey === null) continue;
      const name = safeKey.startsWith("$$") ? safeKey.slice(1) : safeKey;
      out[name] = decode(rec[rawKey]);
    }
    return out;
  }
  return null;
}

/**
 * Serializes a React/engine server tree into a newline-delimited RSC Flight stream.
 * Strips functions/symbols and enforces `@graftdom/security` prop-key and URL guards.
 */
export function renderToReadableStream(
  tree: unknown,
  options: FlightRenderOptions = {},
): ReadableStream<Uint8Array> {
  const security = createSecuritySink(options.securityPolicy);
  const encoder = new TextEncoder();

  let closed = false;
  return new ReadableStream<Uint8Array>({
    async start(controller): Promise<void> {
      const { signal } = options;
      const abortError = (): unknown => signal?.reason ?? new Error("aborted");
      if (signal?.aborted) {
        controller.error(abortError());
        return;
      }
      const onAbort = (): void => {
        closed = true;
        controller.error(abortError());
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const send = (payload: unknown): void => {
        controller.enqueue(encoder.encode(`0:${JSON.stringify(payload)}\n`));
        controller.close();
      };
      try {
        const resolved = await renderServerTree(tree);
        if (!closed) send(serializeValue(resolved, security));
      } catch (err) {
        if (closed) return;
        const digest = options.onError?.(err);
        if (digest !== undefined) send({ $: "err", d: digest });
        else controller.error(err);
      } finally {
        signal?.removeEventListener("abort", onAbort);
      }
    },
    cancel(): void {
      closed = true;
    },
  });
}

/**
 * Reconstructs verified `@graftdom/core` VNodes from an RSC Flight `ReadableStream`.
 * Validates every prop key and URL attribute through `@graftdom/security` before creating VNodes.
 */
export async function createFromReadableStream<T = unknown>(
  stream: ReadableStream<Uint8Array>,
  options: {
    readonly securityPolicy?: SecurityPolicy;
    /** Maps a client reference id (`module#export`) to the component to render. */
    readonly resolveClientReference?: (id: string) => unknown;
  } = {},
): Promise<T> {
  const security = createSecuritySink(options.securityPolicy);
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();

  const lines = text.split("\n");
  for (const line of lines) {
    if (line.length === 0) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const id = line.slice(0, colon);
    if (id !== "0") continue;
    const parsed = JSON.parse(line.slice(colon + 1)) as unknown;
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      (parsed as { readonly $?: unknown }).$ === "err"
    ) {
      throw new Error(String((parsed as { readonly d?: unknown }).d ?? "component_failed"));
    }
    return deserializeValue(parsed, security, true, options.resolveClientReference) as T;
  }

  return null as T;
}

export interface ClientReference<TProps = unknown> {
  readonly $$typeof: symbol;
  readonly $$id: string;
  readonly $$async: boolean;
  readonly _impl?: TProps;
}

const CLIENT_REFERENCE_SYMBOL = Symbol.for("react.client.reference");
const SERVER_REFERENCE_SYMBOL = Symbol.for("react.server.reference");

/**
 * Marks a module export as a React 19 Client Reference boundary for RSC bundles.
 */
export function registerClientReference<T>(
  proxy: T,
  moduleId: string,
  exportName: string,
): ClientReference<T> {
  return {
    $$typeof: CLIENT_REFERENCE_SYMBOL,
    $$id: `${moduleId}#${exportName}`,
    $$async: false,
    _impl: proxy,
  };
}

export interface ServerReference<TArgs extends readonly unknown[], TResult> {
  (...args: TArgs): Promise<TResult>;
  readonly $$typeof: symbol;
  readonly $$id: string;
}

/**
 * Creates a typed React 19 Server Action reference callable from client code.
 */
export function createServerReference<TArgs extends readonly unknown[], TResult>(
  actionId: string,
  callServer: (id: string, args: TArgs) => Promise<TResult>,
): ServerReference<TArgs, TResult> {
  const fn = ((...args: TArgs): Promise<TResult> => callServer(actionId, args)) as ServerReference<
    TArgs,
    TResult
  >;
  Object.defineProperty(fn, "$$typeof", { value: SERVER_REFERENCE_SYMBOL, enumerable: false });
  Object.defineProperty(fn, "$$id", { value: actionId, enumerable: false });
  return fn;
}

/**
 * Encodes React Server Action arguments into a security-validated Flight payload string.
 */
export function encodeReply(
  value: unknown,
  options: { readonly securityPolicy?: SecurityPolicy } = {},
): string {
  const security = createSecuritySink(options.securityPolicy);
  return JSON.stringify(serializeValue(value, security));
}

/**
 * Decodes a React Server Action reply payload while enforcing `@graftdom/security`
 * prop-key and URL sanitization guards.
 */
export function decodeReply<T = unknown>(
  encoded: string,
  options: { readonly securityPolicy?: SecurityPolicy } = {},
): T {
  const security = createSecuritySink(options.securityPolicy);
  const parsed = JSON.parse(encoded) as unknown;
  // Replies come from the client, which must never be able to construct server elements.
  return deserializeValue(parsed, security, false) as T;
}
