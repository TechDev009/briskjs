import { describe, expect, it } from "vitest";
import {
  DEFAULT_SECURITY_POLICY,
  STRICT_SECURITY_POLICY,
  SecurityViolationError,
  createSecuritySink,
} from "./policy.ts";

describe("SecuritySink XSS & prototype-pollution fuzz suite", () => {
  const strictSink = createSecuritySink(STRICT_SECURITY_POLICY);

  it("blocks 100+ obfuscated dangerous URI payloads", () => {
    const schemes = ["javascript", "vbscript", "data", "JAVASCRIPT", "JaVaScRiPt", "VbScRiPt"];
    const prefixes = ["", " ", "\t", "\n", "\r", "\u0000", "\u000b", "\u001f", "  \t\n"];
    const separators = [":", "\t:", "\n:", "\u0000:"];
    const payloads = ["alert(1)", "void(0)", "text/html,<svg/onload=alert(1)>"];

    let tested = 0;
    for (const scheme of schemes) {
      for (const prefix of prefixes) {
        for (const sep of separators) {
          for (const body of payloads) {
            const candidate = `${prefix}${scheme}${sep}${body}`;
            expect(() => strictSink.sanitizeUrl(candidate, "href")).toThrow(SecurityViolationError);
            tested += 1;
          }
        }
      }
    }
    expect(tested).toBeGreaterThan(100);
  });

  it("blocks every prototype-pollution prop key and allows safe keys", () => {
    for (const dangerous of ["__proto__", "constructor", "prototype"]) {
      expect(() => strictSink.validatePropKey(dangerous)).toThrow(SecurityViolationError);
    }
    for (const safe of ["id", "className", "aria-label", "data-testid", "onClick"]) {
      expect(strictSink.validatePropKey(safe)).toBe(safe);
    }
  });

  it("rejects raw HTML injection vectors when allowRawHtml is false and no sanitizer is supplied", () => {
    const lockedSink = createSecuritySink({
      ...DEFAULT_SECURITY_POLICY,
      allowRawHtml: false,
    });
    const htmlPayloads = [
      "<img src=x onerror=alert(1)>",
      "<svg onload=alert(1)>",
      "<script>fetch('https://evil.example')</script>",
      "<iframe srcdoc='<script>alert(1)</script>'></iframe>",
    ];
    for (const payload of htmlPayloads) {
      expect(() => lockedSink.sanitizeHtml(payload)).toThrow(SecurityViolationError);
    }
  });

  it("blocks dangerous xlinkHref and formAction URLs including 0x7f-0x9f control chars", () => {
    for (const attr of ["xlinkHref", "formAction", "src", "action"]) {
      expect(() => strictSink.sanitizeUrl("java\u007fscript:alert(1)", attr)).toThrow(
        SecurityViolationError,
      );
      expect(() => strictSink.sanitizeUrl("\u0085vbscript:msgbox(1)", attr)).toThrow(
        SecurityViolationError,
      );
      expect(strictSink.sanitizeUrl("/relative/path?x=1", attr)).toBe("/relative/path?x=1");
    }
  });
});
