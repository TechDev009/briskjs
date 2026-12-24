// @vitest-environment happy-dom

import { createElement } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { DEFAULT_SECURITY_POLICY, type TrustedHtml } from "@graftdom/security";
import * as AspectRatio from "@radix-ui/react-aspect-ratio";
import * as RadioGroup from "@radix-ui/react-radio-group";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import OtpInput from "react-otp-input";
import Balancer from "react-wrap-balancer";
import { createContext, useContextSelector } from "use-context-selector";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 8 (8 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched @radix-ui/react-radio-group (click selects option)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        RadioGroup.Root as unknown as (props: never) => unknown,
        { defaultValue: "a", "aria-label": "Choice" },
        createElement(RadioGroup.Item as unknown as (props: never) => unknown, {
          id: "rg-a",
          value: "a",
        }),
        createElement(RadioGroup.Item as unknown as (props: never) => unknown, {
          id: "rg-b",
          value: "b",
        }),
      ),
    );
    flushSync();

    const a = container.querySelector("#rg-a") as HTMLButtonElement;
    const b = container.querySelector("#rg-b") as HTMLButtonElement;
    expect(a.getAttribute("aria-checked")).toBe("true");
    expect(b.getAttribute("aria-checked")).toBe("false");

    b.click();
    flushSync();
    expect(a.getAttribute("aria-checked")).toBe("false");
    expect(b.getAttribute("aria-checked")).toBe("true");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-toggle-group (click toggles active item)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        ToggleGroup.Root as unknown as (props: never) => unknown,
        { type: "single", defaultValue: "left" },
        createElement(
          ToggleGroup.Item as unknown as (props: never) => unknown,
          { id: "tg-l", value: "left" },
          "L",
        ),
        createElement(
          ToggleGroup.Item as unknown as (props: never) => unknown,
          { id: "tg-r", value: "right" },
          "R",
        ),
      ),
    );
    flushSync();

    const left = container.querySelector("#tg-l") as HTMLButtonElement;
    const right = container.querySelector("#tg-r") as HTMLButtonElement;
    expect(left.getAttribute("data-state")).toBe("on");
    expect(right.getAttribute("data-state")).toBe("off");

    right.click();
    flushSync();
    expect(left.getAttribute("data-state")).toBe("off");
    expect(right.getAttribute("data-state")).toBe("on");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-scroll-area (mounts viewport & content)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    // Radix ScrollArea injects an inline <style dangerouslySetInnerHTML> to hide native scrollbars.
    const root = createRoot(container, {
      securityPolicy: {
        ...DEFAULT_SECURITY_POLICY,
        trustedHtmlSanitizer: (raw) => raw as TrustedHtml,
      },
    });
    root.render(
      createElement(
        ScrollArea.Root as unknown as (props: never) => unknown,
        { id: "sa-root" },
        createElement(
          ScrollArea.Viewport as unknown as (props: never) => unknown,
          { id: "sa-vp" },
          createElement("div", { id: "sa-body" }, "Scrollable"),
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#sa-body")?.textContent).toBe("Scrollable");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-aspect-ratio (sets padding-bottom ratio wrapper)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        AspectRatio.Root as unknown as (props: never) => unknown,
        { ratio: 16 / 9 },
        createElement("div", { id: "ar-child" }, "16:9"),
      ),
    );
    flushSync();

    const wrapper = container.querySelector("[data-radix-aspect-ratio-wrapper]") as HTMLElement;
    expect(wrapper).not.toBeNull();
    expect(container.querySelector("#ar-child")?.textContent).toBe("16:9");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-visually-hidden (renders sr-only span)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        VisuallyHidden.Root as unknown as (props: never) => unknown,
        null,
        "Screen reader label",
      ),
    );
    flushSync();

    const span = container.querySelector("span") as HTMLSpanElement;
    expect(span.textContent).toBe("Screen reader label");
    expect(span.style.position).toBe("absolute");
    root.unmount();
  });

  it("runs unpatched react-otp-input (renders controlled multi-digit inputs)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(OtpInput as unknown as (props: never) => unknown, {
        value: "1234",
        onChange: () => {},
        numInputs: 4,
        renderInput: (props: Record<string, unknown>) => createElement("input", props),
      }),
    );
    flushSync();

    const inputs = Array.from(container.querySelectorAll("input"));
    expect(inputs.length).toBe(4);
    expect(inputs.map((i) => i.value).join("")).toBe("1234");
    root.unmount();
  });

  it("runs unpatched react-wrap-balancer (renders balanced heading text)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    // react-wrap-balancer injects an inline <style>/<script> via dangerouslySetInnerHTML.
    const root = createRoot(container, {
      securityPolicy: {
        ...DEFAULT_SECURITY_POLICY,
        trustedHtmlSanitizer: (raw) => raw as TrustedHtml,
      },
    });
    root.render(
      createElement(
        Balancer as unknown as (props: never) => unknown,
        null,
        "Balanced Typography Headline",
      ),
    );
    flushSync();

    expect(container.textContent).toContain("Balanced Typography Headline");
    root.unmount();
  });

  it("runs unpatched use-context-selector (reads selected slice from context)", () => {
    const Ctx = createContext<{ a: number; b: string }>({ a: 1, b: "ok" });
    function Reader(): unknown {
      const a = useContextSelector(Ctx, (v) => v.a);
      const b = useContextSelector(Ctx, (v) => v.b);
      return createElement("div", { id: "ucs-out" }, `${a}:${b}`);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Ctx.Provider as unknown as (props: never) => unknown,
        { value: { a: 42, b: "fast" } },
        createElement(Reader, null),
      ),
    );
    flushSync();

    expect(container.querySelector("#ucs-out")?.textContent).toBe("42:fast");
    root.unmount();
  });
});
