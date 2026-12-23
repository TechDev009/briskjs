import { createSecuritySink } from "@reactant/security";

export type ResourceAs =
  | "audio"
  | "document"
  | "embed"
  | "fetch"
  | "font"
  | "image"
  | "object"
  | "script"
  | "style"
  | "track"
  | "video"
  | "worker";

export type CrossOriginMode = "anonymous" | "use-credentials" | "";
export type FetchPriority = "high" | "low" | "auto";

export interface PreconnectOptions {
  readonly crossOrigin?: CrossOriginMode;
}

export interface PreloadOptions {
  readonly as: ResourceAs;
  readonly crossOrigin?: CrossOriginMode;
  readonly integrity?: string;
  readonly nonce?: string;
  readonly type?: string;
  readonly fetchPriority?: FetchPriority;
  readonly imageSrcSet?: string;
  readonly imageSizes?: string;
  readonly media?: string;
}

export interface PreloadModuleOptions {
  readonly as?: "script" | "worker" | "serviceworker" | "sharedworker";
  readonly crossOrigin?: CrossOriginMode;
  readonly integrity?: string;
  readonly nonce?: string;
}

export interface PreinitOptions {
  readonly as: "script" | "style";
  readonly crossOrigin?: CrossOriginMode;
  readonly integrity?: string;
  readonly nonce?: string;
  readonly fetchPriority?: FetchPriority;
  readonly precedence?: string;
}

export interface PreinitModuleOptions {
  readonly as?: "script";
  readonly crossOrigin?: CrossOriginMode;
  readonly integrity?: string;
  readonly nonce?: string;
}

let headLinkCache: WeakMap<Document, Set<string>> | undefined;
let defaultResourceSink: ReturnType<typeof createSecuritySink> | undefined;

function getDocument(): Document | null {
  return typeof globalThis.document !== "undefined" ? globalThis.document : null;
}

function getCache(doc: Document): Set<string> {
  if (headLinkCache === undefined) {
    headLinkCache = new WeakMap<Document, Set<string>>();
  }
  let set = headLinkCache.get(doc);
  if (set === undefined) {
    set = new Set<string>();
    headLinkCache.set(doc, set);
  }
  return set;
}

function sanitizeResourceUrl(href: string): string {
  defaultResourceSink ??= createSecuritySink();
  return defaultResourceSink.sanitizeUrl(href, "href");
}

/**
 * Inserts a stylesheet `<link>` into `head` ordered by its `data-precedence` value.
 * If another stylesheet with the same precedence exists, inserts immediately after the last one
 * so cascade ordering is deterministic without re-sorting `<head>`.
 */
export function insertStylesheetByPrecedence(
  head: Element,
  link: Element,
  precedence: string,
): void {
  link.setAttribute("data-precedence", precedence);
  const els = head.querySelectorAll('link[rel="stylesheet"][data-precedence]');
  for (let i = els.length - 1; i >= 0; i -= 1) {
    const el = els[i];
    if (el?.getAttribute("data-precedence") === precedence) {
      head.insertBefore(link, el.nextSibling);
      return;
    }
  }
  head.appendChild(link);
}

function upsertHeadResource(
  tag: "link" | "script",
  kind: string,
  href: string,
  options?: object,
  precedence?: string,
  doc: Document | null = getDocument(),
): void {
  if (doc === null || doc.head === null) return;
  const safeHref = sanitizeResourceUrl(href);
  const skipAs = tag === "script" || kind === "stylesheet";
  const opts = options as { readonly as?: unknown; readonly crossOrigin?: unknown } | undefined;
  const cacheKey = `${kind}|${skipAs ? "" : String(opts?.as ?? "")}|${safeHref}|${String(opts?.crossOrigin ?? "")}|${precedence ?? ""}`;
  const cache = getCache(doc);
  if (cache.has(cacheKey)) return;
  cache.add(cacheKey);

  const el = doc.createElement(tag);
  if (tag === "link") {
    el.setAttribute("rel", kind);
    el.setAttribute("href", safeHref);
  } else {
    el.setAttribute("src", safeHref);
    if (kind === "script") el.setAttribute("async", "");
    else el.setAttribute("type", "module");
  }
  if (options !== undefined) {
    for (const [key, val] of Object.entries(options)) {
      if (key === "precedence" || (skipAs && key === "as")) continue;
      if (typeof val === "string") el.setAttribute(key.toLowerCase(), val);
    }
  }

  if (kind === "stylesheet" && precedence !== undefined) {
    insertStylesheetByPrecedence(doc.head, el, precedence);
  } else {
    doc.head.appendChild(el);
  }
}

export function prefetchDNS(href: string, doc?: Document): void {
  upsertHeadResource("link", "dns-prefetch", href, undefined, undefined, doc);
}

export function preconnect(href: string, options?: PreconnectOptions, doc?: Document): void {
  upsertHeadResource("link", "preconnect", href, options, undefined, doc);
}

export function preload(href: string, options: PreloadOptions, doc?: Document): void {
  upsertHeadResource("link", "preload", href, options, undefined, doc);
}

export function preloadModule(href: string, options?: PreloadModuleOptions, doc?: Document): void {
  upsertHeadResource("link", "modulepreload", href, options, undefined, doc);
}

export function preinit(href: string, options: PreinitOptions, doc?: Document): void {
  const isStyle = options.as === "style";
  upsertHeadResource(
    isStyle ? "link" : "script",
    isStyle ? "stylesheet" : "script",
    href,
    options,
    isStyle ? (options.precedence ?? "default") : undefined,
    doc,
  );
}

export function preinitModule(href: string, options?: PreinitModuleOptions, doc?: Document): void {
  upsertHeadResource("script", "module", href, options, undefined, doc);
}
