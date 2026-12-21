// @vitest-environment happy-dom

import * as Accordion from "@radix-ui/react-accordion";
import * as Checkbox from "@radix-ui/react-checkbox";
import * as Switch from "@radix-ui/react-switch";
import * as Tabs from "@radix-ui/react-tabs";
import { createElement, useState } from "@reactant/core";
import { createRoot, flushSync } from "@reactant/dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it } from "vitest";
import { create } from "zustand";

describe("Interactive state-transition tests on unpatched ecosystem libraries", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("Radix Tabs: click switches active trigger and panel content", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Tabs.Root as unknown as (props: never) => unknown,
        { defaultValue: "t1" },
        createElement(
          Tabs.List as unknown as (props: never) => unknown,
          null,
          createElement(
            Tabs.Trigger as unknown as (props: never) => unknown,
            { id: "tab-1", value: "t1" },
            "One",
          ),
          createElement(
            Tabs.Trigger as unknown as (props: never) => unknown,
            { id: "tab-2", value: "t2" },
            "Two",
          ),
        ),
        createElement(
          Tabs.Content as unknown as (props: never) => unknown,
          { id: "panel-1", value: "t1" },
          "Panel One",
        ),
        createElement(
          Tabs.Content as unknown as (props: never) => unknown,
          { id: "panel-2", value: "t2" },
          "Panel Two",
        ),
      ),
    );
    flushSync();

    const t1 = container.querySelector("#tab-1") as HTMLButtonElement;
    const t2 = container.querySelector("#tab-2") as HTMLButtonElement;
    expect(t1.getAttribute("aria-selected")).toBe("true");
    expect(t2.getAttribute("aria-selected")).toBe("false");
    expect(container.querySelector("#panel-1")?.textContent).toBe("Panel One");

    t2.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
    t2.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(t1.getAttribute("aria-selected")).toBe("false");
    expect(t2.getAttribute("aria-selected")).toBe("true");
    expect(container.querySelector("#panel-2")?.textContent).toBe("Panel Two");
    root.unmount();
  });

  it("Radix Accordion: click expands and collapses item", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Accordion.Root as unknown as (props: never) => unknown,
        { type: "single", collapsible: true },
        createElement(
          Accordion.Item as unknown as (props: never) => unknown,
          { value: "a1" },
          createElement(
            Accordion.Header as unknown as (props: never) => unknown,
            null,
            createElement(
              Accordion.Trigger as unknown as (props: never) => unknown,
              { id: "acc-trig" },
              "Toggle",
            ),
          ),
          createElement(
            Accordion.Content as unknown as (props: never) => unknown,
            { id: "acc-body" },
            "Expanded Body",
          ),
        ),
      ),
    );
    flushSync();

    const trig = container.querySelector("#acc-trig") as HTMLButtonElement;
    expect(trig.getAttribute("data-state")).toBe("closed");

    trig.click();
    flushSync();
    expect(trig.getAttribute("data-state")).toBe("open");
    expect(container.querySelector("#acc-body")?.textContent).toBe("Expanded Body");

    trig.click();
    flushSync();
    expect(trig.getAttribute("data-state")).toBe("closed");
    root.unmount();
  });

  it("Radix Switch: click toggles aria-checked and fires callback", () => {
    const history: boolean[] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(Switch.Root as unknown as (props: never) => unknown, {
        id: "sw-btn",
        onCheckedChange: (checked: boolean) => history.push(checked),
      }),
    );
    flushSync();

    const sw = container.querySelector("#sw-btn") as HTMLButtonElement;
    expect(sw.getAttribute("aria-checked")).toBe("false");

    sw.click();
    flushSync();
    expect(sw.getAttribute("aria-checked")).toBe("true");

    sw.click();
    flushSync();
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(history).toEqual([true, false]);
    root.unmount();
  });

  it("Radix Checkbox: click toggles checked state and fires callback", () => {
    const history: (boolean | "indeterminate")[] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(Checkbox.Root as unknown as (props: never) => unknown, {
        id: "cb-btn",
        onCheckedChange: (checked: boolean | "indeterminate") => history.push(checked),
      }),
    );
    flushSync();

    const cb = container.querySelector("#cb-btn") as HTMLButtonElement;
    expect(cb.getAttribute("aria-checked")).toBe("false");

    cb.click();
    flushSync();
    expect(cb.getAttribute("aria-checked")).toBe("true");
    expect(history).toEqual([true]);
    root.unmount();
  });

  it("Zustand: slice selector isolates re-renders to affected subscriber only", () => {
    interface StoreState {
      alpha: number;
      beta: number;
      incAlpha: () => void;
    }
    const useStore = create<StoreState>((set) => ({
      alpha: 0,
      beta: 100,
      incAlpha: () => set((s) => ({ alpha: s.alpha + 1 })),
    }));

    let alphaRenders = 0;
    let betaRenders = 0;

    function AlphaView(): unknown {
      alphaRenders += 1;
      const alpha = useStore((s) => s.alpha);
      return createElement("span", { id: "z-alpha" }, String(alpha));
    }
    function BetaView(): unknown {
      betaRenders += 1;
      const beta = useStore((s) => s.beta);
      return createElement("span", { id: "z-beta" }, String(beta));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement("div", null, createElement(AlphaView, null), createElement(BetaView, null)),
    );
    flushSync();
    expect(alphaRenders).toBe(1);
    expect(betaRenders).toBe(1);

    useStore.getState().incAlpha();
    flushSync();
    expect(container.querySelector("#z-alpha")?.textContent).toBe("1");
    expect(container.querySelector("#z-beta")?.textContent).toBe("100");
    expect(alphaRenders).toBe(2);
    expect(betaRenders).toBe(1);
    root.unmount();
  });

  it("react-hook-form: validates required field then submits typed value", async () => {
    let submitted: string | null = null;
    function LoginForm(): unknown {
      const {
        register,
        handleSubmit,
        formState: { errors },
      } = useForm<{ email: string }>({ defaultValues: { email: "" } });
      return createElement(
        "form",
        {
          id: "rhf-form",
          onSubmit: handleSubmit((data) => {
            submitted = data.email;
          }),
        },
        createElement("input", {
          id: "rhf-email",
          ...register("email", { required: "Email required" }),
        }),
        errors.email ? createElement("span", { id: "rhf-err" }, errors.email.message) : null,
        createElement("button", { id: "rhf-sub", type: "submit" }, "Send"),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(LoginForm, null));
    flushSync();

    const form = container.querySelector("#rhf-form") as HTMLFormElement;
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
    expect(container.querySelector("#rhf-err")?.textContent).toBe("Email required");
    expect(submitted).toBeNull();

    const input = container.querySelector("#rhf-email") as HTMLInputElement;
    input.value = "dev@reactant.local";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
    expect(submitted).toBe("dev@reactant.local");
    root.unmount();
  });

  it("TanStack Query: pending -> success -> invalidate refetch cycle", async () => {
    let call = 0;
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    function QueryView(): unknown {
      const { data, isPending } = useQuery({
        queryKey: ["greeting"],
        queryFn: async () => {
          call += 1;
          await new Promise((r) => setTimeout(r, 10));
          return `msg-${call}`;
        },
      });
      return createElement("div", { id: "tq-out" }, isPending ? "loading" : (data ?? ""));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        QueryClientProvider as unknown as (props: never) => unknown,
        { client },
        createElement(QueryView, null),
      ),
    );
    flushSync();
    expect(container.querySelector("#tq-out")?.textContent).toBe("loading");

    await new Promise((r) => setTimeout(r, 35));
    flushSync();
    expect(container.querySelector("#tq-out")?.textContent).toBe("msg-1");

    await client.invalidateQueries({ queryKey: ["greeting"] });
    await new Promise((r) => setTimeout(r, 35));
    flushSync();
    expect(container.querySelector("#tq-out")?.textContent).toBe("msg-2");
    client.clear();
    root.unmount();
  });

  it("Stateful controlled filter & sort list interaction", () => {
    const items = [
      { id: 1, name: "Pear" },
      { id: 2, name: "Apple" },
      { id: 3, name: "Apricot" },
    ];
    function FilterList(): unknown {
      const [query, setQuery] = useState("");
      const [asc, setAsc] = useState(true);
      const visible = items
        .filter((x) => x.name.toLowerCase().includes(query.toLowerCase()))
        .sort((a, b) => (asc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
      return createElement(
        "div",
        null,
        createElement("input", {
          id: "fl-q",
          value: query,
          onChange: (e: Event) => setQuery((e.target as HTMLInputElement).value),
        }),
        createElement("button", { id: "fl-sort", onClick: () => setAsc((v) => !v) }, "Sort"),
        createElement(
          "ul",
          null,
          visible.map((x) => createElement("li", { key: x.id }, x.name)),
        ),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(FilterList, null));
    flushSync();

    const getOrder = () =>
      Array.from(container.querySelectorAll("li"))
        .map((li) => li.textContent)
        .join(",");
    expect(getOrder()).toBe("Apple,Apricot,Pear");

    (container.querySelector("#fl-sort") as HTMLButtonElement).click();
    flushSync();
    expect(getOrder()).toBe("Pear,Apricot,Apple");

    const input = container.querySelector("#fl-q") as HTMLInputElement;
    input.value = "ap";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();
    expect(getOrder()).toBe("Apricot,Apple");
    root.unmount();
  });
});
