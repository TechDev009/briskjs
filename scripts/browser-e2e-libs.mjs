import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function findChromiumBinary() {
  const envPath = process.env["CHROME_PATH"];
  if (envPath && existsSync(envPath)) return envPath;

  const cacheDir = join(homedir(), "Library/Caches/ms-playwright");
  if (existsSync(cacheDir)) {
    const entries = readdirSync(cacheDir)
      .filter((name) => name.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();
    for (const entry of entries) {
      const candidate = join(
        cacheDir,
        entry,
        "chrome-headless-shell-mac-arm64/chrome-headless-shell",
      );
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

const chromePath = findChromiumBinary();
if (!chromePath) {
  console.error("Chromium binary not found. Set CHROME_PATH or install Playwright Chromium.");
  process.exit(1);
}

const ALIAS_MAP = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.edge", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.browser", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["scheduler", join(ROOT, "harness/dual-run/src/shims/scheduler.ts")],
  [
    "use-sync-external-store/shim",
    join(ROOT, "harness/dual-run/src/shims/use-sync-external-store-shim.ts"),
  ],
  [
    "use-sync-external-store/shim/index.js",
    join(ROOT, "harness/dual-run/src/shims/use-sync-external-store-shim.ts"),
  ],
  [
    "use-sync-external-store/shim/with-selector",
    join(ROOT, "harness/dual-run/src/shims/use-sync-external-store-with-selector.ts"),
  ],
  [
    "use-sync-external-store/shim/with-selector.js",
    join(ROOT, "harness/dual-run/src/shims/use-sync-external-store-with-selector.ts"),
  ],
  [
    "use-sync-external-store/with-selector",
    join(ROOT, "harness/dual-run/src/shims/use-sync-external-store-with-selector.ts"),
  ],
  ["@reactant/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@reactant/security", join(ROOT, "packages/security/src/index.ts")],
  ["@reactant/core", join(ROOT, "packages/core/src/index.ts")],
  ["@reactant/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@reactant/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const engineAliasPlugin = {
  name: "engine-react-alias",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      const target = ALIAS_MAP.get(args.path);
      if (target) return { path: target };
      return null;
    });
  },
};

const ENTRY_CODE = `
import * as React from "react";
import { createRoot, flushSync } from "react-dom/client";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import * as Accordion from "@radix-ui/react-accordion";
import * as Toast from "@radix-ui/react-toast";
import { Disclosure, DisclosureContent, DisclosureProvider } from "@ariakit/react";
import { ToggleButton } from "react-aria-components";
import { create } from "zustand";
import { Store, useStore } from "@tanstack/react-store";
import { createMachine } from "xstate";
import { useMachine } from "@xstate/react";
import { computed, signal } from "@preact/signals-react";
import { useSignals } from "@preact/signals-react/runtime";
import { observable } from "@legendapp/state";
import { useSelector } from "@legendapp/state/react";
import { atom, useAtom, useAtomValue } from "jotai";
import { useForm } from "react-hook-form";
import { Command } from "cmdk";
import { OTPInput } from "input-otp";
import { createCallable } from "react-call";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Check, Search, Star } from "lucide-react";
import { StickToBottom } from "use-stick-to-bottom";
import Confetti from "react-confetti";

const h = React.createElement;

function wait(ms) {
  return new Promise((res) => setTimeout(res, ms));
}

function waitFrames(n = 3) {
  return new Promise((res) => {
    let done = false;
    let rafTicks = 0;
    const finish = (timedOut) => {
      if (done) return;
      done = true;
      res({ rafTicks, timedOut });
    };
    const timer = setTimeout(() => finish(true), 400);
    let left = n;
    const step = () => {
      if (done) return;
      rafTicks += 1;
      if ((left -= 1) <= 0) {
        clearTimeout(timer);
        finish(false);
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

function setInputValue(el, value) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (proto && proto.set) proto.set.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

function mount(node) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(node));
  return {
    host,
    root,
    cleanup() {
      flushSync(() => root.unmount());
      host.remove();
    },
  };
}

const CASES = [
  {
    name: "framer-motion (motion.div mounts & updates inline animated styles)",
    async run() {
      const renders = [];
      function Box() {
        const [active, setActive] = React.useState(false);
        renders.push(active);
        return h("div", null,
          h("button", { id: "fm-btn", onClick: () => setActive(true) }, "Go"),
          h(motion.div, {
            id: "fm-box",
            initial: { opacity: 0.4, x: 0 },
            animate: { opacity: active ? 1 : 0.4, x: active ? 40 : 0 },
            transition: { duration: 0 },
          }, "Anim"),
        );
      }
      const origRaf = window.requestAnimationFrame;
      const origCaf = window.cancelAnimationFrame;
      let nextId = 1;
      const pending = new Map();
      // Under Chromium --virtual-time-budget, native rAF can emit 0 ticks; drive real 16ms frames.
      window.requestAnimationFrame = (cb) => {
        const id = nextId++;
        const t = setTimeout(() => {
          pending.delete(id);
          cb(performance.now());
        }, 16);
        pending.set(id, t);
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        const t = pending.get(id);
        if (t !== undefined) {
          clearTimeout(t);
          pending.delete(id);
        }
      };
      try {
        const m = mount(h(Box, null));
        await wait(60);
        const initFrames = await waitFrames(4);
        const initOpacity = m.host.querySelector("#fm-box")?.style.opacity;
        m.host.querySelector("#fm-btn").click();
        flushSync(() => {});
        await wait(200);
        const finalFrames = await waitFrames(6);
        const box = m.host.querySelector("#fm-box");
        const rawStyle = box ? box.getAttribute("style") : null;
        const finalOpacity = box ? getComputedStyle(box).opacity : null;
        const finalTransform = box ? box.style.transform : "";
        const prefersReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? null;
        const bodyStyle = document.body.getAttribute("style");
        const now = performance.now();
        m.cleanup();
        return {
          passed: box !== null && Number(finalOpacity) >= 0.99 && finalTransform.includes("40px"),
          renders, initOpacity, finalOpacity, finalTransform, rawStyle,
          initFrames, finalFrames, prefersReducedMotion, bodyStyle, now,
        };
      } finally {
        for (const t of pending.values()) clearTimeout(t);
        pending.clear();
        window.requestAnimationFrame = origRaf;
        window.cancelAnimationFrame = origCaf;
      }
    },
  },
  {
    name: "@radix-ui/react-dialog (open portal, aria-modal, Escape close)",
    async run() {
      const m = mount(
        h(Dialog.Root, null,
          h(Dialog.Trigger, { id: "dlg-trig" }, "Open"),
          h(Dialog.Portal, null,
            h(Dialog.Content, { id: "dlg-content" },
              h(Dialog.Title, null, "Settings"),
              h(Dialog.Description, null, "Configure workspace"),
              h(Dialog.Close, { id: "dlg-close" }, "Close"),
            ),
          ),
        ),
      );
      const trigger = m.host.querySelector("#dlg-trig");
      flushSync(() => trigger.click());
      await wait(20);
      const content = document.querySelector("#dlg-content");
      const openOk =
        content !== null &&
        content.getAttribute("role") === "dialog" &&
        document.body.contains(content) &&
        !m.host.contains(content);
      content?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      flushSync(() => {});
      await wait(20);
      const closedOk = document.querySelector("#dlg-content") === null;
      m.cleanup();
      return { passed: openOk && closedOk, openOk, closedOk };
    },
  },
  {
    name: "@radix-ui/react-tabs (click switch, panel swap, ARIA states)",
    async run() {
      const m = mount(
        h(Tabs.Root, { defaultValue: "a" },
          h(Tabs.List, null,
            h(Tabs.Trigger, { id: "tab-a", value: "a" }, "Tab A"),
            h(Tabs.Trigger, { id: "tab-b", value: "b" }, "Tab B"),
          ),
          h(Tabs.Content, { id: "panel-a", value: "a" }, "Alpha"),
          h(Tabs.Content, { id: "panel-b", value: "b" }, "Beta"),
        ),
      );
      const initA = m.host.querySelector("#tab-a")?.getAttribute("aria-selected");
      const initPanel = m.host.querySelector("#panel-a")?.textContent;
      const tabB = m.host.querySelector("#tab-b");
      flushSync(() => {
        tabB.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
        tabB.click();
      });
      await wait(15);
      const afterB = tabB.getAttribute("aria-selected");
      const afterState = tabB.getAttribute("data-state");
      const afterPanel = m.host.querySelector("#panel-b")?.textContent;
      m.cleanup();
      return {
        passed: initA === "true" && initPanel === "Alpha" && afterB === "true" && afterState === "active" && afterPanel === "Beta",
        initA, afterB, afterState, afterPanel,
      };
    },
  },
  {
    name: "@radix-ui/react-accordion (single mode expand & mutually exclusive collapse)",
    async run() {
      const m = mount(
        h(Accordion.Root, { type: "single", collapsible: true },
          h(Accordion.Item, { value: "i1" },
            h(Accordion.Header, null, h(Accordion.Trigger, { id: "acc-t1" }, "One")),
            h(Accordion.Content, { id: "acc-c1" }, "Body 1"),
          ),
          h(Accordion.Item, { value: "i2" },
            h(Accordion.Header, null, h(Accordion.Trigger, { id: "acc-t2" }, "Two")),
            h(Accordion.Content, { id: "acc-c2" }, "Body 2"),
          ),
        ),
      );
      flushSync(() => m.host.querySelector("#acc-t1").click());
      const s1Open = m.host.querySelector("#acc-t1")?.getAttribute("aria-expanded") === "true" &&
        m.host.querySelector("#acc-c1")?.textContent === "Body 1";
      flushSync(() => m.host.querySelector("#acc-t2").click());
      const s2Open = m.host.querySelector("#acc-t2")?.getAttribute("aria-expanded") === "true" &&
        m.host.querySelector("#acc-t1")?.getAttribute("aria-expanded") === "false" &&
        m.host.querySelector("#acc-c2")?.textContent === "Body 2";
      m.cleanup();
      return { passed: s1Open && s2Open, s1Open, s2Open };
    },
  },
  {
    name: "@radix-ui/react-toast (portal viewport, dispatch, dismiss, re-open)",
    async run() {
      function Demo() {
        const [open, setOpen] = React.useState(false);
        const [msg, setMsg] = React.useState("Saved v1");
        return h(Toast.Provider, { swipeDirection: "right", duration: 60000 },
          h("button", { id: "toast-fire", onClick: () => setOpen(true) }, "Fire"),
          h("button", { id: "toast-v2", onClick: () => { setMsg("Saved v2"); setOpen(true); } }, "Fire2"),
          h(Toast.Root, { open, onOpenChange: setOpen, id: "toast-root" },
            h(Toast.Title, { id: "toast-title" }, msg),
            h(Toast.Close, { id: "toast-close" }, "Dismiss"),
          ),
          h(Toast.Viewport, { id: "toast-vp" }),
        );
      }
      const m = mount(h(Demo, null));
      flushSync(() => m.host.querySelector("#toast-fire").click());
      await wait(15);
      const t1 = document.querySelector("#toast-title")?.textContent;
      flushSync(() => document.querySelector("#toast-close")?.click());
      await wait(15);
      const vpAlive = document.querySelector("#toast-vp") !== null;
      flushSync(() => m.host.querySelector("#toast-v2").click());
      await wait(15);
      const t2 = document.querySelector("#toast-title")?.textContent;
      m.cleanup();
      return { passed: t1 === "Saved v1" && vpAlive && t2 === "Saved v2", t1, vpAlive, t2 };
    },
  },
  {
    name: "@ariakit/react (DisclosureProvider toggle + aria-expanded)",
    async run() {
      const m = mount(
        h(DisclosureProvider, null,
          h(Disclosure, { id: "ak-btn" }, "Toggle"),
          h(DisclosureContent, { id: "ak-panel" }, "Secret content"),
        ),
      );
      const btn = m.host.querySelector("#ak-btn");
      const initExpanded = btn.getAttribute("aria-expanded");
      flushSync(() => btn.click());
      await wait(15);
      const openExpanded = btn.getAttribute("aria-expanded");
      const panelText = m.host.querySelector("#ak-panel")?.textContent;
      flushSync(() => btn.click());
      await wait(15);
      const closedExpanded = btn.getAttribute("aria-expanded");
      m.cleanup();
      return {
        passed: initExpanded === "false" && openExpanded === "true" && panelText === "Secret content" && closedExpanded === "false",
        initExpanded, openExpanded, closedExpanded,
      };
    },
  },
  {
    name: "react-aria-components (ToggleButton aria-pressed & data-selected)",
    async run() {
      const m = mount(h(ToggleButton, { id: "ra-toggle" }, "Pin"));
      const btn = m.host.querySelector("#ra-toggle");
      const init = btn.getAttribute("aria-pressed");
      flushSync(() => {
        btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, button: 0 }));
        btn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1, button: 0 }));
        btn.click();
      });
      await wait(15);
      const after = btn.getAttribute("aria-pressed");
      const selected = btn.hasAttribute("data-selected");
      m.cleanup();
      return { passed: init === "false" && after === "true" && selected, init, after, selected };
    },
  },
  {
    name: "zustand (multi-slice store + selector isolation across siblings)",
    async run() {
      const useCart = create((set) => ({
        items: [{ id: 1, price: 10 }],
        filter: "all",
        add: (item) => set((s) => ({ items: [...s.items, item] })),
        setFilter: (filter) => set({ filter }),
      }));
      let totalRenders = 0;
      function Total() {
        totalRenders += 1;
        const total = useCart((s) => s.items.reduce((sum, x) => sum + x.price, 0));
        return h("span", { id: "z-total" }, String(total));
      }
      function Filter() {
        const filter = useCart((s) => s.filter);
        return h("span", { id: "z-filter" }, filter);
      }
      const m = mount(h("div", null, h(Total, null), h(Filter, null)));
      const before = m.host.querySelector("#z-total")?.textContent;
      const rendersBeforeFilter = totalRenders;
      flushSync(() => useCart.getState().setFilter("active"));
      const rendersAfterFilter = totalRenders;
      flushSync(() => useCart.getState().add({ id: 2, price: 25 }));
      const after = m.host.querySelector("#z-total")?.textContent;
      const filterText = m.host.querySelector("#z-filter")?.textContent;
      m.cleanup();
      return {
        passed: before === "10" && after === "35" && filterText === "active" && rendersAfterFilter === rendersBeforeFilter,
        before, after, filterText, rendersBeforeFilter, rendersAfterFilter,
      };
    },
  },
  {
    name: "@tanstack/react-store (Store + derived useStore selector)",
    async run() {
      const store = new Store({ qty: 2, unit: 15 });
      function Summary() {
        const total = useStore(store, (s) => s.qty * s.unit);
        return h("span", { id: "ts-total" }, String(total));
      }
      const m = mount(h(Summary, null));
      const t1 = m.host.querySelector("#ts-total")?.textContent;
      flushSync(() => store.setState((s) => ({ ...s, qty: 4 })));
      const t2 = m.host.querySelector("#ts-total")?.textContent;
      m.cleanup();
      return { passed: t1 === "30" && t2 === "60", t1, t2 };
    },
  },
  {
    name: "@xstate/react + xstate (finite state machine transitions)",
    async run() {
      const workflow = createMachine({
        id: "wf",
        initial: "idle",
        states: {
          idle: { on: { SUBMIT: "loading" } },
          loading: { on: { OK: "done", FAIL: "error" } },
          done: {},
          error: { on: { RETRY: "loading" } },
        },
      });
      function WfView() {
        const [state, send] = useMachine(workflow);
        return h("div", null,
          h("span", { id: "xs-state" }, String(state.value)),
          h("button", { id: "xs-submit", onClick: () => send({ type: "SUBMIT" }) }, "Go"),
          h("button", { id: "xs-fail", onClick: () => send({ type: "FAIL" }) }, "Fail"),
          h("button", { id: "xs-retry", onClick: () => send({ type: "RETRY" }) }, "Retry"),
          h("button", { id: "xs-ok", onClick: () => send({ type: "OK" }) }, "Ok"),
        );
      }
      const m = mount(h(WfView, null));
      const seen = [m.host.querySelector("#xs-state")?.textContent];
      for (const id of ["#xs-submit", "#xs-fail", "#xs-retry", "#xs-ok"]) {
        flushSync(() => m.host.querySelector(id).click());
        seen.push(m.host.querySelector("#xs-state")?.textContent);
      }
      m.cleanup();
      const expected = "idle>loading>error>loading>done";
      return { passed: seen.join(">") === expected, seen: seen.join(">") };
    },
  },
  {
    name: "@preact/signals-react (signal + computed + useSignals)",
    async run() {
      const base = signal(5);
      const doubled = computed(() => base.value * 2);
      function View() {
        useSignals();
        return h("output", { id: "sig-out" }, base.value + ":" + doubled.value);
      }
      const m = mount(h(View, null));
      const v1 = m.host.querySelector("#sig-out")?.textContent;
      flushSync(() => { base.value = 12; });
      const v2 = m.host.querySelector("#sig-out")?.textContent;
      m.cleanup();
      return { passed: v1 === "5:10" && v2 === "12:24", v1, v2 };
    },
  },
  {
    name: "@legendapp/state (observable + useSelector fine-grained sync)",
    async run() {
      const obs$ = observable({ user: { score: 100 } });
      function Score() {
        const s = useSelector(() => obs$.user.score.get());
        return h("span", { id: "leg-out" }, String(s));
      }
      const m = mount(h(Score, null));
      const v1 = m.host.querySelector("#leg-out")?.textContent;
      flushSync(() => obs$.user.score.set(250));
      const v2 = m.host.querySelector("#leg-out")?.textContent;
      m.cleanup();
      return { passed: v1 === "100" && v2 === "250", v1, v2 };
    },
  },
  {
    name: "jotai (derived atom graph + useAtom update)",
    async run() {
      const countAtom = atom(3);
      const tripleAtom = atom((get) => get(countAtom) * 3);
      function Control() {
        const [n, setN] = useAtom(countAtom);
        return h("button", { id: "j-inc", onClick: () => setN((x) => x + 2) }, String(n));
      }
      function Readout() {
        const t = useAtomValue(tripleAtom);
        return h("span", { id: "j-triple" }, String(t));
      }
      const m = mount(h("div", null, h(Control, null), h(Readout, null)));
      const before = m.host.querySelector("#j-triple")?.textContent;
      flushSync(() => m.host.querySelector("#j-inc").click());
      const after = m.host.querySelector("#j-triple")?.textContent;
      m.cleanup();
      return { passed: before === "9" && after === "15", before, after };
    },
  },
  {
    name: "react-hook-form (validation error, valid submit, reset)",
    async run() {
      let submitted = null;
      function Form() {
        const { register, handleSubmit, reset, formState: { errors } } = useForm({
          defaultValues: { email: "" },
        });
        return h("form", {
          id: "rhf-form",
          onSubmit: handleSubmit((data) => { submitted = data; }),
        },
          h("input", { id: "rhf-email", ...register("email", { required: "Email required" }) }),
          errors.email ? h("span", { id: "rhf-err" }, String(errors.email.message)) : null,
          h("button", { id: "rhf-sub", type: "submit" }, "Send"),
          h("button", { id: "rhf-rst", type: "button", onClick: () => reset() }, "Reset"),
        );
      }
      const m = mount(h(Form, null));
      flushSync(() => m.host.querySelector("#rhf-sub").click());
      await wait(25);
      const errMsg = m.host.querySelector("#rhf-err")?.textContent;
      setInputValue(m.host.querySelector("#rhf-email"), "dev@reactant.test");
      flushSync(() => m.host.querySelector("#rhf-sub").click());
      await wait(25);
      const clearedErr = m.host.querySelector("#rhf-err") === null;
      flushSync(() => m.host.querySelector("#rhf-rst").click());
      await wait(15);
      const afterReset = m.host.querySelector("#rhf-email")?.value;
      m.cleanup();
      return {
        passed: errMsg === "Email required" && clearedErr && submitted?.email === "dev@reactant.test" && afterReset === "",
        errMsg, clearedErr, submitted, afterReset,
      };
    },
  },
  {
    name: "cmdk (command palette live search filtering + onSelect)",
    async run() {
      let picked = null;
      const m = mount(
        h(Command, { label: "Menu" },
          h(Command.Input, { id: "cmd-inp", placeholder: "Search..." }),
          h(Command.List, null,
            h(Command.Item, { value: "billing", onSelect: (v) => { picked = v; } }, "Billing"),
            h(Command.Item, { value: "profile", onSelect: (v) => { picked = v; } }, "Profile"),
            h(Command.Item, { value: "security", onSelect: (v) => { picked = v; } }, "Security"),
          ),
        ),
      );
      const initCount = m.host.querySelectorAll("[cmdk-item]").length;
      flushSync(() => setInputValue(m.host.querySelector("input[cmdk-input]"), "sec"));
      await wait(20);
      const filtered = Array.from(m.host.querySelectorAll("[cmdk-item]"));
      const filteredOk = filtered.length === 1 && filtered[0].textContent === "Security";
      flushSync(() => filtered[0]?.click());
      await wait(15);
      m.cleanup();
      return { passed: initCount === 3 && filteredOk && picked === "security", initCount, filteredCount: filtered.length, picked };
    },
  },
  {
    name: "input-otp (multi-digit typing triggers onComplete)",
    async run() {
      let completed = null;
      const m = mount(
        h(OTPInput, {
          maxLength: 4,
          onComplete: (val) => { completed = val; },
          render: ({ slots }) =>
            h("div", { id: "otp-wrap" },
              slots.map((slot, idx) => h("span", { key: idx, "data-slot": idx }, slot.char ?? "")),
            ),
        }),
      );
      const inp = m.host.querySelector("input");
      flushSync(() => setInputValue(inp, "4829"));
      await wait(20);
      const slotText = Array.from(m.host.querySelectorAll("[data-slot]")).map((n) => n.textContent).join("");
      m.cleanup();
      return { passed: completed === "4829" && slotText === "4829", completed, slotText };
    },
  },
  {
    name: "react-call (imperative callable modal resolve & clean unmount)",
    async run() {
      const Confirm = createCallable(
        ({ call, title }) =>
          h("div", { id: "rc-modal" },
            h("p", { id: "rc-title" }, title),
            h("button", { id: "rc-ok", onClick: () => call.end("confirmed") }, "OK"),
          ),
        0,
      );
      const m = mount(h(Confirm.Root, null));
      const pending = Confirm.call({ title: "Ship release?" });
      flushSync(() => {});
      await wait(15);
      const title = m.host.querySelector("#rc-title")?.textContent;
      flushSync(() => m.host.querySelector("#rc-ok").click());
      const resolved = await pending;
      await wait(15);
      const unmounted = m.host.querySelector("#rc-modal") === null;
      m.cleanup();
      return { passed: title === "Ship release?" && resolved === "confirmed" && unmounted, title, resolved, unmounted };
    },
  },
  {
    name: "react-zoom-pan-pinch (real layout rect + programmatic zoomIn)",
    async run() {
      let apiRef = null;
      const m = mount(
        h("div", { style: { width: "300px", height: "200px" } },
          h(TransformWrapper, { initialScale: 1, ref: (r) => { apiRef = r; } },
            h(TransformComponent, null,
              h("div", { id: "zpp-box", style: { width: "120px", height: "80px" } }, "Map"),
            ),
          ),
        ),
      );
      await wait(20);
      const wrapper = m.host.querySelector(".react-transform-wrapper");
      const content = m.host.querySelector(".react-transform-component");
      const rect = wrapper ? wrapper.getBoundingClientRect() : null;
      const hasGeometry = rect !== null && rect.width > 0 && rect.height > 0;
      const beforeTransform = content ? content.style.transform : "";
      if (apiRef && typeof apiRef.zoomIn === "function") {
        flushSync(() => apiRef.zoomIn(0.5, 0));
      }
      await wait(50);
      const afterTransform = content ? content.style.transform : "";
      const zoomed = afterTransform !== beforeTransform || afterTransform.includes("scale(");
      m.cleanup();
      return { passed: hasGeometry && zoomed, width: rect?.width, beforeTransform, afterTransform };
    },
  },
  {
    name: "@tanstack/react-query (async fetch, cache, invalidate refetch)",
    async run() {
      let calls = 0;
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      function Profile() {
        const { data, isLoading } = useQuery({
          queryKey: ["user"],
          queryFn: async () => {
            calls += 1;
            await wait(10);
            return { name: "Ada v" + calls };
          },
        });
        return h("span", { id: "rq-out" }, isLoading ? "loading" : data?.name);
      }
      const m = mount(h(QueryClientProvider, { client: qc }, h(Profile, null)));
      const during = m.host.querySelector("#rq-out")?.textContent;
      await wait(80);
      const first = m.host.querySelector("#rq-out")?.textContent;
      await qc.invalidateQueries({ queryKey: ["user"] });
      await wait(80);
      const second = m.host.querySelector("#rq-out")?.textContent;
      m.cleanup();
      return { passed: during === "loading" && first === "Ada v1" && second === "Ada v2", during, first, second };
    },
  },
  {
    name: "lucide-react (real SVG namespace URI & measurable getBBox)",
    async run() {
      const m = mount(
        h("div", null,
          h(Search, { id: "ic-search", size: 24 }),
          h(Check, { id: "ic-check", size: 20 }),
          h(Star, { id: "ic-star", size: 18 }),
        ),
      );
      const svgs = Array.from(m.host.querySelectorAll("svg"));
      const allSvgNs = svgs.length === 3 && svgs.every((s) => s.namespaceURI === "http://www.w3.org/2000/svg");
      const bbox = svgs[0] ? svgs[0].getBBox() : null;
      const hasBox = bbox !== null && bbox.width > 0 && bbox.height > 0;
      m.cleanup();
      return { passed: allSvgNs && hasBox, count: svgs.length, bboxWidth: bbox?.width };
    },
  },
  {
    name: "use-stick-to-bottom (streaming message append + scroll geometry)",
    async run() {
      function Stream() {
        const [msgs, setMsgs] = React.useState(["msg-1"]);
        return h("div", null,
          h("button", { id: "stb-add", onClick: () => setMsgs((p) => [...p, "msg-" + (p.length + 1)]) }, "Add"),
          h("div", { style: { height: "80px", overflow: "auto" } },
            h(StickToBottom, { id: "stb-wrap", style: { height: "80px" } },
              h(StickToBottom.Content, { id: "stb-list" },
                msgs.map((t) => h("p", { key: t, className: "stb-row", style: { height: "40px", margin: 0 } }, t)),
              ),
            ),
          ),
        );
      }
      const m = mount(h(Stream, null));
      for (let i = 0; i < 4; i += 1) {
        flushSync(() => m.host.querySelector("#stb-add").click());
      }
      await wait(30);
      const rows = m.host.querySelectorAll(".stb-row").length;
      const list = m.host.querySelector("#stb-list");
      const scrollH = list ? list.scrollHeight : 0;
      m.cleanup();
      return { passed: rows === 5 && scrollH >= 150, rows, scrollH };
    },
  },
  {
    name: "react-confetti (real 2D canvas context & active animation dimensions)",
    async run() {
      const m = mount(h(Confetti, { width: 320, height: 180, numberOfPieces: 20, recycle: false }));
      await wait(50);
      const canvas = m.host.querySelector("canvas");
      const ctx = canvas ? canvas.getContext("2d") : null;
      const ok = canvas !== null && ctx !== null && canvas.width === 320 && canvas.height === 180;
      m.cleanup();
      return { passed: ok, width: canvas?.width, height: canvas?.height, hasCtx: Boolean(ctx) };
    },
  },
];

(async () => {
  const pageErrors = [];
  window.addEventListener("error", (ev) => pageErrors.push(ev.message || "error"));
  window.addEventListener("unhandledrejection", (ev) => pageErrors.push(String(ev.reason)));

  const results = [];
  for (const c of CASES) {
    try {
      const outcome = await c.run();
      results.push({ name: c.name, ...outcome });
    } catch (err) {
      results.push({ name: c.name, passed: false, error: String(err && err.stack || err) });
    }
  }

  const pre = document.createElement("pre");
  pre.id = "__E2E_LIBS_RESULT__";
  pre.textContent = JSON.stringify({ results, pageErrors });
  document.body.appendChild(pre);
})();
`;

const bundle = await build({
  stdin: {
    contents: ENTRY_CODE,
    resolveDir: ROOT,
    loader: "js",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  plugins: [engineAliasPlugin],
});

const js = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const htmlFile = join(tmpdir(), `react-new-e2e-libs-${process.pid}.html`);
writeFileSync(
  htmlFile,
  `<!doctype html><html><head><meta charset="utf-8"><title>react-new Chromium Libs E2E</title></head><body><script>${js}</script></body></html>`,
  "utf8",
);

let stdout = "";
let stderr = "";
try {
  const exit = await new Promise((res, rej) => {
    const child = spawn(
      chromePath,
      [
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--virtual-time-budget=15000",
        "--dump-dom",
        pathToFileURL(htmlFile).href,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", rej);
    child.once("close", res);
  });
  if (exit !== 0 && !stdout.includes("__E2E_LIBS_RESULT__")) {
    throw new Error(`Chromium exited with code ${exit}: ${stderr}`);
  }
} finally {
  rmSync(htmlFile, { force: true });
}

const match = stdout.match(/<pre id="__E2E_LIBS_RESULT__">([\s\S]*?)<\/pre>/);
if (!match) {
  console.error("Failed to extract __E2E_LIBS_RESULT__ from Chromium DOM output.");
  if (stderr) console.error(stderr);
  process.exit(1);
}

const decoded = match[1]
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&amp;/g, "&");

const { results, pageErrors } = JSON.parse(decoded);

let failed = 0;
const rows = [];
for (const r of results) {
  if (!r.passed) {
    failed += 1;
    console.error(`\n[FAIL] ${r.name}`);
    console.error("  details:", JSON.stringify(r));
  }
  rows.push({
    Library: r.name,
    Status: r.passed ? "PASS" : "FAIL",
  });
}

if (pageErrors.length > 0) {
  failed += pageErrors.length;
  console.error("\n[PAGE ERRORS]", pageErrors);
}

console.log(
  "\n=== Real-Chromium Interactive E2E Report: 22 Unpatched npm Libraries on @reactant ===",
);
console.table(rows);
console.log(
  `${results.filter((r) => r.passed).length}/${results.length} library E2E flows passed (${pageErrors.length} page errors).`,
);
process.exit(failed > 0 ? 1 : 0);
