import { describe, expect, it } from "vitest";
import {
  DEFAULT_SECURITY_POLICY,
  STRICT_SECURITY_POLICY,
  SecurityViolationError,
  createSecuritySink,
  isSafePropKey,
} from "./policy.ts";

describe("createSecuritySink", () => {
  const strictSink = createSecuritySink(STRICT_SECURITY_POLICY);
  const blocked =
    "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')";

  it("by default replaces only javascript: URLs, as React does, and never throws", () => {
    const sink = createSecuritySink();
    for (const url of [
      "javascript:alert(1)",
      "  Ja\tVa\nScRiPt:alert(1)",
      "\u0000javascript:void(0)",
    ]) {
      expect(sink.sanitizeUrl(url, "href")).toBe(blocked);
    }
    for (const url of [
      "cursor://open",
      "blob:https://x/1",
      "data:text/html,x",
      "sms:+1",
      "vbscript:x",
    ]) {
      expect(sink.sanitizeUrl(url, "href")).toBe(url);
    }
    expect(() => sink.validatePropKey("__proto__")).toThrow(SecurityViolationError);
  });

  it("allows safe absolute and relative URLs", () => {
    expect(strictSink.sanitizeUrl("https://example.com/app", "href")).toBe(
      "https://example.com/app",
    );
    expect(strictSink.sanitizeUrl("/dashboard?tab=1", "href")).toBe("/dashboard?tab=1");
    expect(strictSink.sanitizeUrl("#section-2", "href")).toBe("#section-2");
    expect(strictSink.sanitizeUrl("mailto:team@example.com", "href")).toBe(
      "mailto:team@example.com",
    );
  });

  it("blocks javascript:, vbscript:, obfuscated, and data: URLs in strict mode", () => {
    const payloads = [
      "javascript:alert(1)",
      "  Ja\tVa\nScRiPt:alert(1)",
      "\u0000javascript:void(0)",
      "vbscript:msgbox(1)",
      "data:text/html,<script>alert(1)</script>",
    ];

    for (const payload of payloads) {
      expect(() => strictSink.sanitizeUrl(payload, "href")).toThrow(SecurityViolationError);
    }
  });

  it("neutralizes dangerous URLs to about:blank when strictThrowOnViolation is false", () => {
    const softSink = createSecuritySink({
      ...STRICT_SECURITY_POLICY,
      strictThrowOnViolation: false,
    });
    expect(softSink.sanitizeUrl("javascript:alert(1)", "href")).toBe("about:blank");
  });

  it("blocks prototype-pollution prop keys", () => {
    expect(isSafePropKey("className")).toBe(true);
    expect(isSafePropKey("__proto__")).toBe(false);
    expect(isSafePropKey("constructor")).toBe(false);
    expect(isSafePropKey("prototype")).toBe(false);

    expect(() => strictSink.validatePropKey("__proto__")).toThrow(SecurityViolationError);
  });

  it("allows raw HTML by default to match React and rejects it when allowRawHtml is false", () => {
    expect(strictSink.sanitizeHtml("<b>hi</b>")).toBe("<b>hi</b>");
    const lockedSink = createSecuritySink({
      ...DEFAULT_SECURITY_POLICY,
      allowRawHtml: false,
    });
    expect(() => lockedSink.sanitizeHtml("<b>hi</b>")).toThrow(SecurityViolationError);
  });
});
