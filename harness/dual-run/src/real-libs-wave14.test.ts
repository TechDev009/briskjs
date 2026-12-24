// @vitest-environment happy-dom

import { createElement } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { signal } from "@preact/signals-react";
import { useSignals } from "@preact/signals-react/runtime";
import { parseAsInteger, useQueryState } from "nuqs";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { createCallable } from "react-call";
import Cropper from "react-easy-crop";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import { StickToBottom } from "use-stick-to-bottom";
import { afterEach, describe, expect, it } from "vitest";

function mount(node: unknown): { container: HTMLDivElement; unmount(): void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(node);
  flushSync();
  return { container, unmount: () => root.unmount() };
}

describe("Real unpatched npm library compatibility — Wave 14 (6 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched @preact/signals-react (signal + useSignals reactivity)", () => {
    const count = signal(2);
    function SigView(): unknown {
      useSignals();
      return createElement("output", { id: "sig-out" }, `n=${count.value}`);
    }

    const app = mount(createElement(SigView, null));
    expect(app.container.querySelector("#sig-out")?.textContent).toBe("n=2");

    count.value = 9;
    flushSync();
    expect(app.container.querySelector("#sig-out")?.textContent).toBe("n=9");
    app.unmount();
  });

  it("runs unpatched nuqs (NuqsTestingAdapter + useQueryState)", () => {
    let setPage!: (next: number) => void;
    function Pager(): unknown {
      const [page, update] = useQueryState("page", parseAsInteger.withDefault(1));
      setPage = (next) => {
        void update(next);
      };
      return createElement("span", { id: "nuqs-out" }, `page:${page}`);
    }

    const app = mount(
      createElement(
        NuqsTestingAdapter as unknown as (props: never) => unknown,
        { searchParams: "?page=3" },
        createElement(Pager, null),
      ),
    );
    expect(app.container.querySelector("#nuqs-out")?.textContent).toBe("page:3");

    setPage(7);
    flushSync();
    expect(app.container.querySelector("#nuqs-out")?.textContent).toBe("page:7");
    app.unmount();
  });

  it("runs unpatched react-zoom-pan-pinch (TransformWrapper + TransformComponent)", () => {
    const app = mount(
      createElement(
        TransformWrapper as unknown as (props: never) => unknown,
        { initialScale: 1 },
        createElement(
          TransformComponent as unknown as (props: never) => unknown,
          null,
          createElement("div", { id: "zpp-inner" }, "Map Canvas"),
        ),
      ),
    );

    expect(app.container.querySelector("#zpp-inner")?.textContent).toBe("Map Canvas");
    expect(app.container.querySelector(".react-transform-wrapper")).not.toBeNull();
    app.unmount();
  });

  it("runs unpatched use-stick-to-bottom (StickToBottom + Content)", () => {
    const app = mount(
      createElement(
        StickToBottom as unknown as (props: never) => unknown,
        { id: "stb-root" },
        createElement(
          StickToBottom.Content as unknown as (props: never) => unknown,
          { id: "stb-content" },
          createElement("p", { id: "stb-msg" }, "Hello stream"),
        ),
      ),
    );

    expect(app.container.querySelector("#stb-msg")?.textContent).toBe("Hello stream");
    app.unmount();
  });

  it("runs unpatched react-call (imperative createCallable dialog resolve)", async () => {
    const Confirm = createCallable<{ readonly title: string }, boolean>(
      ({
        call,
        title,
      }: { readonly call: { end: (res: boolean) => void }; readonly title: string }) =>
        createElement(
          "div",
          { id: "rc-dialog" },
          createElement("span", { id: "rc-title" }, title),
          createElement(
            "button",
            { id: "rc-yes", type: "button", onClick: () => call.end(true) },
            "Confirm",
          ),
        ),
      0,
    );

    const app = mount(createElement(Confirm.Root as unknown as (props: never) => unknown, null));
    const pending = Confirm.call({ title: "Delete?" });
    flushSync();

    expect(app.container.querySelector("#rc-title")?.textContent).toBe("Delete?");
    (app.container.querySelector("#rc-yes") as HTMLButtonElement | null)?.click();
    flushSync();

    const result = await pending;
    await new Promise((res) => setTimeout(res, 10));
    flushSync();
    expect(result).toBe(true);
    expect(app.container.querySelector("#rc-dialog")).toBeNull();
    app.unmount();
  });

  it("runs unpatched react-easy-crop (Cropper renders container & media)", () => {
    const app = mount(
      createElement(
        "div",
        { style: { position: "relative", width: "200px", height: "200px" } },
        createElement(Cropper as unknown as (props: never) => unknown, {
          image: "https://example.test/crop.png",
          crop: { x: 0, y: 0 },
          zoom: 1,
          aspect: 1,
          onCropChange: () => {},
        }),
      ),
    );

    expect(app.container.querySelector(".reactEasyCrop_Container")).not.toBeNull();
    expect(app.container.querySelector("img")).not.toBeNull();
    app.unmount();
  });
});
