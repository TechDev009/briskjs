import {
  Fragment,
  type VNode,
  createElement,
  isForwardRefType,
  isMemoType,
  isVerifiedVNode,
} from "@reactant/core";
import { type SecurityPolicy, createSecuritySink, isUrlAttribute } from "@reactant/security";
import { VNodeFlag, isInlineEventAttr } from "@reactant/shared";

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
  if (typeof input === "object") {
    const record = input as Readonly<Record<string, unknown>>;
    const out: Record<string, unknown> = {};
    for (const key in record) {
      if (!Object.hasOwn(record, key)) continue;
      const safeKey = security.validatePropKey(key);
      if (safeKey === null) continue;
      const val = record[key];
      if (typeof val === "function" || typeof val === "symbol") continue;
      out[safeKey] = serializeValue(val, security);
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
      if (isUrlAttribute(safeKey) && typeof val === "string") {
        props[safeKey] = security.sanitizeUrl(val, safeKey);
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

  return null;
}

function deserializeValue(
  input: unknown,
  security: ReturnType<typeof createSecuritySink>,
): unknown {
  if (input === null || input === undefined || typeof input === "boolean") {
    return input;
  }
  if (typeof input === "string" || typeof input === "number") {
    return input;
  }
  if (Array.isArray(input)) {
    return mapArray(input, security, deserializeValue);
  }
  if (typeof input === "object") {
    const rec = input as Readonly<Record<string, unknown>>;
    const marker = rec["$"];
    if (marker === "el" && typeof rec["t"] === "string") {
      const rawProps = (rec["p"] ?? {}) as Readonly<Record<string, unknown>>;
      const cleanProps: Record<string, unknown> = {};
      for (const rawKey in rawProps) {
        if (!Object.hasOwn(rawProps, rawKey)) continue;
        const safeKey = security.validatePropKey(rawKey);
        if (safeKey === null) continue;
        if (isInlineEventAttr(safeKey)) continue;
        const val = rawProps[rawKey];
        if (isUrlAttribute(safeKey) && typeof val === "string") {
          cleanProps[safeKey] = security.sanitizeUrl(val, safeKey);
        } else {
          cleanProps[safeKey] = deserializeValue(val, security);
        }
      }
      const key = rec["k"];
      if (typeof key === "string" || typeof key === "number") {
        cleanProps["key"] = key;
      }
      return createElement(rec["t"], cleanProps);
    }
    if (marker === "fr") {
      const children = deserializeValue(rec["c"], security);
      const key = rec["k"];
      const props =
        typeof key === "string" || typeof key === "number" ? { key, children } : { children };
      return createElement(Fragment, props);
    }
    const out: Record<string, unknown> = {};
    for (const rawKey in rec) {
      if (!Object.hasOwn(rec, rawKey)) continue;
      const safeKey = security.validatePropKey(rawKey);
      if (safeKey === null) continue;
      out[safeKey] = deserializeValue(rec[rawKey], security);
    }
    return out;
  }
  return null;
}

/**
 * Serializes a React/engine server tree into a newline-delimited RSC Flight stream.
 * Strips functions/symbols and enforces `@reactant/security` prop-key and URL guards.
 */
export function renderToReadableStream(
  tree: unknown,
  options: FlightRenderOptions = {},
): ReadableStream<Uint8Array> {
  const security = createSecuritySink(options.securityPolicy);
  const encoder = new TextEncoder();

  return new ReadableStream<Uint8Array>({
    start(controller): void {
      if (options.signal?.aborted) {
        controller.error(options.signal.reason ?? new Error("aborted"));
        return;
      }
      try {
        const serialized = serializeValue(tree, security);
        controller.enqueue(encoder.encode(`0:${JSON.stringify(serialized)}\n`));
        controller.close();
      } catch (err) {
        const digest = options.onError?.(err);
        if (digest !== undefined) {
          controller.enqueue(encoder.encode(`0:${JSON.stringify({ $: "err", d: digest })}\n`));
          controller.close();
        } else {
          controller.error(err);
        }
      }
    },
  });
}

/**
 * Reconstructs verified `@reactant/core` VNodes from an RSC Flight `ReadableStream`.
 * Validates every prop key and URL attribute through `@reactant/security` before creating VNodes.
 */
export async function createFromReadableStream<T = unknown>(
  stream: ReadableStream<Uint8Array>,
  options: { readonly securityPolicy?: SecurityPolicy } = {},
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
    return deserializeValue(parsed, security) as T;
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
 * Decodes a React Server Action reply payload while enforcing `@reactant/security`
 * prop-key and URL sanitization guards.
 */
export function decodeReply<T = unknown>(
  encoded: string,
  options: { readonly securityPolicy?: SecurityPolicy } = {},
): T {
  const security = createSecuritySink(options.securityPolicy);
  const parsed = JSON.parse(encoded) as unknown;
  return deserializeValue(parsed, security) as T;
}
