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
  attrs: Readonly<Record<string, string | undefined>>,
  precedence?: string,
  doc: Document | null = getDocument(),
): void {
  if (doc === null || doc.head === null) return;
  const safeHref = sanitizeResourceUrl(href);
  const cacheKey = `${kind}|${attrs["as"] ?? ""}|${safeHref}|${attrs["crossorigin"] ?? ""}|${precedence ?? ""}`;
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
  for (const key in attrs) {
    const val = Object.hasOwn(attrs, key) ? attrs[key] : undefined;
    if (val !== undefined) el.setAttribute(key, val);
  }

  if (kind === "stylesheet" && precedence !== undefined) {
    insertStylesheetByPrecedence(doc.head, el, precedence);
  } else {
    doc.head.appendChild(el);
  }
}

export function prefetchDNS(href: string, doc?: Document): void {
  upsertHeadResource("link", "dns-prefetch", href, {}, undefined, doc);
}

export function preconnect(href: string, options?: PreconnectOptions, doc?: Document): void {
  upsertHeadResource(
    "link",
    "preconnect",
    href,
    { crossorigin: options?.crossOrigin },
    undefined,
    doc,
  );
}

export function preload(href: string, options: PreloadOptions, doc?: Document): void {
  upsertHeadResource(
    "link",
    "preload",
    href,
    {
      as: options.as,
      crossorigin: options.crossOrigin,
      integrity: options.integrity,
      nonce: options.nonce,
      type: options.type,
      fetchpriority: options.fetchPriority,
      imagesrcset: options.imageSrcSet,
      imagesizes: options.imageSizes,
      media: options.media,
    },
    undefined,
    doc,
  );
}

export function preloadModule(href: string, options?: PreloadModuleOptions, doc?: Document): void {
  upsertHeadResource(
    "link",
    "modulepreload",
    href,
    {
      as: options?.as,
      crossorigin: options?.crossOrigin,
      integrity: options?.integrity,
      nonce: options?.nonce,
    },
    undefined,
    doc,
  );
}

export function preinit(href: string, options: PreinitOptions, doc?: Document): void {
  const attrs = {
    crossorigin: options.crossOrigin,
    integrity: options.integrity,
    nonce: options.nonce,
    fetchpriority: options.fetchPriority,
  };
  if (options.as === "style") {
    upsertHeadResource("link", "stylesheet", href, attrs, options.precedence ?? "default", doc);
    return;
  }
  upsertHeadResource("script", "script", href, attrs, undefined, doc);
}

export function preinitModule(href: string, options?: PreinitModuleOptions, doc?: Document): void {
  upsertHeadResource(
    "script",
    "module",
    href,
    {
      crossorigin: options?.crossOrigin,
      integrity: options?.integrity,
      nonce: options?.nonce,
    },
    undefined,
    doc,
  );
}
