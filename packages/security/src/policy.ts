import { EngineInvariantError } from "@reactant/shared";
import type { SafePropKey, SafeUrl, TrustedHtml } from "./brands.ts";

export type SecurityViolationKind = "dangerous_url" | "forbidden_prop_key" | "untrusted_html";

export class SecurityViolationError extends EngineInvariantError {
  public override readonly name: string = "SecurityViolationError";
  public readonly kind: SecurityViolationKind;

  public constructor(kind: SecurityViolationKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface SecurityPolicy {
  readonly allowedUrlSchemes: ReadonlySet<string>;
  readonly allowUnsafeDataUrls: boolean;
  readonly strictThrowOnViolation: boolean;
  readonly trustedHtmlSanitizer?: (rawHtml: string) => TrustedHtml;
}

export interface SecuritySink {
  sanitizeUrl(rawUrl: string, attrName: string): SafeUrl;
  validatePropKey(key: string): SafePropKey | null;
  sanitizeHtml(rawHtml: string): TrustedHtml;
}

const FORBIDDEN_PROP_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const URL_ATTRS: ReadonlySet<string> = new Set([
  "href",
  "src",
  "action",
  "formAction",
  "xlinkHref",
]);

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/i;

function stripControlAndWhitespace(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f)) continue;
    out += input[i] ?? "";
  }
  return out;
}

export const DEFAULT_SECURITY_POLICY: SecurityPolicy = {
  allowedUrlSchemes: new Set(["http", "https", "mailto", "tel"]),
  allowUnsafeDataUrls: false,
  strictThrowOnViolation: true,
};

export function isUrlAttribute(attrName: string): boolean {
  return URL_ATTRS.has(attrName);
}

export function isSafePropKey(key: string): key is SafePropKey {
  return !FORBIDDEN_PROP_KEYS.has(key);
}

export function createSecuritySink(policy: SecurityPolicy = DEFAULT_SECURITY_POLICY): SecuritySink {
  return {
    sanitizeUrl(rawUrl: string, attrName: string): SafeUrl {
      // Strip control characters and whitespace before scheme inspection
      // to defeat obfuscated payloads like "  ja\tvAscript:alert(1)".
      const normalized = stripControlAndWhitespace(rawUrl);
      const schemeMatch = SCHEME_RE.exec(normalized);

      if (!schemeMatch) {
        // Relative URLs ("/path", "./x", "#hash", "?q=1") have no scheme.
        return rawUrl as SafeUrl;
      }

      const scheme = (schemeMatch[1] ?? "").toLowerCase();
      if (policy.allowedUrlSchemes.has(scheme)) {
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
      throw new SecurityViolationError(
        "untrusted_html",
        "Refused raw HTML sink without a configured Trusted Types / sanitizer policy.",
      );
    },
  };
}
