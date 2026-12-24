// @vitest-environment happy-dom
import * as Ariakit from "@ariakit/react";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { createElement } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { useCounter, useToggle } from "@mantine/hooks";
import * as Portal from "@radix-ui/react-portal";
import { Store, useStore } from "@tanstack/react-store";
import { useMachine } from "@xstate/react";
import { OTPInput } from "input-otp";
import useConstant from "use-constant";
import { afterEach, describe, expect, it } from "vitest";
import { createMachine } from "xstate";

function mount(node: unknown): { container: HTMLDivElement; unmount(): void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(node);
  flushSync();
  return { container, unmount: () => root.unmount() };
}

describe("Real unpatched npm library compatibility — Wave 12 (8 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched input-otp (OTPInput renders input & slots)", () => {
    const app = mount(
      createElement(OTPInput as unknown as (props: never) => unknown, {
        maxLength: 4,
        defaultValue: "42",
        render: ({ slots }: { readonly slots: readonly { readonly char: string | null }[] }) =>
          createElement(
            "div",
            { id: "otp-grid" },
            slots.map((s, idx) =>
              createElement("span", { key: idx, className: "otp-slot" }, s.char ?? "_"),
            ),
          ),
      }),
    );

    expect(app.container.querySelector("input")).not.toBeNull();
    const text = Array.from(app.container.querySelectorAll(".otp-slot"))
      .map((el) => el.textContent)
      .join("");
    expect(text).toBe("42__");
    app.unmount();
  });

  it("runs unpatched @mantine/hooks (useCounter & useToggle state updates)", () => {
    let bump!: () => void;
    let flip!: () => void;
    function MantineDemo(): unknown {
      const [n, handlers] = useCounter(10);
      const [mode, toggle] = useToggle(["light", "dark"] as const);
      bump = handlers.increment;
      flip = () => toggle();
      return createElement("output", { id: "mh-out" }, `${n}:${mode}`);
    }

    const app = mount(createElement(MantineDemo, null));
    expect(app.container.querySelector("#mh-out")?.textContent).toBe("10:light");

    bump();
    flip();
    flushSync();
    expect(app.container.querySelector("#mh-out")?.textContent).toBe("11:dark");
    app.unmount();
  });

  it("runs unpatched @ariakit/react (Button & DisclosureProvider toggle)", () => {
    function AkDemo(): unknown {
      return createElement(
        Ariakit.DisclosureProvider as unknown as (props: never) => unknown,
        { defaultOpen: false },
        createElement(
          Ariakit.Disclosure as unknown as (props: never) => unknown,
          { id: "ak-trigger" },
          "Toggle",
        ),
        createElement(
          Ariakit.DisclosureContent as unknown as (props: never) => unknown,
          { id: "ak-panel" },
          "Details",
        ),
      );
    }

    const app = mount(createElement(AkDemo, null));
    const btn = app.container.querySelector("#ak-trigger") as HTMLButtonElement | null;
    expect(btn).not.toBeNull();
    expect(btn?.getAttribute("aria-expanded")).toBe("false");

    btn?.click();
    flushSync();
    expect(btn?.getAttribute("aria-expanded")).toBe("true");
    app.unmount();
  });

  it("runs unpatched @xstate/react + xstate (createMachine & useMachine transitions)", () => {
    const toggleMachine = createMachine({
      id: "toggle",
      initial: "inactive",
      states: {
        inactive: { on: { TOGGLE: "active" } },
        active: { on: { TOGGLE: "inactive" } },
      },
    });

    let trigger!: () => void;
    function MachineView(): unknown {
      const [snapshot, send] = useMachine(toggleMachine);
      trigger = () => send({ type: "TOGGLE" });
      return createElement("div", { id: "xs-state" }, String(snapshot.value));
    }

    const app = mount(createElement(MachineView, null));
    expect(app.container.querySelector("#xs-state")?.textContent).toBe("inactive");

    trigger();
    flushSync();
    expect(app.container.querySelector("#xs-state")?.textContent).toBe("active");
    app.unmount();
  });

  it("runs unpatched @tanstack/react-store (Store & useStore reactivity)", () => {
    const store = new Store({ count: 5 });
    function StoreView(): unknown {
      const count = useStore(store, (s) => s.count);
      return createElement("span", { id: "ts-count" }, String(count));
    }

    const app = mount(createElement(StoreView, null));
    expect(app.container.querySelector("#ts-count")?.textContent).toBe("5");

    store.setState((prev) => ({ count: prev.count + 7 }));
    flushSync();
    expect(app.container.querySelector("#ts-count")?.textContent).toBe("12");
    app.unmount();
  });

  it("runs unpatched @radix-ui/react-portal (renders children into document.body)", () => {
    const app = mount(
      createElement(
        "section",
        { id: "rp-host" },
        createElement(
          Portal.Root as unknown as (props: never) => unknown,
          null,
          createElement("div", { id: "rp-teleported" }, "In body"),
        ),
      ),
    );

    expect(app.container.querySelector("#rp-teleported")).toBeNull();
    expect(document.body.querySelector("#rp-teleported")?.textContent).toBe("In body");
    app.unmount();
    expect(document.body.querySelector("#rp-teleported")).toBeNull();
  });

  it("runs unpatched @formkit/auto-animate (useAutoAnimate attaches ref cleanly)", () => {
    function AnimatedList(): unknown {
      const [parentRef] = useAutoAnimate<HTMLUListElement>();
      return createElement(
        "ul",
        { ref: parentRef, id: "aa-list" },
        createElement("li", { key: "a" }, "Alpha"),
        createElement("li", { key: "b" }, "Beta"),
      );
    }

    const app = mount(createElement(AnimatedList, null));
    expect(app.container.querySelectorAll("#aa-list li").length).toBe(2);
    app.unmount();
  });

  it("runs unpatched use-constant (factory invoked once across re-renders)", () => {
    let calls = 0;
    function ConstBox(props: { readonly tick: number }): unknown {
      const id = useConstant(() => {
        calls += 1;
        return `const-${calls}`;
      });
      return createElement("em", { id: "uc-out" }, `${id}:${props.tick}`);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(ConstBox, { tick: 1 }));
    flushSync();
    root.render(createElement(ConstBox, { tick: 2 }));
    flushSync();

    expect(container.querySelector("#uc-out")?.textContent).toBe("const-1:2");
    expect(calls).toBe(1);
    root.unmount();
  });
});
