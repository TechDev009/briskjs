// @vitest-environment happy-dom

import * as Headless from "@headlessui/react";
import * as Accordion from "@radix-ui/react-accordion";
import * as Checkbox from "@radix-ui/react-checkbox";
import * as Popover from "@radix-ui/react-popover";
import * as Switch from "@radix-ui/react-switch";
import * as Tabs from "@radix-ui/react-tabs";
import { createElement, useState } from "@reactant/core";
import { createRoot, flushSync } from "@reactant/dom";
import {
  type ColumnDef,
  createSortedRowModel,
  flexRender,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { atom, useAtom } from "jotai";
import { Check, Home } from "lucide-react";
import { ErrorBoundary as ReactErrorBoundary } from "react-error-boundary";
import { Toaster, toast } from "sonner";
import useSWR, { SWRConfig } from "swr";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 2 (12 more major libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched jotai (atomic state + derived atom + live click update)", () => {
    const countAtom = atom(1);
    const doubleAtom = atom((get) => get(countAtom) * 2);

    function JotaiCounter(): unknown {
      const [count, setCount] = useAtom(countAtom);
      const [doubled] = useAtom(doubleAtom);
      return createElement(
        "button",
        { id: "jotai-btn", onClick: () => setCount((c) => c + 1) },
        `${count}x2=${doubled}`,
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(JotaiCounter, null));
    flushSync();

    const btn = container.querySelector("#jotai-btn") as HTMLButtonElement;
    expect(btn.textContent).toBe("1x2=2");
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(btn.textContent).toBe("2x2=4");
    root.unmount();
  });

  it("runs unpatched swr (SWRConfig + useSWR async fetch & revalidation)", async () => {
    function Profile(): unknown {
      const { data, isLoading } = useSWR("user/1", async () => {
        await new Promise((r) => setTimeout(r, 10));
        return { name: "Grace Hopper" };
      });
      if (isLoading) return createElement("div", { id: "swr-out" }, "loading");
      return createElement("div", { id: "swr-out" }, data?.name ?? "missing");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        SWRConfig as unknown as (props: never) => unknown,
        { value: { provider: () => new Map(), dedupingInterval: 0 } },
        createElement(Profile, null),
      ),
    );
    flushSync();
    expect(container.querySelector("#swr-out")?.textContent).toBe("loading");

    await new Promise((r) => setTimeout(r, 40));
    flushSync();
    expect(container.querySelector("#swr-out")?.textContent).toBe("Grace Hopper");
    root.unmount();
  });

  it("runs unpatched @tanstack/react-table (v9 useTable + rowSortingFeature + flexRender)", () => {
    interface Person {
      readonly name: string;
      readonly age: number;
    }
    const features = tableFeatures({
      rowSortingFeature,
      sortedRowModel: createSortedRowModel(),
    });
    const data: Person[] = [
      { name: "Charlie", age: 35 },
      { name: "Alice", age: 28 },
      { name: "Bob", age: 42 },
    ];
    const columns: ColumnDef<typeof features, Person>[] = [
      {
        accessorKey: "name",
        header: "Name",
        sortFn: (a: { original: Person }, b: { original: Person }) =>
          a.original.name.localeCompare(b.original.name),
      },
      { accessorKey: "age", header: "Age" },
    ];

    function DataTable(): unknown {
      const [sorting, setSorting] = useState([{ id: "name", desc: false }]);
      const table = useTable({
        features,
        data,
        columns,
        state: { sorting },
        onSortingChange: setSorting as never,
      } as never);
      return createElement(
        "div",
        null,
        createElement(
          "button",
          { id: "tbl-rev", onClick: () => setSorting([{ id: "name", desc: true }]) },
          "Reverse",
        ),
        createElement(
          "table",
          { id: "tbl" },
          createElement(
            "tbody",
            null,
            table.getRowModel().rows.map((row) =>
              createElement(
                "tr",
                { key: row.id },
                row
                  .getAllCells()
                  .map((cell) =>
                    createElement(
                      "td",
                      { key: cell.id },
                      flexRender(cell.column.columnDef.cell, cell.getContext()),
                    ),
                  ),
              ),
            ),
          ),
        ),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(DataTable, null));
    flushSync();

    const firstCell = (): string | null | undefined =>
      container.querySelector("#tbl tbody tr td")?.textContent;
    expect(firstCell()).toBe("Alice");

    (container.querySelector("#tbl-rev") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    flushSync();
    expect(firstCell()).toBe("Charlie");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-tabs (controlled/uncontrolled switching)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Tabs.Root as unknown as (props: never) => unknown,
        { defaultValue: "a" },
        createElement(
          Tabs.List as unknown as (props: never) => unknown,
          null,
          createElement(
            Tabs.Trigger as unknown as (props: never) => unknown,
            { id: "tab-a", value: "a" },
            "Tab A",
          ),
          createElement(
            Tabs.Trigger as unknown as (props: never) => unknown,
            { id: "tab-b", value: "b" },
            "Tab B",
          ),
        ),
        createElement(
          Tabs.Content as unknown as (props: never) => unknown,
          { id: "panel-a", value: "a" },
          "Panel A",
        ),
        createElement(
          Tabs.Content as unknown as (props: never) => unknown,
          { id: "panel-b", value: "b" },
          "Panel B",
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#panel-a")?.getAttribute("data-state")).toBe("active");
    expect(container.querySelector("#panel-b")?.getAttribute("data-state")).toBe("inactive");
    expect(container.querySelector("#panel-b")?.hasAttribute("hidden")).toBe(true);

    (container.querySelector("#tab-b") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true }),
    );
    (container.querySelector("#tab-b") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    flushSync();
    expect(container.querySelector("#panel-b")?.getAttribute("data-state")).toBe("active");
    expect(container.querySelector("#panel-b")?.textContent).toBe("Panel B");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-accordion (expand/collapse)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Accordion.Root as unknown as (props: never) => unknown,
        { type: "single", collapsible: true },
        createElement(
          Accordion.Item as unknown as (props: never) => unknown,
          { value: "item-1" },
          createElement(
            Accordion.Header as unknown as (props: never) => unknown,
            null,
            createElement(
              Accordion.Trigger as unknown as (props: never) => unknown,
              { id: "acc-trigger" },
              "Section 1",
            ),
          ),
          createElement(
            Accordion.Content as unknown as (props: never) => unknown,
            { id: "acc-content" },
            "Body 1",
          ),
        ),
      ),
    );
    flushSync();

    const trigger = container.querySelector("#acc-trigger") as HTMLButtonElement;
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector("#acc-content")?.textContent).toBe("Body 1");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-checkbox (toggle aria-checked & data-state)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Checkbox.Root as unknown as (props: never) => unknown,
        { id: "cb", defaultChecked: false },
        createElement(
          Checkbox.Indicator as unknown as (props: never) => unknown,
          { id: "cb-ind" },
          "✓",
        ),
      ),
    );
    flushSync();

    const cb = container.querySelector("#cb") as HTMLButtonElement;
    expect(cb.getAttribute("aria-checked")).toBe("false");
    expect(cb.getAttribute("data-state")).toBe("unchecked");

    cb.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(cb.getAttribute("aria-checked")).toBe("true");
    expect(cb.getAttribute("data-state")).toBe("checked");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-switch (toggle role=switch)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Switch.Root as unknown as (props: never) => unknown,
        { id: "sw", defaultChecked: false },
        createElement(Switch.Thumb as unknown as (props: never) => unknown, { id: "sw-thumb" }),
      ),
    );
    flushSync();

    const sw = container.querySelector("#sw") as HTMLButtonElement;
    expect(sw.getAttribute("role")).toBe("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");

    sw.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(sw.getAttribute("data-state")).toBe("checked");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-popover (Trigger -> Portal -> Content)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Popover.Root as unknown as (props: never) => unknown,
        null,
        createElement(
          Popover.Trigger as unknown as (props: never) => unknown,
          { id: "pop-trigger" },
          "Open Popover",
        ),
        createElement(
          Popover.Portal as unknown as (props: never) => unknown,
          null,
          createElement(
            Popover.Content as unknown as (props: never) => unknown,
            { id: "pop-content" },
            "Popover Body",
          ),
        ),
      ),
    );
    flushSync();

    expect(document.body.querySelector("#pop-content")).toBeNull();
    (container.querySelector("#pop-trigger") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    flushSync();
    expect(document.body.querySelector("#pop-content")?.textContent).toBe("Popover Body");
    root.unmount();
  });

  it("runs unpatched @headlessui/react (Disclosure open/close)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Headless.Disclosure as unknown as (props: never) => unknown,
        null,
        createElement(
          Headless.DisclosureButton as unknown as (props: never) => unknown,
          { id: "hui-btn" },
          "Toggle Details",
        ),
        createElement(
          Headless.DisclosurePanel as unknown as (props: never) => unknown,
          { id: "hui-panel" },
          "Secret Details",
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#hui-panel")).toBeNull();
    (container.querySelector("#hui-btn") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    flushSync();
    expect(container.querySelector("#hui-panel")?.textContent).toBe("Secret Details");
    root.unmount();
  });

  it("runs unpatched lucide-react (SVG icon components with props)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        "div",
        { id: "icons" },
        createElement(Home as unknown as (props: never) => unknown, {
          size: 20,
          className: "icon-home",
        }),
        createElement(Check as unknown as (props: never) => unknown, {
          size: 16,
          "aria-label": "done",
        }),
      ),
    );
    flushSync();

    const svgs = container.querySelectorAll("svg");
    expect(svgs.length).toBe(2);
    expect(svgs[0]?.getAttribute("width")).toBe("20");
    expect(svgs[1]?.getAttribute("aria-label")).toBe("done");
    root.unmount();
  });

  it("runs unpatched sonner (Toaster + toast notification)", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Toaster as unknown as (props: never) => unknown, null));
    flushSync();

    toast("Saved to @reactant!");
    await new Promise((r) => setTimeout(r, 20));
    flushSync();

    expect(container.textContent).toContain("Saved to @reactant!");
    root.unmount();
  });

  it("runs unpatched react-error-boundary (ErrorBoundary fallbackRender)", () => {
    function Boom(): unknown {
      throw new Error("boom-from-lib");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        ReactErrorBoundary as unknown as (props: never) => unknown,
        {
          fallbackRender: ({ error }: { readonly error: unknown }) =>
            createElement("div", { id: "reb-fallback" }, String(error)),
        },
        createElement(Boom, null),
      ),
    );
    flushSync();

    expect(container.querySelector("#reb-fallback")?.textContent).toContain("boom-from-lib");
    root.unmount();
  });
});
