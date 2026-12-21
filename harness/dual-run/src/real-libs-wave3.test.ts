// @vitest-environment happy-dom
import { DndContext, useDraggable, useDroppable } from "@dnd-kit/core";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Tooltip from "@radix-ui/react-tooltip";
import { createElement, useRef } from "@reactant/core";
import { createRoot, flushSync } from "@reactant/dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Command } from "cmdk";
import { Formik } from "formik";
import { makeAutoObservable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { DayPicker } from "react-day-picker";
import { Bar, BarChart, XAxis } from "recharts";
import { Drawer } from "vaul";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 3 (10 heavier libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched cmdk (command palette + live item filtering)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        Command as unknown as (props: never) => unknown,
        { label: "Command Menu" },
        createElement(Command.Input as unknown as (props: never) => unknown, {
          id: "cmdk-in",
          placeholder: "Search...",
        }),
        createElement(
          Command.List as unknown as (props: never) => unknown,
          { id: "cmdk-list" },
          createElement(Command.Item as unknown as (props: never) => unknown, null, "Calendar"),
          createElement(Command.Item as unknown as (props: never) => unknown, null, "Settings"),
          createElement(Command.Item as unknown as (props: never) => unknown, null, "Calculator"),
        ),
      ),
    );
    flushSync();

    expect(container.querySelectorAll("[cmdk-item]").length).toBe(3);

    const input = container.querySelector("[cmdk-input]") as HTMLInputElement;
    input.value = "cal";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();

    const visible = Array.from(container.querySelectorAll("[cmdk-item]")).map(
      (el) => el.textContent,
    );
    expect(visible).toEqual(["Calendar", "Calculator"]);
    root.unmount();
  });

  it("runs unpatched vaul (Drawer Trigger -> Portal -> Content)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        Drawer.Root as unknown as (props: never) => unknown,
        null,
        createElement(
          Drawer.Trigger as unknown as (props: never) => unknown,
          { id: "vaul-trigger" },
          "Open Drawer",
        ),
        createElement(
          Drawer.Portal as unknown as (props: never) => unknown,
          null,
          createElement(
            Drawer.Content as unknown as (props: never) => unknown,
            { id: "vaul-content" },
            createElement(
              Drawer.Title as unknown as (props: never) => unknown,
              { id: "vaul-title" },
              "Bottom Sheet",
            ),
          ),
        ),
      ),
    );
    flushSync();

    expect(document.body.querySelector("#vaul-content")).toBeNull();
    (container.querySelector("#vaul-trigger") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    flushSync();

    expect(document.body.querySelector("#vaul-title")?.textContent).toBe("Bottom Sheet");
    root.unmount();
  });

  it("runs unpatched react-day-picker (calendar grid + day selection)", () => {
    const selectedDates: Date[] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(DayPicker as unknown as (props: never) => unknown, {
        mode: "single",
        defaultMonth: new Date(2026, 0, 1),
        onSelect: (d: Date | undefined) => {
          if (d) selectedDates.push(d);
        },
      }),
    );
    flushSync();

    const dayButtons = container.querySelectorAll("button[data-day], td button");
    expect(dayButtons.length).toBeGreaterThanOrEqual(28);
    (dayButtons[14] as HTMLButtonElement).dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(selectedDates.length).toBe(1);
    root.unmount();
  });

  it("runs unpatched recharts (BarChart SVG rendering with data bars)", () => {
    const data = [
      { name: "Q1", val: 40 },
      { name: "Q2", val: 80 },
      { name: "Q3", val: 65 },
    ];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        BarChart as unknown as (props: never) => unknown,
        { width: 320, height: 200, data },
        createElement(XAxis as unknown as (props: never) => unknown, { dataKey: "name" }),
        createElement(Bar as unknown as (props: never) => unknown, {
          dataKey: "val",
          isAnimationActive: false,
        }),
      ),
    );
    flushSync();

    const svg = container.querySelector("svg.recharts-surface");
    expect(svg).not.toBeNull();
    expect(container.textContent).toContain("Q1");
    expect(container.textContent).toContain("Q3");
    root.unmount();
  });

  it("runs unpatched formik (render prop, validation, async submit)", async () => {
    const submitted: Array<{ readonly name: string }> = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(Formik as unknown as (props: never) => unknown, {
        initialValues: { name: "" },
        validate: (values: { readonly name: string }) =>
          values.name.length === 0 ? { name: "Name required" } : {},
        onSubmit: (values: { readonly name: string }) => {
          submitted.push(values);
        },
        children: (f: {
          values: { name: string };
          errors: { name?: string };
          handleChange: (e: Event) => void;
          handleSubmit: (e: Event) => void;
        }) =>
          createElement(
            "form",
            { id: "fk-form", onSubmit: f.handleSubmit },
            createElement("input", {
              id: "fk-name",
              name: "name",
              value: f.values.name,
              onChange: f.handleChange,
            }),
            f.errors.name ? createElement("span", { id: "fk-err" }, f.errors.name) : null,
            createElement("button", { type: "submit" }, "Save"),
          ),
      }),
    );
    flushSync();

    const form = container.querySelector("#fk-form") as HTMLFormElement;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
    expect(container.querySelector("#fk-err")?.textContent).toBe("Name required");

    const input = container.querySelector("#fk-name") as HTMLInputElement;
    input.value = "Ada";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
    flushSync();
    expect(input.value).toBe("Ada");
    expect(container.querySelector("#fk-err")).toBeNull();
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 30));
    flushSync();
    expect(submitted).toEqual([{ name: "Ada" }]);
    root.unmount();
  });

  it("runs unpatched mobx + mobx-react-lite (observer + observable auto-tracking)", () => {
    class CounterStore {
      count = 0;
      constructor() {
        makeAutoObservable(this);
      }
      inc(): void {
        this.count += 1;
      }
    }
    const store = new CounterStore();

    const MobxCounter = observer(function MobxCounter() {
      return createElement(
        "button",
        { id: "mobx-btn", onClick: () => store.inc() },
        `M:${store.count}`,
      );
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(MobxCounter as unknown as (props: never) => unknown, null));
    flushSync();

    const btn = container.querySelector("#mobx-btn") as HTMLButtonElement;
    expect(btn.textContent).toBe("M:0");

    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(btn.textContent).toBe("M:1");

    runInAction(() => {
      store.count = 42;
    });
    flushSync();
    expect(btn.textContent).toBe("M:42");
    root.unmount();
  });

  it("runs unpatched @tanstack/react-virtual (useVirtualizer over 10,000 rows)", () => {
    function VirtualList(): unknown {
      const parentRef = useRef<HTMLDivElement | null>(null);
      const virtualizer = useVirtualizer({
        count: 10000,
        getScrollElement: () => parentRef.current,
        estimateSize: () => 24,
        overscan: 2,
        initialRect: { width: 320, height: 120 },
        observeElementRect: (_instance, cb) => {
          cb({ width: 320, height: 120 });
          return () => {};
        },
      });
      return createElement(
        "div",
        { ref: parentRef, id: "v-scroll", style: { height: "120px", overflow: "auto" } },
        createElement(
          "div",
          { style: { height: `${virtualizer.getTotalSize()}px`, position: "relative" } },
          virtualizer
            .getVirtualItems()
            .map((item) =>
              createElement("div", { key: item.key, className: "v-row" }, `Row ${item.index}`),
            ),
        ),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(VirtualList, null));
    flushSync();

    const rows = container.querySelectorAll(".v-row");
    expect(rows.length).toBeGreaterThanOrEqual(1);
    expect(rows.length).toBeLessThan(100);
    expect(container.textContent).toContain("Row 0");
    root.unmount();
  });

  it("runs unpatched @dnd-kit/core (DndContext + useDraggable + useDroppable)", () => {
    function Draggable(): unknown {
      const { attributes, listeners, setNodeRef } = useDraggable({ id: "drag-1" });
      return createElement(
        "div",
        { ref: setNodeRef, id: "drag-el", ...attributes, ...listeners },
        "Drag Me",
      );
    }
    function Droppable(): unknown {
      const { setNodeRef } = useDroppable({ id: "drop-1" });
      return createElement("div", { ref: setNodeRef, id: "drop-el" }, "Drop Here");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        DndContext as unknown as (props: never) => unknown,
        null,
        createElement(Draggable, null),
        createElement(Droppable, null),
      ),
    );
    flushSync();

    expect(container.querySelector("#drag-el")?.getAttribute("role")).toBe("button");
    expect(container.querySelector("#drop-el")?.textContent).toBe("Drop Here");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-tooltip (Provider + Trigger + Portal + Content)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        Tooltip.Provider as unknown as (props: never) => unknown,
        { delayDuration: 0 },
        createElement(
          Tooltip.Root as unknown as (props: never) => unknown,
          { defaultOpen: true },
          createElement(
            Tooltip.Trigger as unknown as (props: never) => unknown,
            { id: "tt-trigger" },
            "Hover Me",
          ),
          createElement(
            Tooltip.Portal as unknown as (props: never) => unknown,
            null,
            createElement(
              Tooltip.Content as unknown as (props: never) => unknown,
              { id: "tt-content" },
              "Helpful tip",
            ),
          ),
        ),
      ),
    );
    flushSync();

    expect(document.body.querySelector("#tt-content")?.textContent).toContain("Helpful tip");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-dropdown-menu (Trigger + Portal + MenuItem select)", () => {
    let picked = "";
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        DropdownMenu.Root as unknown as (props: never) => unknown,
        { defaultOpen: true },
        createElement(
          DropdownMenu.Trigger as unknown as (props: never) => unknown,
          { id: "dm-trigger" },
          "Actions",
        ),
        createElement(
          DropdownMenu.Portal as unknown as (props: never) => unknown,
          null,
          createElement(
            DropdownMenu.Content as unknown as (props: never) => unknown,
            { id: "dm-content" },
            createElement(
              DropdownMenu.Item as unknown as (props: never) => unknown,
              {
                id: "dm-item",
                onSelect: () => {
                  picked = "duplicate";
                },
              },
              "Duplicate",
            ),
          ),
        ),
      ),
    );
    flushSync();

    const item = document.body.querySelector("#dm-item") as HTMLElement | null;
    expect(item?.textContent).toBe("Duplicate");
    item?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(picked).toBe("duplicate");
    root.unmount();
  });
});
