// @vitest-environment happy-dom

import { flip, offset, useFloating } from "@floating-ui/react";
import { createElement, useState } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { HexColorPicker } from "react-colorful";
import { useDropzone } from "react-dropzone";
import { useHotkeys } from "react-hotkeys-hook";
import { NumericFormat } from "react-number-format";
import { Group, Panel, Separator } from "react-resizable-panels";
import { Virtuoso } from "react-virtuoso";
import { useDebounce } from "use-debounce";
import { useCounter } from "usehooks-ts";
import { afterEach, describe, expect, it } from "vitest";
import { Link, Route, Switch } from "wouter";

describe("Real unpatched npm library compatibility — Wave 6 (9 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    window.history.replaceState(null, "", "/");
  });

  it("runs unpatched wouter (Switch + Route + Link navigation)", () => {
    window.history.replaceState(null, "", "/about");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        "div",
        null,
        createElement(Link as unknown as (props: never) => unknown, { href: "/home" }, "Home"),
        createElement(
          Switch as unknown as (props: never) => unknown,
          null,
          createElement(
            Route as unknown as (props: never) => unknown,
            { path: "/about" },
            createElement("h1", { id: "w-page" }, "About Page"),
          ),
          createElement(
            Route as unknown as (props: never) => unknown,
            { path: "/home" },
            createElement("h1", { id: "w-page" }, "Home Page"),
          ),
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#w-page")?.textContent).toBe("About Page");
    expect(container.querySelector("a")?.getAttribute("href")).toBe("/home");
    root.unmount();
  });

  it("runs unpatched use-debounce (delays state update until timeout)", async () => {
    let setVal: (v: string) => void = () => {};
    function SearchBox(): unknown {
      const [text, setText] = useState("init");
      setVal = setText;
      const [debounced] = useDebounce(text, 20);
      return createElement("span", { id: "deb-out" }, debounced);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(SearchBox, null));
    flushSync();
    expect(container.querySelector("#deb-out")?.textContent).toBe("init");

    setVal("updated");
    flushSync();
    expect(container.querySelector("#deb-out")?.textContent).toBe("init");

    await new Promise((r) => setTimeout(r, 45));
    flushSync();
    expect(container.querySelector("#deb-out")?.textContent).toBe("updated");
    root.unmount();
  });

  it("runs unpatched react-hotkeys-hook (triggers callback on matching keydown)", async () => {
    let hits = 0;
    function KeyListener(): unknown {
      useHotkeys("k", () => {
        hits += 1;
      });
      return createElement("div", { id: "hk-box" }, "listening");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(KeyListener, null));
    flushSync();
    await new Promise((r) => setTimeout(r, 15));

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", bubbles: true }));
    expect(hits).toBe(1);
    root.unmount();
  });

  it("runs unpatched react-dropzone (renders accessible drop root + file input)", () => {
    function Drop(): unknown {
      const { getRootProps, getInputProps } = useDropzone();
      return createElement(
        "div",
        Object.assign({ id: "dz-root" }, getRootProps()),
        createElement("input", {
          id: "dz-inp",
          ...(getInputProps() as Record<string, unknown>),
        }),
        "Drop files",
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Drop, null));
    flushSync();

    const inp = container.querySelector("#dz-inp") as HTMLInputElement | null;
    expect(inp?.getAttribute("type")).toBe("file");
    expect(container.querySelector("#dz-root")?.getAttribute("role")).toBe("presentation");
    root.unmount();
  });

  it("runs unpatched react-number-format (formats currency numeric value)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(NumericFormat as unknown as (props: never) => unknown, {
        id: "nf-inp",
        value: 12345.67,
        thousandSeparator: ",",
        prefix: "$",
      }),
    );
    flushSync();

    const inp = container.querySelector("#nf-inp") as HTMLInputElement | null;
    expect(inp?.value).toBe("$12,345.67");
    root.unmount();
  });

  it("runs unpatched @floating-ui/react (useFloating computes refs & styles)", () => {
    function Tooltip(): unknown {
      const { refs, floatingStyles } = useFloating({
        open: true,
        middleware: [offset(8), flip()],
      });
      return createElement(
        "div",
        null,
        createElement("button", { id: "fl-ref", ref: refs.setReference }, "Anchor"),
        createElement("div", { id: "fl-pop", ref: refs.setFloating, style: floatingStyles }, "Tip"),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Tooltip, null));
    flushSync();

    const pop = container.querySelector("#fl-pop") as HTMLDivElement | null;
    expect(pop?.textContent).toBe("Tip");
    expect(pop?.style.position).toBe("absolute");
    root.unmount();
  });

  it("runs unpatched react-colorful (HexColorPicker renders interactive slider)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(HexColorPicker as unknown as (props: never) => unknown, {
        color: "#ff0000",
        onChange: () => {},
      }),
    );
    flushSync();

    expect(container.querySelector(".react-colorful")).not.toBeNull();
    expect(container.querySelectorAll('[role="slider"]').length).toBeGreaterThanOrEqual(2);
    root.unmount();
  });

  it("runs unpatched usehooks-ts (useCounter increment/decrement/reset)", () => {
    function Counter(): unknown {
      const { count, increment, decrement, reset } = useCounter(10);
      return createElement(
        "div",
        null,
        createElement("span", { id: "uh-val" }, String(count)),
        createElement("button", { id: "uh-inc", onClick: increment }, "+"),
        createElement("button", { id: "uh-dec", onClick: decrement }, "-"),
        createElement("button", { id: "uh-rst", onClick: reset }, "0"),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Counter, null));
    flushSync();
    expect(container.querySelector("#uh-val")?.textContent).toBe("10");

    (container.querySelector("#uh-inc") as HTMLButtonElement).click();
    flushSync();
    expect(container.querySelector("#uh-val")?.textContent).toBe("11");

    (container.querySelector("#uh-dec") as HTMLButtonElement).click();
    flushSync();
    expect(container.querySelector("#uh-val")?.textContent).toBe("10");

    (container.querySelector("#uh-inc") as HTMLButtonElement).click();
    flushSync();
    (container.querySelector("#uh-rst") as HTMLButtonElement).click();
    flushSync();
    expect(container.querySelector("#uh-val")?.textContent).toBe("10");
    root.unmount();
  });

  it("runs unpatched react-virtuoso (Virtuoso mounts virtual scroller shell)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(Virtuoso as unknown as (props: never) => unknown, {
        style: { height: "300px" },
        totalCount: 500,
        itemContent: (index: number) =>
          createElement("div", { className: "v-row" }, `Row ${index}`),
      }),
    );
    flushSync();

    expect(container.querySelector('[data-testid="virtuoso-scroller"]')).not.toBeNull();
    root.unmount();
  });

  it("runs unpatched react-resizable-panels (Group + Panel + Separator)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Group as unknown as (props: never) => unknown,
        { orientation: "horizontal", id: "rp-group" },
        createElement(Panel as unknown as (props: never) => unknown, { id: "rp-left" }, "Left"),
        createElement(Separator as unknown as (props: never) => unknown, { id: "rp-sep" }),
        createElement(Panel as unknown as (props: never) => unknown, { id: "rp-right" }, "Right"),
      ),
    );
    flushSync();

    expect(container.textContent).toContain("Left");
    expect(container.textContent).toContain("Right");
    expect(container.querySelector('[role="separator"]')).not.toBeNull();
    root.unmount();
  });
});
