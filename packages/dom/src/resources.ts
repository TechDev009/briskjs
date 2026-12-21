import { type SecurityPolicy, createSecuritySink } from "@reactant/security";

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

function sanitizeResourceUrl(href: string, policy?: SecurityPolicy): string {
  if (policy !== undefined) {
    return createSecuritySink(policy).sanitizeUrl(href, "href");
  }
  if (defaultResourceSink === undefined) {
    defaultResourceSink = createSecuritySink();
  }
  return defaultResourceSink.sanitizeUrl(href, "href");
}

function setOptionalAttr(link: Element, name: string, value: string | undefined): void {
  if (value !== undefined) {
    link.setAttribute(name, value);
  }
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

function upsertHeadLink(
  rel: string,
  href: string,
  attrs: Readonly<Record<string, string | undefined>>,
  precedence?: string,
  doc: Document | null = getDocument(),
): void {
  if (doc === null || doc.head === null) return;
  const safeHref = sanitizeResourceUrl(href);
  const cacheKey = `${rel}|${attrs["as"] ?? ""}|${safeHref}|${attrs["crossorigin"] ?? ""}|${precedence ?? ""}`;
  const cache = getCache(doc);
  if (cache.has(cacheKey)) return;
  cache.add(cacheKey);

  const link = doc.createElement("link");
  link.setAttribute("rel", rel);
  link.setAttribute("href", safeHref);
  for (const key in attrs) {
    if (Object.hasOwn(attrs, key)) {
      setOptionalAttr(link, key, attrs[key]);
    }
  }

  if (rel === "stylesheet" && precedence !== undefined) {
    insertStylesheetByPrecedence(doc.head, link, precedence);
  } else {
    doc.head.appendChild(link);
  }
}

export function prefetchDNS(href: string, doc?: Document): void {
  upsertHeadLink("dns-prefetch", href, {}, undefined, doc);
}

export function preconnect(href: string, options?: PreconnectOptions, doc?: Document): void {
  upsertHeadLink("preconnect", href, { crossorigin: options?.crossOrigin }, undefined, doc);
}

export function preload(href: string, options: PreloadOptions, doc?: Document): void {
  upsertHeadLink(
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
  upsertHeadLink(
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
  if (options.as === "style") {
    upsertHeadLink(
      "stylesheet",
      href,
      {
        crossorigin: options.crossOrigin,
        integrity: options.integrity,
        nonce: options.nonce,
        fetchpriority: options.fetchPriority,
      },
      options.precedence ?? "default",
      doc,
    );
    return;
  }

  const targetDoc = doc ?? getDocument();
  if (targetDoc === null || targetDoc.head === null) return;
  const safeHref = sanitizeResourceUrl(href);
  const cacheKey = `script|${safeHref}|${options.crossOrigin ?? ""}`;
  const cache = getCache(targetDoc);
  if (cache.has(cacheKey)) return;
  cache.add(cacheKey);

  const script = targetDoc.createElement("script");
  script.setAttribute("src", safeHref);
  script.setAttribute("async", "");
  setOptionalAttr(script, "crossorigin", options.crossOrigin);
  setOptionalAttr(script, "integrity", options.integrity);
  setOptionalAttr(script, "nonce", options.nonce);
  setOptionalAttr(script, "fetchpriority", options.fetchPriority);
  targetDoc.head.appendChild(script);
}

export function preinitModule(href: string, options?: PreinitModuleOptions, doc?: Document): void {
  const targetDoc = doc ?? getDocument();
  if (targetDoc === null || targetDoc.head === null) return;
  const safeHref = sanitizeResourceUrl(href);
  const cacheKey = `module|${safeHref}|${options?.crossOrigin ?? ""}`;
  const cache = getCache(targetDoc);
  if (cache.has(cacheKey)) return;
  cache.add(cacheKey);

  const script = targetDoc.createElement("script");
  script.setAttribute("type", "module");
  script.setAttribute("src", safeHref);
  setOptionalAttr(script, "crossorigin", options?.crossOrigin);
  setOptionalAttr(script, "integrity", options?.integrity);
  setOptionalAttr(script, "nonce", options?.nonce);
  targetDoc.head.appendChild(script);
}
