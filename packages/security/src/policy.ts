import { EngineInvariantError } from "@graftdom/shared";
import type { SafePropKey, SafeUrl, TrustedHtml } from "./brands.ts";

export type SecurityViolationKind =
  | "dangerous_url"
  | "forbidden_prop_key"
  | "forged_element"
  | "untrusted_html";

export class SecurityViolationError extends EngineInvariantError {
  public override readonly name: string = "SecurityViolationError";
  public readonly kind: SecurityViolationKind;

  public constructor(kind: SecurityViolationKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface SecurityPolicy {
  /**
   * Schemes to allow; anything else is a violation. Absent, URLs follow React: only `javascript:` is
   * replaced, and rendering never fails.
   */
  readonly allowedUrlSchemes?: ReadonlySet<string>;
  /** Only read with `allowedUrlSchemes`. */
  readonly allowUnsafeDataUrls: boolean;
  readonly strictThrowOnViolation: boolean;
  readonly allowRawHtml?: boolean;
  readonly trustedHtmlSanitizer?: (rawHtml: string) => TrustedHtml;
}

export interface SecuritySink {
  sanitizeUrl(rawUrl: unknown, attrName: string, tag?: string): SafeUrl;
  validatePropKey(key: string): SafePropKey | null;
  sanitizeHtml(rawHtml: string): TrustedHtml;
}

const FORBIDDEN_PROP_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

// Lowercase: the DOM treats `HREF` and `formaction` the same as `href` and `formAction`.
const URL_ATTRS: ReadonlySet<string> = new Set([
  "href",
  "src",
  "action",
  "formaction",
  "xlinkhref",
  "xlink:href",
]);

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;
// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional control-char stripping for URL sanitization
const CTRL_WS_RE = /[\x00-\x20\x7f-\x9f]/g;

// React's replacement, word for word, so code that looks for it keeps working.
const BLOCKED_JAVASCRIPT_URL =
  "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')";

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  allowUnsafeDataUrls: false,
  strictThrowOnViolation: true,
  allowRawHtml: true,
};

/** Opt-in: a short list of URL schemes, and a throw on any other. */
export const STRICT_SECURITY_POLICY: SecurityPolicy = {
  ...DEFAULT_SECURITY_POLICY,
  allowedUrlSchemes: new Set(["http", "https", "mailto", "tel"]),
};

export function isUrlAttribute(attrName: string): boolean {
  return URL_ATTRS.has(attrName.toLowerCase());
}

/** Objects and arrays stringify into the attribute, so they need the same check as strings. */
export function needsUrlSanitizing(attrName: string, value: unknown, tag?: string): boolean {
  return (
    (typeof value === "string" || (typeof value === "object" && value !== null)) &&
    // `data` is only a URL on <object>; elsewhere it is an ordinary attribute.
    (isUrlAttribute(attrName) || (tag === "object" && attrName.toLowerCase() === "data"))
  );
}

export function isSafePropKey(key: string): key is SafePropKey {
  return !FORBIDDEN_PROP_KEYS.has(key);
}

export function createSecuritySink(policy: SecurityPolicy = DEFAULT_SECURITY_POLICY): SecuritySink {
  return {
    sanitizeUrl(input: unknown, attrName: string, tag?: string): SafeUrl {
      // Stringify once: a second `toString()` could return something else.
      const rawUrl = String(input);
      // Strip control characters and whitespace before scheme inspection
      // to defeat obfuscated payloads like "  ja\tvAscript:alert(1)".
      const url = rawUrl.replace(CTRL_WS_RE, "");
      const schemeMatch = SCHEME_RE.exec(url);

      if (!schemeMatch) {
        // Relative URLs ("/path", "./x", "#hash", "?q=1") have no scheme.
        return rawUrl as SafeUrl;
      }

      const scheme = (schemeMatch[1] ?? "").toLowerCase();
      const allowed = policy.allowedUrlSchemes;
      if (allowed === undefined) {
        return (scheme === "javascript" ? BLOCKED_JAVASCRIPT_URL : rawUrl) as SafeUrl;
      }
      if (allowed.has(scheme)) {
        return rawUrl as SafeUrl;
      }

      // An image may carry its own bytes: a browser never runs script from an `<img>`.
      if (tag === "img" && attrName.toLowerCase() === "src" && /^data:image\//i.test(url)) {
        return rawUrl as SafeUrl;
      }

      if (scheme === "data" && policy.allowUnsafeDataUrls) {
        return rawUrl as SafeUrl;
      }

      if (policy.strictThrowOnViolation) {
        throw new SecurityViolationError(
          "dangerous_url",
          `Blocked disallowed URL scheme "${scheme}:" in attribute "${attrName}".`,
        );
      }

      return "about:blank" as SafeUrl;
    },

    validatePropKey(key: string): SafePropKey | null {
      if (isSafePropKey(key)) {
        return key;
      }
      if (policy.strictThrowOnViolation) {
        throw new SecurityViolationError(
          "forbidden_prop_key",
          `Blocked prototype-pollution prop key "${key}".`,
        );
      }
      return null;
    },

    sanitizeHtml(rawHtml: string): TrustedHtml {
      if (policy.trustedHtmlSanitizer) {
        return policy.trustedHtmlSanitizer(rawHtml);
      }
      if (policy.allowRawHtml !== false) {
        return rawHtml as TrustedHtml;
      }
      throw new SecurityViolationError(
        "untrusted_html",
        "Refused raw HTML sink without a configured Trusted Types / sanitizer policy.",
      );
    },
  };
}
