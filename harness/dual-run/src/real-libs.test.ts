// @vitest-environment happy-dom

import { createElement, useState } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import * as Dialog from "@radix-ui/react-dialog";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { useForm } from "react-hook-form";
import { Provider, useDispatch, useSelector } from "react-redux";
import { MemoryRouter, Route, Routes, useNavigate, useParams } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { create } from "zustand";

describe("Real unpatched npm library compatibility (aliased to @graftdom/*)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched zustand store hooks (useSyncExternalStore) with live DOM updates", () => {
    interface CounterStore {
      readonly count: number;
      readonly inc: () => void;
      readonly reset: () => void;
    }

    const useCounterStore = create<CounterStore>((set) => ({
      count: 0,
      inc: () => set((s) => ({ count: s.count + 1 })),
      reset: () => set({ count: 0 }),
    }));

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function ZustandCounter(): unknown {
      const count = useCounterStore((s) => s.count);
      const inc = useCounterStore((s) => s.inc);
      return createElement("button", { id: "z-btn", onClick: inc }, `Zustand:${count}`);
    }

    root.render(createElement(ZustandCounter, null));
    const btn = container.querySelector("#z-btn") as HTMLButtonElement;
    expect(btn.textContent).toBe("Zustand:0");

    // Click button -> triggers zustand action -> useSyncExternalStore updates DOM
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(btn.textContent).toBe("Zustand:1");

    // External store mutation outside React also updates DOM synchronously
    useCounterStore.getState().inc();
    flushSync();
    expect(btn.textContent).toBe("Zustand:2");

    root.unmount();
    useCounterStore.getState().reset();
  });

  it("runs unpatched @radix-ui/react-dialog (Trigger -> Portal -> Content -> Close)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function RadixDialogDemo(): unknown {
      return createElement(
        Dialog.Root as unknown as (props: never) => unknown,
        null,
        createElement(
          Dialog.Trigger as unknown as (props: never) => unknown,
          { id: "open-dialog" },
          "Open Modal",
        ),
        createElement(
          Dialog.Portal as unknown as (props: never) => unknown,
          null,
          createElement(Dialog.Overlay as unknown as (props: never) => unknown, {
            className: "overlay",
          }),
          createElement(
            Dialog.Content as unknown as (props: never) => unknown,
            { id: "dialog-content" },
            createElement(
              Dialog.Title as unknown as (props: never) => unknown,
              { id: "dialog-title" },
              "Confirm Action",
            ),
            createElement(
              Dialog.Description as unknown as (props: never) => unknown,
              null,
              "Powered by @graftdom",
            ),
            createElement(
              Dialog.Close as unknown as (props: never) => unknown,
              { id: "close-dialog" },
              "Dismiss",
            ),
          ),
        ),
      );
    }

    root.render(createElement(RadixDialogDemo, null));
    flushSync();

    const trigger = container.querySelector("#open-dialog") as HTMLButtonElement;
    expect(trigger).not.toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.body.querySelector("#dialog-content")).toBeNull();

    // Click trigger -> Radix opens Dialog and renders into document.body via createPortal
    trigger.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    const dialog = document.body.querySelector("#dialog-content");
    expect(dialog).not.toBeNull();
    expect(dialog?.getAttribute("role")).toBe("dialog");
    expect(dialog?.getAttribute("data-state")).toBe("open");
    expect(document.body.querySelector("#dialog-title")?.textContent).toBe("Confirm Action");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");

    // Click Dialog.Close -> Radix closes Dialog and unmounts Portal content
    const closeBtn = document.body.querySelector("#close-dialog") as HTMLButtonElement;
    closeBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(document.body.querySelector("#dialog-content")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    root.unmount();
  });

  it("runs unpatched react-hook-form (uncontrolled refs, validation, submit)", async () => {
    interface FormValues {
      readonly email: string;
    }
    const submitted: FormValues[] = [];

    function SignupForm(): unknown {
      const {
        register,
        handleSubmit,
        formState: { errors },
      } = useForm<FormValues>({ defaultValues: { email: "" } });

      const emailField = register("email", { required: "Email is required" });

      return createElement(
        "form",
        {
          id: "rhf-form",
          onSubmit: handleSubmit((data) => {
            submitted.push(data);
          }),
        },
        createElement("input", { id: "rhf-email", type: "text", ...emailField }),
        errors.email ? createElement("span", { id: "rhf-error" }, errors.email.message) : null,
        createElement("button", { id: "rhf-submit", type: "submit" }, "Submit"),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(SignupForm, null));
    flushSync();

    const form = container.querySelector("#rhf-form") as HTMLFormElement;
    const input = container.querySelector("#rhf-email") as HTMLInputElement;

    // Submit empty -> validation error should render
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
    expect(container.querySelector("#rhf-error")?.textContent).toBe("Email is required");
    expect(submitted).toHaveLength(0);

    // Fill input and submit -> valid submission fires
    input.value = "dev@graftdom.dev";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 20));
    flushSync();
    expect(submitted).toEqual([{ email: "dev@graftdom.dev" }]);

    root.unmount();
  });

  it("runs unpatched @tanstack/react-query (QueryClientProvider + useQuery async transition)", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    function UserProfile(): unknown {
      const { data, isPending } = useQuery({
        queryKey: ["user", 1],
        queryFn: async () => {
          await new Promise((r) => setTimeout(r, 10));
          return { name: "Ada Lovelace" };
        },
      });
      if (isPending) {
        return createElement("div", { id: "tq-status" }, "Loading...");
      }
      return createElement("div", { id: "tq-status" }, `User: ${data?.name ?? "unknown"}`);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        QueryClientProvider as unknown as (props: never) => unknown,
        { client: queryClient },
        createElement(UserProfile, null),
      ),
    );
    flushSync();

    expect(container.querySelector("#tq-status")?.textContent).toBe("Loading...");

    await new Promise((r) => setTimeout(r, 40));
    flushSync();

    expect(container.querySelector("#tq-status")?.textContent).toBe("User: Ada Lovelace");

    queryClient.clear();
    root.unmount();
  });

  it("runs unpatched react-router (MemoryRouter, Routes, Route, useNavigate, useParams)", () => {
    function HomePage(): unknown {
      const navigate = useNavigate();
      return createElement(
        "div",
        null,
        createElement("h1", { id: "rr-title" }, "Home"),
        createElement(
          "button",
          { id: "rr-go", onClick: () => navigate("/users/42") },
          "Go to User 42",
        ),
      );
    }

    function UserPage(): unknown {
      const { id } = useParams();
      return createElement("h1", { id: "rr-title" }, `User #${id ?? "none"}`);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        MemoryRouter as unknown as (props: never) => unknown,
        { initialEntries: ["/"] },
        createElement(
          Routes as unknown as (props: never) => unknown,
          null,
          createElement(Route as unknown as (props: never) => unknown, {
            path: "/",
            element: createElement(HomePage, null),
          }),
          createElement(Route as unknown as (props: never) => unknown, {
            path: "/users/:id",
            element: createElement(UserPage, null),
          }),
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#rr-title")?.textContent).toBe("Home");

    const goBtn = container.querySelector("#rr-go") as HTMLButtonElement;
    goBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(container.querySelector("#rr-title")?.textContent).toBe("User #42");
    root.unmount();
  });

  it("runs unpatched framer-motion (motion.div + AnimatePresence mount/toggle)", () => {
    function MotionCard(): unknown {
      const [visible, setVisible] = useState(true);
      return createElement(
        "div",
        null,
        createElement(
          "button",
          { id: "fm-toggle", onClick: () => setVisible((v) => !v) },
          "Toggle",
        ),
        createElement(
          AnimatePresence as unknown as (props: never) => unknown,
          null,
          visible
            ? createElement(
                motion.div as unknown as (props: never) => unknown,
                {
                  key: "box",
                  id: "fm-box",
                  initial: { opacity: 0, scale: 0.9 },
                  animate: { opacity: 1, scale: 1 },
                  transition: { duration: 0 },
                },
                "Animated Box",
              )
            : null,
        ),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(MotionCard, null));
    flushSync();

    const box = container.querySelector("#fm-box") as HTMLDivElement | null;
    expect(box).not.toBeNull();
    expect(box?.textContent).toBe("Animated Box");

    const toggle = container.querySelector("#fm-toggle") as HTMLButtonElement;
    toggle.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(container.querySelector("#fm-box")).toBeNull();
    root.unmount();
  });

  it("runs unpatched @reduxjs/toolkit + react-redux (Provider, useSelector, useDispatch)", () => {
    const counterSlice = createSlice({
      name: "counter",
      initialState: { value: 10 },
      reducers: {
        incrementBy: (state, action: { payload: number }) => {
          state.value += action.payload;
        },
      },
    });

    const store = configureStore({ reducer: { counter: counterSlice.reducer } });
    type RootState = ReturnType<typeof store.getState>;

    function ReduxCounter(): unknown {
      const value = useSelector((s: RootState) => s.counter.value);
      const dispatch = useDispatch();
      return createElement(
        "button",
        {
          id: "rtk-btn",
          onClick: () => dispatch(counterSlice.actions.incrementBy(5)),
        },
        `Redux:${value}`,
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Provider as unknown as (props: never) => unknown,
        { store },
        createElement(ReduxCounter, null),
      ),
    );
    flushSync();

    const btn = container.querySelector("#rtk-btn") as HTMLButtonElement;
    expect(btn.textContent).toBe("Redux:10");

    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();
    expect(btn.textContent).toBe("Redux:15");

    store.dispatch(counterSlice.actions.incrementBy(7));
    flushSync();
    expect(btn.textContent).toBe("Redux:22");

    root.unmount();
  });
});
