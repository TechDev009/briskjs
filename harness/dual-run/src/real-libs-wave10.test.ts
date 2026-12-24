// @vitest-environment happy-dom

import { createElement } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import * as AccessibleIcon from "@radix-ui/react-accessible-icon";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { DirectionProvider, useDirection } from "@radix-ui/react-direction";
import * as Menubar from "@radix-ui/react-menubar";
import { useForm } from "@tanstack/react-form";
import FocusLock from "react-focus-lock";
import { Tooltip } from "react-tooltip";
import useLocalStorageState from "use-local-storage-state";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 10 (8 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    globalThis.window?.localStorage?.clear();
  });

  it("runs unpatched @radix-ui/react-accessible-icon (renders labeled icon)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        AccessibleIcon.Root as unknown as (props: never) => unknown,
        { label: "Close modal" },
        createElement("svg", { id: "ai-svg", "aria-hidden": "true" }),
      ),
    );
    flushSync();

    expect(container.querySelector("#ai-svg")).not.toBeNull();
    expect(container.textContent).toContain("Close modal");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-direction (DirectionProvider + useDirection)", () => {
    function DirLabel(): unknown {
      const dir = useDirection();
      return createElement("span", { id: "dir-out" }, dir);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        DirectionProvider as unknown as (props: never) => unknown,
        { dir: "rtl" },
        createElement(DirLabel, null),
      ),
    );
    flushSync();

    expect(container.querySelector("#dir-out")?.textContent).toBe("rtl");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-menubar (mounts menubar & menu trigger)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Menubar.Root as unknown as (props: never) => unknown,
        null,
        createElement(
          Menubar.Menu as unknown as (props: never) => unknown,
          null,
          createElement(
            Menubar.Trigger as unknown as (props: never) => unknown,
            { id: "mb-file" },
            "File",
          ),
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("[role='menubar']")).not.toBeNull();
    expect(container.querySelector("#mb-file")?.textContent).toBe("File");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-context-menu (mounts trigger region)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        ContextMenu.Root as unknown as (props: never) => unknown,
        null,
        createElement(
          ContextMenu.Trigger as unknown as (props: never) => unknown,
          { id: "cm-trigger" },
          "Right click here",
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#cm-trigger")?.textContent).toBe("Right click here");
    root.unmount();
  });

  it("runs unpatched @tanstack/react-form (mounts field & updates value)", () => {
    let setVal!: (v: string) => void;
    function NameForm(): unknown {
      const form = useForm({
        defaultValues: { name: "Ada" },
      });
      return createElement(form.Field as unknown as (props: never) => unknown, {
        name: "name",
        children: (field: {
          state: { value: string };
          handleChange: (v: string) => void;
        }) => {
          setVal = field.handleChange;
          return createElement("input", {
            id: "tf-name",
            value: field.state.value,
            onChange: (e: Event) => field.handleChange((e.target as HTMLInputElement).value),
          });
        },
      });
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(NameForm, null));
    flushSync();

    const input = container.querySelector("#tf-name") as HTMLInputElement;
    expect(input.value).toBe("Ada");

    setVal("Grace");
    flushSync();
    expect(input.value).toBe("Grace");
    root.unmount();
  });

  it("runs unpatched react-focus-lock (renders focus guard wrapper & child)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        FocusLock as unknown as (props: never) => unknown,
        { disabled: false },
        createElement("button", { id: "fl-btn" }, "Trapped"),
      ),
    );
    flushSync();

    expect(container.querySelector("#fl-btn")?.textContent).toBe("Trapped");
    expect(container.querySelector("[data-focus-guard]")).not.toBeNull();
    root.unmount();
  });

  it("runs unpatched use-local-storage-state (reads default, persists update)", () => {
    let update!: (v: string) => void;
    function Prefs(): unknown {
      const [theme, setTheme] = useLocalStorageState("app-theme", { defaultValue: "light" });
      update = setTheme;
      return createElement("span", { id: "ls-theme" }, theme);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Prefs, null));
    flushSync();
    expect(container.querySelector("#ls-theme")?.textContent).toBe("light");

    update("dark");
    flushSync();
    expect(container.querySelector("#ls-theme")?.textContent).toBe("dark");
    if (globalThis.window?.localStorage !== undefined) {
      expect(JSON.parse(globalThis.window.localStorage.getItem("app-theme") ?? '""')).toBe("dark");
    }
    root.unmount();
  });

  it("runs unpatched react-tooltip (renders controlled open tooltip)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        "div",
        null,
        createElement("button", { id: "tt-anchor" }, "Hover me"),
        createElement(Tooltip as unknown as (props: never) => unknown, {
          anchorSelect: "#tt-anchor",
          isOpen: true,
          content: "Helpful tip",
        }),
      ),
    );
    flushSync();

    expect(document.body.textContent).toContain("Helpful tip");
    root.unmount();
  });
});
