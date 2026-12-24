// @vitest-environment happy-dom
import { decodeReply, encodeReply } from "@graftdom/compat/rsc";
import { createElement } from "@graftdom/core";
import { createDomCompiledBlockFactory } from "@graftdom/dom";
import { createRoot } from "@graftdom/dom/client";
import { renderToString } from "@graftdom/dom/server";
import {
  DEFAULT_SECURITY_POLICY,
  STRICT_SECURITY_POLICY,
  SecurityViolationError,
  createSecuritySink,
} from "@graftdom/security";
import { afterEach, describe, expect, it } from "vitest";

const DANGEROUS_URLS: readonly string[] = [
  "javascript:alert(1)",
  "JAVASCRIPT:alert(1)",
  "  ja\tvA\nscript:alert(1)",
  "vbscript:msgbox(1)",
  "data:text/html,<script>alert(1)</script>",
  "\u0000javascript:alert(1)",
  "java\rscript:void(0)",
];

const FORBIDDEN_KEYS: readonly string[] = ["__proto__", "constructor", "prototype"];

describe("Adversarial security fuzzing across SSR, DOM, Block, and RSC sinks", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("blocks every obfuscated dangerous URL across SSR, DOM, compiled block spread, and RSC reply codecs under the strict policy", () => {
    const strict = { securityPolicy: STRICT_SECURITY_POLICY };
    const urlAttrs = ["href", "src", "action", "formAction"] as const;
    const blockFactory = createDomCompiledBlockFactory(
      "<a></a>",
      [{ kind: "spread", path: [] }],
      createSecuritySink(STRICT_SECURITY_POLICY),
    );

    for (const url of DANGEROUS_URLS) {
      for (const attr of urlAttrs) {
        // SSR
        expect(() => renderToString(createElement("a", { [attr]: url }, "x"), strict)).toThrow(
          SecurityViolationError,
        );

        // DOM client
        const host = document.createElement("div");
        const root = createRoot(host, strict);
        expect(() => root.render(createElement("a", { [attr]: url }, "x"))).toThrow(
          SecurityViolationError,
        );
        root.unmount();

        // Compiled block spread slot
        const block = blockFactory([{ [attr]: url }]);
        expect(() => block.mount(document.createElement("div"), null)).toThrow(
          SecurityViolationError,
        );
      }

      // RSC Flight decodeReply
      const forgedPayload = JSON.stringify({ $: "el", t: "a", p: { href: url }, k: null });
      expect(() => decodeReply(forgedPayload, strict)).toThrow(SecurityViolationError);
    }
  });

  it("blocks prototype-pollution keys across SSR, DOM, block spreads, and RSC encode/decode", () => {
    const blockFactory = createDomCompiledBlockFactory("<div></div>", [
      { kind: "spread", path: [] },
    ]);

    for (const badKey of FORBIDDEN_KEYS) {
      const props = Object.create(null) as Record<string, unknown>;
      props[badKey] = "polluted";

      expect(() => renderToString(createElement("div", props))).toThrow(SecurityViolationError);

      const host = document.createElement("div");
      const root = createRoot(host);
      expect(() => root.render(createElement("div", props))).toThrow(SecurityViolationError);
      root.unmount();

      const block = blockFactory([props]);
      expect(() => block.mount(document.createElement("div"), null)).toThrow(
        SecurityViolationError,
      );

      expect(() => encodeReply(props)).toThrow(SecurityViolationError);
      expect(() => decodeReply(`{"${badKey}":{"polluted":true}}`)).toThrow(SecurityViolationError);
    }
  });

  it("refuses dangerouslySetInnerHTML across SSR, DOM, and compiled block html slots when allowRawHtml is false", () => {
    const payloads = [
      "<img src=x onerror=alert(1)>",
      "<script>alert(1)</script>",
      "<svg/onload=1>",
    ];
    const lockedPolicy = { ...DEFAULT_SECURITY_POLICY, allowRawHtml: false };
    const lockedSink = createSecuritySink(lockedPolicy);
    const blockFactory = createDomCompiledBlockFactory(
      "<div></div>",
      [{ kind: "html", path: [] }],
      lockedSink,
    );

    for (const raw of payloads) {
      expect(() =>
        renderToString(createElement("div", { dangerouslySetInnerHTML: { __html: raw } }), {
          securityPolicy: lockedPolicy,
        }),
      ).toThrow(SecurityViolationError);

      const host = document.createElement("div");
      const root = createRoot(host, { securityPolicy: lockedPolicy });
      expect(() =>
        root.render(createElement("div", { dangerouslySetInnerHTML: { __html: raw } })),
      ).toThrow(SecurityViolationError);
      root.unmount();

      const block = blockFactory([{ __html: raw }]);
      expect(() => block.mount(document.createElement("div"), null)).toThrow(
        SecurityViolationError,
      );
    }
  });
});
