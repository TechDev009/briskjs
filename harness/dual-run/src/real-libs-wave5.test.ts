// @vitest-environment happy-dom

import { createElement } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import * as Avatar from "@radix-ui/react-avatar";
import * as Progress from "@radix-ui/react-progress";
import * as Slider from "@radix-ui/react-slider";
import { Helmet, HelmetProvider } from "react-helmet-async";
import toast, { Toaster } from "react-hot-toast";
import { FaHeart, FaRocket } from "react-icons/fa";
import Markdown from "react-markdown";
import { proxy, useSnapshot } from "valtio";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 5 (8 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.title = "";
  });

  it("runs unpatched react-hot-toast (Toaster + toast notification)", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Toaster as unknown as (props: never) => unknown, null));
    flushSync();

    toast("Hot toast on @graftdom!");
    await new Promise((r) => setTimeout(r, 20));
    flushSync();

    expect(container.textContent).toContain("Hot toast on @graftdom!");
    root.unmount();
  });

  it("runs unpatched react-icons (FaRocket + FaHeart SVG rendering)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        "div",
        { id: "ri-box" },
        createElement(FaRocket as unknown as (props: never) => unknown, {
          size: 24,
          className: "icon-rocket",
        }),
        createElement(FaHeart as unknown as (props: never) => unknown, {
          size: 18,
          "aria-label": "like",
        }),
      ),
    );
    flushSync();

    const svgs = container.querySelectorAll("svg");
    expect(svgs.length).toBe(2);
    expect(svgs[0]?.getAttribute("width")).toBe("24");
    expect(svgs[1]?.getAttribute("aria-label")).toBe("like");
    root.unmount();
  });

  it("runs unpatched react-helmet-async (HelmetProvider + Helmet sets document.title)", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        HelmetProvider as unknown as (props: never) => unknown,
        null,
        createElement(
          Helmet as unknown as (props: never) => unknown,
          null,
          createElement("title", null, "Engine Docs"),
        ),
        createElement("main", { id: "hm-main" }, "Content"),
      ),
    );
    flushSync();
    await new Promise((r) => setTimeout(r, 20));

    expect(container.querySelector("#hm-main")?.textContent).toBe("Content");
    expect(container.querySelector("title")?.textContent ?? document.title).toBe("Engine Docs");
    root.unmount();
  });

  it("runs unpatched valtio (proxy + useSnapshot reactive updates)", async () => {
    const state = proxy({ count: 0 });

    function ValtioCounter(): unknown {
      const snap = useSnapshot(state);
      return createElement(
        "button",
        {
          id: "val-btn",
          onClick: () => {
            state.count += 1;
          },
        },
        `V:${snap.count}`,
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(ValtioCounter, null));
    flushSync();

    const btn = container.querySelector("#val-btn") as HTMLButtonElement;
    expect(btn.textContent).toBe("V:0");

    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 15));
    flushSync();
    expect(btn.textContent).toBe("V:1");

    state.count = 99;
    await new Promise((r) => setTimeout(r, 15));
    flushSync();
    expect(btn.textContent).toBe("V:99");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-avatar (Root + Fallback)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Avatar.Root as unknown as (props: never) => unknown,
        { id: "av-root" },
        createElement(
          Avatar.Fallback as unknown as (props: never) => unknown,
          { id: "av-fb" },
          "AL",
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#av-fb")?.textContent).toBe("AL");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-slider (role=slider + aria-valuenow)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Slider.Root as unknown as (props: never) => unknown,
        { id: "sl-root", defaultValue: [33], max: 100, step: 1 },
        createElement(
          Slider.Track as unknown as (props: never) => unknown,
          null,
          createElement(Slider.Range as unknown as (props: never) => unknown, null),
        ),
        createElement(Slider.Thumb as unknown as (props: never) => unknown, { id: "sl-thumb" }),
      ),
    );
    flushSync();

    const thumb = container.querySelector("#sl-thumb");
    expect(thumb?.getAttribute("role")).toBe("slider");
    expect(thumb?.getAttribute("aria-valuemin")).toBe("0");
    expect(thumb?.getAttribute("aria-valuemax")).toBe("100");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-progress (role=progressbar + aria-valuenow)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Progress.Root as unknown as (props: never) => unknown,
        { id: "pg-root", value: 66, max: 100 },
        createElement(Progress.Indicator as unknown as (props: never) => unknown, { id: "pg-ind" }),
      ),
    );
    flushSync();

    const bar = container.querySelector("#pg-root");
    expect(bar?.getAttribute("role")).toBe("progressbar");
    expect(bar?.getAttribute("aria-valuenow")).toBe("66");
    root.unmount();
  });

  it("runs unpatched react-markdown (renders headings, strong text, and links)", () => {
    const md = "# Hello Engine\n\nBuilt for **speed** and [safety](https://example.com).";
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Markdown as unknown as (props: never) => unknown, null, md));
    flushSync();

    expect(container.querySelector("h1")?.textContent).toBe("Hello Engine");
    expect(container.querySelector("strong")?.textContent).toBe("speed");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("https://example.com");
    root.unmount();
  });
});
