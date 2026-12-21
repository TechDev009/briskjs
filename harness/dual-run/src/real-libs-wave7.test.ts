// @vitest-environment happy-dom

import * as Collapsible from "@radix-ui/react-collapsible";
import * as Label from "@radix-ui/react-label";
import * as Separator from "@radix-ui/react-separator";
import * as Toggle from "@radix-ui/react-toggle";
import { createElement } from "@reactant/core";
import { createRoot, flushSync } from "@reactant/dom";
import { useInView } from "react-intersection-observer";
import QRCode from "react-qr-code";
import { useMediaQuery } from "react-responsive";
import { ClipLoader } from "react-spinners";
import TextareaAutosize from "react-textarea-autosize";
import useCounter from "react-use/esm/useCounter.js";
import useToggle from "react-use/esm/useToggle.js";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 7 (10 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched react-use (useToggle + useCounter)", () => {
    function Demo(): unknown {
      const [on, toggle] = useToggle(false);
      const [count, { inc, dec }] = useCounter(5);
      return createElement(
        "div",
        null,
        createElement("span", { id: "ru-state" }, `${on}:${count}`),
        createElement("button", { id: "ru-tog", onClick: toggle }, "T"),
        createElement("button", { id: "ru-inc", onClick: () => inc() }, "+"),
        createElement("button", { id: "ru-dec", onClick: () => dec() }, "-"),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Demo, null));
    flushSync();
    expect(container.querySelector("#ru-state")?.textContent).toBe("false:5");

    (container.querySelector("#ru-tog") as HTMLButtonElement).click();
    (container.querySelector("#ru-inc") as HTMLButtonElement).click();
    flushSync();
    expect(container.querySelector("#ru-state")?.textContent).toBe("true:6");

    (container.querySelector("#ru-dec") as HTMLButtonElement).click();
    flushSync();
    expect(container.querySelector("#ru-state")?.textContent).toBe("true:5");
    root.unmount();
  });

  it("runs unpatched react-textarea-autosize (renders controlled textarea)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(TextareaAutosize as unknown as (props: never) => unknown, {
        id: "ta-auto",
        value: "hello engine",
        minRows: 2,
        onChange: () => {},
      }),
    );
    flushSync();

    const ta = container.querySelector("#ta-auto") as HTMLTextAreaElement | null;
    expect(ta?.tagName).toBe("TEXTAREA");
    expect(ta?.value).toBe("hello engine");
    root.unmount();
  });

  it("runs unpatched react-intersection-observer (useInView attaches ref)", () => {
    function Observed(): unknown {
      const { ref, inView } = useInView();
      return createElement("div", { id: "io-box", ref }, inView ? "visible" : "hidden");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Observed, null));
    flushSync();

    expect(container.querySelector("#io-box")?.textContent).toBe("hidden");
    root.unmount();
  });

  it("runs unpatched react-qr-code (renders SVG QR matrix)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(QRCode as unknown as (props: never) => unknown, {
        value: "https://example.com",
        size: 128,
      }),
    );
    flushSync();

    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("width")).toBe("128");
    expect(svg?.querySelectorAll("path").length).toBeGreaterThan(0);
    root.unmount();
  });

  it("runs unpatched react-spinners (ClipLoader renders styled spinner)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(ClipLoader as unknown as (props: never) => unknown, {
        size: 32,
        color: "#0080ff",
        loading: true,
      }),
    );
    flushSync();

    const span = container.querySelector("span") as HTMLSpanElement | null;
    expect(span).not.toBeNull();
    expect(span?.style.width).toBe("32px");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-toggle (click toggles aria-pressed)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Toggle.Root as unknown as (props: never) => unknown,
        { id: "tg-btn", "aria-label": "Bold" },
        "B",
      ),
    );
    flushSync();

    const btn = container.querySelector("#tg-btn") as HTMLButtonElement;
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    btn.click();
    flushSync();
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-separator (renders accessible separator)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(Separator.Root as unknown as (props: never) => unknown, {
        id: "sep-el",
        orientation: "vertical",
      }),
    );
    flushSync();

    const sep = container.querySelector("#sep-el");
    expect(sep?.getAttribute("role")).toBe("separator");
    expect(sep?.getAttribute("aria-orientation")).toBe("vertical");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-collapsible (expands and collapses)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Collapsible.Root as unknown as (props: never) => unknown,
        null,
        createElement(
          Collapsible.Trigger as unknown as (props: never) => unknown,
          { id: "col-trig" },
          "More",
        ),
        createElement(
          Collapsible.Content as unknown as (props: never) => unknown,
          { id: "col-body" },
          "Secret content",
        ),
      ),
    );
    flushSync();

    const trig = container.querySelector("#col-trig") as HTMLButtonElement;
    expect(trig.getAttribute("aria-expanded")).toBe("false");
    trig.click();
    flushSync();
    expect(trig.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("#col-body")?.textContent).toBe("Secret content");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-label (renders associated label)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Label.Root as unknown as (props: never) => unknown,
        { htmlFor: "lbl-inp", id: "lbl-el" },
        "Username",
      ),
    );
    flushSync();

    const lbl = container.querySelector("#lbl-el");
    expect(lbl?.tagName).toBe("LABEL");
    expect(lbl?.getAttribute("for")).toBe("lbl-inp");
    expect(lbl?.textContent).toBe("Username");
    root.unmount();
  });

  it("runs unpatched react-responsive (useMediaQuery returns boolean)", () => {
    function Media(): unknown {
      const isWide = useMediaQuery({ query: "(min-width: 100px)" });
      return createElement("div", { id: "rr-out" }, typeof isWide);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Media, null));
    flushSync();

    expect(container.querySelector("#rr-out")?.textContent).toBe("boolean");
    root.unmount();
  });
});
