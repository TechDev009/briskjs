// @vitest-environment happy-dom

import { createElement } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { observable } from "@legendapp/state";
import { useSelector } from "@legendapp/state/react";
import * as Toast from "@radix-ui/react-toast";
import { useCounter as useHookzCounter, useToggle as useHookzToggle } from "@react-hookz/web";
import { animated, useSpring } from "@react-spring/web";
import { useCounter, useToggle } from "@uidotdev/usehooks";
import { Button as AriaButton, ToggleButton } from "react-aria-components";
import { afterEach, describe, expect, it } from "vitest";

function mount(node: unknown): { container: HTMLDivElement; unmount(): void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  root.render(node);
  flushSync();
  return { container, unmount: () => root.unmount() };
}

describe("Real unpatched npm library compatibility — Wave 13 (Radix Toast re-test + 5 new libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("re-tests unpatched @radix-ui/react-toast (Provider, Root, Title, Viewport)", () => {
    function ToastDemo(): unknown {
      return createElement(
        Toast.Provider as unknown as (props: never) => unknown,
        { swipeDirection: "right" },
        createElement(
          Toast.Root as unknown as (props: never) => unknown,
          { defaultOpen: true, id: "rt-root" },
          createElement(
            Toast.Title as unknown as (props: never) => unknown,
            { id: "rt-title" },
            "Saved",
          ),
          createElement(
            Toast.Description as unknown as (props: never) => unknown,
            { id: "rt-desc" },
            "All changes synced",
          ),
        ),
        createElement(Toast.Viewport as unknown as (props: never) => unknown, { id: "toast-vp" }),
      );
    }

    const app = mount(createElement(ToastDemo, null));
    const vp = document.body.querySelector("#toast-vp");
    expect(vp).not.toBeNull();
    expect(vp?.textContent).toContain("Saved");
    expect(vp?.textContent).toContain("All changes synced");
    app.unmount();
  });

  it("runs unpatched @uidotdev/usehooks (useCounter & useToggle)", () => {
    let bump!: () => void;
    let flip!: () => void;
    function Demo(): unknown {
      const [count, { increment }] = useCounter(3);
      const [on, toggle] = useToggle(false);
      bump = increment;
      flip = () => toggle();
      return createElement("output", { id: "uh-out" }, `${count}:${on}`);
    }

    const app = mount(createElement(Demo, null));
    expect(app.container.querySelector("#uh-out")?.textContent).toBe("3:false");

    bump();
    flip();
    flushSync();
    expect(app.container.querySelector("#uh-out")?.textContent).toBe("4:true");
    app.unmount();
  });

  it("runs unpatched @react-hookz/web (useCounter & useToggle)", () => {
    let bump!: () => void;
    let flip!: () => void;
    function Demo(): unknown {
      const [count, { inc }] = useHookzCounter(5);
      const [on, toggle] = useHookzToggle(true);
      bump = () => inc(2);
      flip = () => toggle();
      return createElement("output", { id: "rhz-out" }, `${count}:${on}`);
    }

    const app = mount(createElement(Demo, null));
    expect(app.container.querySelector("#rhz-out")?.textContent).toBe("5:true");

    bump();
    flip();
    flushSync();
    expect(app.container.querySelector("#rhz-out")?.textContent).toBe("7:false");
    app.unmount();
  });

  it("runs unpatched @react-spring/web (useSpring & animated.div)", () => {
    function SpringBox(): unknown {
      const style = useSpring({ opacity: 1, from: { opacity: 0 } });
      return createElement(
        animated["div"] as unknown as (props: never) => unknown,
        { id: "rs-box", style },
        "Spring",
      );
    }

    const app = mount(createElement(SpringBox, null));
    const el = app.container.querySelector("#rs-box");
    expect(el).not.toBeNull();
    expect(el?.textContent).toBe("Spring");
    app.unmount();
  });

  it("runs unpatched react-aria-components (Button & ToggleButton)", () => {
    let pressed = 0;
    function AriaDemo(): unknown {
      return createElement(
        "div",
        null,
        createElement(
          AriaButton as unknown as (props: never) => unknown,
          {
            id: "rac-btn",
            onPress: () => {
              pressed += 1;
            },
          },
          "Press",
        ),
        createElement(
          ToggleButton as unknown as (props: never) => unknown,
          { id: "rac-toggle", defaultSelected: false },
          "Mute",
        ),
      );
    }

    const app = mount(createElement(AriaDemo, null));
    const btn = app.container.querySelector("#rac-btn") as HTMLButtonElement | null;
    const toggle = app.container.querySelector("#rac-toggle") as HTMLButtonElement | null;
    expect(btn?.textContent).toBe("Press");
    expect(toggle?.getAttribute("aria-pressed")).toBe("false");

    btn?.click();
    toggle?.click();
    flushSync();
    expect(pressed).toBeGreaterThanOrEqual(1);
    expect(toggle?.getAttribute("aria-pressed")).toBe("true");
    app.unmount();
  });

  it("runs unpatched @legendapp/state (observable & useSelector reactivity)", () => {
    const state$ = observable({ count: 10, label: "ok" });
    function LegendView(): unknown {
      const count = useSelector(() => state$.count.get());
      const label = useSelector(() => state$.label.get());
      return createElement("span", { id: "lg-out" }, `${label}:${count}`);
    }

    const app = mount(createElement(LegendView, null));
    expect(app.container.querySelector("#lg-out")?.textContent).toBe("ok:10");

    state$.count.set(25);
    state$.label.set("done");
    flushSync();
    expect(app.container.querySelector("#lg-out")?.textContent).toBe("done:25");
    app.unmount();
  });
});
