import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { TEMP_DIR } from "./lib/temp.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OSS_DIR = process.env["OSS_TARGETS_DIR"] ?? "/tmp/engine-oss-targets";

const entries = existsSync(OSS_DIR) ? readdirSync(OSS_DIR) : [];
const EXCALIDRAW_DIR = join(OSS_DIR, "excalidraw");
const SHADCN_DIR = join(OSS_DIR, "ui");
const calFolder = entries.find((n) => n.startsWith("cal"));
const CAL_DIR = calFolder ? join(OSS_DIR, calFolder) : "";

for (const [name, dir] of [
  ["excalidraw", EXCALIDRAW_DIR],
  ["shadcn/ui", SHADCN_DIR],
  ["cal", CAL_DIR],
]) {
  if (!dir || !existsSync(dir)) {
    console.error(`Missing ${name} at ${dir}`);
    process.exit(1);
  }
}

const ENGINE_ALIAS = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.edge", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.browser", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@briskjs/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@briskjs/security", join(ROOT, "packages/security/src/index.ts")],
  ["@briskjs/core", join(ROOT, "packages/core/src/index.ts")],
  ["@briskjs/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@briskjs/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const RADIX_UMBRELLA = `
export * as Accordion from "@radix-ui/react-accordion";
export * as AlertDialog from "@radix-ui/react-alert-dialog";
export * as Avatar from "@radix-ui/react-avatar";
export * as Checkbox from "@radix-ui/react-checkbox";
export * as Collapsible from "@radix-ui/react-collapsible";
export * as Dialog from "@radix-ui/react-dialog";
export * as DropdownMenu from "@radix-ui/react-dropdown-menu";
export * as HoverCard from "@radix-ui/react-hover-card";
export * as Popover from "@radix-ui/react-popover";
export * as Progress from "@radix-ui/react-progress";
export * as RadioGroup from "@radix-ui/react-radio-group";
export * as Separator from "@radix-ui/react-separator";
export * as Slider from "@radix-ui/react-slider";
export * as Slot from "@radix-ui/react-slot";
export * as Switch from "@radix-ui/react-switch";
export * as Tabs from "@radix-ui/react-tabs";
export * as Tooltip from "@radix-ui/react-tooltip";
`;

const CN_SHIM = `
function toVal(mix) {
  if (!mix) return "";
  if (typeof mix === "string" || typeof mix === "number") return String(mix);
  if (Array.isArray(mix)) return mix.map(toVal).filter(Boolean).join(" ");
  if (typeof mix === "object") {
    return Object.keys(mix).filter((k) => mix[k]).join(" ");
  }
  return "";
}
export function cn(...inputs) {
  return inputs.map(toVal).filter(Boolean).join(" ");
}
export function clsx(...inputs) {
  return cn(...inputs);
}
export default cn;
`;

const CVA_SHIM = `
import { cn } from "cn";
export function cva(base, config) {
  return (props = {}) => {
    const out = [base];
    const variants = config?.variants || {};
    const defaults = config?.defaultVariants || {};
    for (const key of Object.keys(variants)) {
      const val = props[key] ?? defaults[key];
      if (val !== undefined && variants[key][val]) out.push(variants[key][val]);
    }
    if (props.className) out.push(props.className);
    if (props.class) out.push(props.class);
    return cn(...out);
  };
}
`;

function makePlugin(useEngine) {
  return {
    name: useEngine ? "oss-shadow-engine" : "oss-shadow-react",
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (useEngine && ENGINE_ALIAS.has(args.path)) {
          return { path: ENGINE_ALIAS.get(args.path) };
        }
        if (args.path === "radix-ui") return { path: "radix-ui", namespace: "shim" };
        if (args.path === "cn" || args.path === "clsx" || args.path === "classnames") {
          return { path: "cn", namespace: "shim" };
        }
        if (args.path === "class-variance-authority") return { path: "cva", namespace: "shim" };
        if (args.path === "next/link") return { path: "next-link", namespace: "shim" };
        if (args.path === "@calcom/ui/classNames") return { path: "cn", namespace: "shim" };
        if (args.path.startsWith("@/registry/new-york-v4/")) {
          const target = join(SHADCN_DIR, "apps/v4", args.path.slice(2));
          for (const ext of ["", ".tsx", ".ts"]) {
            if (existsSync(target + ext)) return { path: target + ext };
          }
        }
        if (args.path === "../button" && args.resolveDir.includes("engine-oss-targets/cal")) {
          return { path: "cal-button", namespace: "shim" };
        }
        if (args.path === "../icon" && args.resolveDir.includes("engine-oss-targets/cal")) {
          return { path: "cal-icon", namespace: "shim" };
        }
        if (args.path.endsWith(".css") || args.path.endsWith(".scss")) {
          return { path: args.path, namespace: "css-stub" };
        }
        if (args.path.startsWith("node:")) return { path: args.path, external: true };
        return null;
      });
      b.onLoad({ filter: /.*/, namespace: "css-stub" }, () => ({ contents: "", loader: "js" }));
      b.onLoad({ filter: /^radix-ui$/, namespace: "shim" }, () => ({
        contents: RADIX_UMBRELLA,
        loader: "js",
        resolveDir: ROOT,
      }));
      b.onLoad({ filter: /^cn$/, namespace: "shim" }, () => ({ contents: CN_SHIM, loader: "js" }));
      b.onLoad({ filter: /^cva$/, namespace: "shim" }, () => ({
        contents: CVA_SHIM,
        loader: "js",
      }));
      b.onLoad({ filter: /^next-link$/, namespace: "shim" }, () => ({
        contents: `import * as React from "react"; export default function Link({ href, children, ...rest }) { return React.createElement("a", { href, ...rest }, children); }`,
        loader: "js",
        resolveDir: ROOT,
      }));
      b.onLoad({ filter: /^cal-button$/, namespace: "shim" }, () => ({
        contents: `import * as React from "react"; export function Button({ children, ...rest }) { return React.createElement("button", rest, children); }`,
        loader: "js",
        resolveDir: ROOT,
      }));
      b.onLoad({ filter: /^cal-icon$/, namespace: "shim" }, () => ({
        contents: `import * as React from "react"; export function Icon({ name, className }) { return React.createElement("svg", { "data-icon": name, className }); }`,
        loader: "js",
        resolveDir: ROOT,
      }));
    },
  };
}

const ENTRY_CODE = `
import * as React from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { renderToString } from "react-dom/server";

// Excalidraw (unmodified source components)
import { Card as ExCard } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/Card.tsx"))};
import { Island as ExIsland } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/Island.tsx"))};
import { Ellipsify as ExEllipsify } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/Ellipsify.tsx"))};
import { ButtonSeparator as ExBtnSep } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/ButtonSeparator.tsx"))};

// Cal (unmodified source components)
import ErrorBoundary from ${JSON.stringify(join(CAL_DIR, "packages/ui/components/errorBoundary/ErrorBoundary.tsx"))};
import { Alert as CalAlert } from ${JSON.stringify(join(CAL_DIR, "packages/ui/components/alert/Alert.tsx"))};

// shadcn/ui v4 (unmodified source components)
import { Badge } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/badge.tsx"))};
import { Button } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/button.tsx"))};
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/card.tsx"))};
import { Tabs, TabsList, TabsTrigger, TabsContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/tabs.tsx"))};
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/accordion.tsx"))};
import { Switch } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/switch.tsx"))};
import { Checkbox } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/checkbox.tsx"))};
import { Separator } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/separator.tsx"))};
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/dialog.tsx"))};

const h = React.createElement;

export const CASES = [
  {
    name: "excalidraw/Card + Island + Ellipsify + ButtonSeparator",
    make: () =>
      h(ExIsland, { padding: 2, className: "toolbar" },
        h(ExCard, { color: "primary" },
          h(ExEllipsify, { title: "Long label" }, "Excalidraw Canvas"),
          h(ExBtnSep, null),
        ),
      ),
  },
  {
    name: "cal/ErrorBoundary (normal render)",
    make: () =>
      h(ErrorBoundary, { message: "Something went wrong" },
        h("div", { className: "booking-slot" }, "10:00 AM UTC"),
      ),
  },
  {
    name: "cal/Alert (cva variants + forwardRef)",
    make: () =>
      h("div", null,
        h(CalAlert, { severity: "info", title: "Heads up", message: "Timezone detected" }),
        h(CalAlert, { severity: "error", title: "Conflict", message: "Slot unavailable" }),
      ),
  },
  {
    name: "shadcn/Badge + Button + Card + Separator",
    make: () =>
      h(Card, null,
        h(CardHeader, null,
          h(CardTitle, null, "Workspace", h(Badge, { variant: "secondary" }, "Pro")),
          h(CardDescription, null, "Billing overview"),
        ),
        h(Separator, null),
        h(CardContent, null,
          h(Button, { variant: "outline", size: "sm" }, "Manage"),
        ),
      ),
  },
  {
    name: "shadcn/Tabs + Switch + Checkbox",
    make: () =>
      h("div", null,
        h(Tabs, { defaultValue: "overview" },
          h(TabsList, null,
            h(TabsTrigger, { value: "overview" }, "Overview"),
            h(TabsTrigger, { value: "settings" }, "Settings"),
          ),
          h(TabsContent, { value: "overview" }, "Active metrics"),
          h(TabsContent, { value: "settings" }, "Preferences"),
        ),
        h(Switch, { defaultChecked: true, "aria-label": "Notifications" }),
        h(Checkbox, { defaultChecked: true, "aria-label": "Accept terms" }),
      ),
  },
  {
    name: "shadcn/Accordion (collapsible)",
    make: () =>
      h(Accordion, { type: "single", collapsible: true, defaultValue: "item-1" },
        h(AccordionItem, { value: "item-1" },
          h(AccordionTrigger, null, "Is it drop-in?"),
          h(AccordionContent, null, "Yes, zero source edits."),
        ),
        h(AccordionItem, { value: "item-2" },
          h(AccordionTrigger, null, "Is it fast?"),
          h(AccordionContent, null, "Yes."),
        ),
      ),
  },
];

export function ssrAll() {
  return CASES.map((c) => ({ name: c.name, html: renderToString(c.make()) }));
}

export function runtimeAll(document) {
  const results = [];
  for (const c of CASES) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const el = c.make();
      const ssrHtml = renderToString(el);
      host.innerHTML = ssrHtml;
      const errs = [];
      const root = hydrateRoot(host, el, { onRecoverableError: (e) => errs.push(String(e)) });
      flushSync(() => {});
      const firstChild = host.firstElementChild;
      flushSync(() => root.unmount());
      const cleanUnmount = host.innerHTML === "";
      results.push({
        name: c.name,
        hydrated: Boolean(firstChild),
        recoverableErrors: errs.length,
        cleanUnmount,
        errors: errs,
      });
    } catch (err) {
      results.push({
        name: c.name,
        hydrated: false,
        recoverableErrors: 1,
        cleanUnmount: false,
        errors: [String(err?.message || err)],
      });
    } finally {
      host.remove();
    }
  }
  return results;
}

export async function interactiveAll(document) {
  const tick = () => new Promise((r) => setTimeout(r, 25));
  const out = [];
  async function run(name, fn) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const details = await fn(host);
      out.push({ Test: name, Status: "PASS", Details: details });
    } catch (err) {
      out.push({ Test: name, Status: "FAIL", Details: String(err?.message || err) });
    } finally {
      host.remove();
    }
  }

  await run("cal/ErrorBoundary catches thrown error", (host) => {
    const Boom = () => { throw new Error("render boom"); };
    const root = createRoot(host);
    const prevErr = console.error;
    console.error = () => {};
    try {
      flushSync(() => {
        root.render(h(ErrorBoundary, { message: "Fallback shown" }, h(Boom, null)));
      });
    } finally {
      console.error = prevErr;
    }
    const text = host.textContent || "";
    flushSync(() => root.unmount());
    if (!text.includes("Fallback shown") && !text.includes("render boom")) {
      throw new Error("Expected fallback, got: " + text.slice(0, 100));
    }
    return "fallback rendered & unmounted";
  });

  await run("shadcn/Tabs switch + Switch & Checkbox toggle", async (host) => {
    const el = CASES[4].make();
    host.innerHTML = renderToString(el);
    const errs = [];
    const root = hydrateRoot(host, el, { onRecoverableError: (e) => errs.push(String(e)) });
    flushSync(() => {});
    const tabs = Array.from(host.querySelectorAll('[role="tab"]'));
    if (tabs.length !== 2) throw new Error("Expected 2 tabs, got " + tabs.length);
    flushSync(() => {
      tabs[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
      tabs[1].click();
    });
    await tick();
    const tab2Active = tabs[1].getAttribute("aria-selected") === "true";
    const panelText = host.querySelector('[role="tabpanel"][data-state="active"]')?.textContent;
    const sw = host.querySelector('[role="switch"]');
    const cb = host.querySelector('[role="checkbox"]');
    const swBefore = sw?.getAttribute("aria-checked");
    const cbBefore = cb?.getAttribute("aria-checked");
    flushSync(() => { sw?.click(); cb?.click(); });
    const swAfter = sw?.getAttribute("aria-checked");
    const cbAfter = cb?.getAttribute("aria-checked");
    flushSync(() => root.unmount());
    if (errs.length > 0) throw new Error("hydrate errs: " + errs.join(", "));
    if (!tab2Active || panelText !== "Preferences") throw new Error("tab2Active=" + tab2Active + " panelText=" + JSON.stringify(panelText) + " panels=" + JSON.stringify(Array.from(host.querySelectorAll("[role=tabpanel]")).map(p => ({ st: p.getAttribute("data-state"), txt: p.textContent }))));
    if (swBefore !== "true" || swAfter !== "false") throw new Error("switch toggle failed: " + swBefore + "->" + swAfter);
    if (cbBefore !== "true" || cbAfter !== "false") throw new Error("checkbox toggle failed: " + cbBefore + "->" + cbAfter);
    return "tabs+switch+checkbox toggled cleanly";
  });

  await run("shadcn/Accordion expand, swap, collapse", (host) => {
    const el = CASES[5].make();
    host.innerHTML = renderToString(el);
    const errs = [];
    const root = hydrateRoot(host, el, { onRecoverableError: (e) => errs.push(String(e)) });
    flushSync(() => {});
    const triggers = Array.from(host.querySelectorAll('[data-slot="accordion-trigger"]'));
    if (triggers.length !== 2) throw new Error("Expected 2 triggers, got " + triggers.length);
    if (triggers[0].getAttribute("aria-expanded") !== "true") throw new Error("item 1 not open initially");
    flushSync(() => triggers[1].click());
    const s1 = triggers[0].getAttribute("aria-expanded");
    const s2 = triggers[1].getAttribute("aria-expanded");
    flushSync(() => triggers[1].click());
    const s2Closed = triggers[1].getAttribute("aria-expanded");
    flushSync(() => root.unmount());
    if (errs.length > 0) throw new Error("hydrate errs: " + errs.join(", "));
    if (s1 !== "false" || s2 !== "true" || s2Closed !== "false") {
      throw new Error("bad states: " + s1 + "," + s2 + "," + s2Closed);
    }
    return "expand/swap/collapse verified";
  });

  await run("shadcn/Dialog portal open + Escape close", async (host) => {
    const root = createRoot(host);
    flushSync(() => {
      root.render(
        h(Dialog, null,
          h(DialogTrigger, { id: "oss-dlg-open" }, "Open"),
          h(DialogContent, { id: "oss-dlg-body" },
            h(DialogTitle, null, "Confirm action"),
            h(DialogDescription, null, "Are you sure?"),
          ),
        ),
      );
    });
    const trig = host.querySelector("#oss-dlg-open");
    if (!trig) throw new Error("trigger missing");
    flushSync(() => trig.click());
    await tick();
    const dlg = document.querySelector("#oss-dlg-body");
    if (!dlg || dlg.getAttribute("role") !== "dialog" || host.contains(dlg)) {
      throw new Error("dlg=" + Boolean(dlg) + " role=" + dlg?.getAttribute("role") + " inHost=" + (dlg ? host.contains(dlg) : null) + " bodyHtml=" + document.body.innerHTML.slice(0, 300));
    }
    flushSync(() => {
      dlg.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    await tick();
    const closed = document.querySelector("#oss-dlg-body") === null;
    flushSync(() => root.unmount());
    if (!closed) throw new Error("dialog did not close on Escape");
    return "portal open & Escape close verified";
  });

  return out;
}
`;

let loads = 0;

async function bundleAndLoad(useEngine) {
  const res = await build({
    stdin: { contents: ENTRY_CODE, resolveDir: ROOT, loader: "tsx" },
    bundle: true,
    format: "esm",
    banner: {
      js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
    },
    platform: "node",
    target: "es2022",
    nodePaths: [join(ROOT, "node_modules"), join(ROOT, "../nifra/node_modules")],
    jsx: "automatic",
    jsxImportSource: "react",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
    plugins: [makePlugin(useEngine)],
  });
  loads += 1;
  const tmpFile = join(
    TEMP_DIR,
    `oss-shadow-${useEngine ? "engine" : "react"}-${process.pid}-${loads}.mjs`,
  );
  writeFileSync(tmpFile, res.outputFiles[0].text, "utf8");
  try {
    return await import(pathToFileURL(tmpFile).href);
  } finally {
    rmSync(tmpFile, { force: true });
  }
}

const reactMod = await bundleAndLoad(false);
const engineMod = await bundleAndLoad(true);

const reactSsr = reactMod.ssrAll();
const engineSsr = engineMod.ssrAll();

const win = new Window();
for (const key of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLFormElement",
  "HTMLInputElement",
  "HTMLButtonElement",
  "SVGElement",
  "Element",
  "Node",
  "Text",
  "Comment",
  "DocumentFragment",
  "Event",
  "CustomEvent",
  "MouseEvent",
  "KeyboardEvent",
  "PointerEvent",
  "MutationObserver",
  "ResizeObserver",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "getComputedStyle",
  "NodeFilter",
  "FocusEvent",
  "EventTarget",
]) {
  // Node has its own `Event` and friends, which happy-dom's `dispatchEvent` refuses.
  if (key in win && key !== "navigator") {
    const value = key === "getComputedStyle" ? win[key].bind(win) : win[key];
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
}

// Loaded again now the globals exist: Radix decides at import whether it has a DOM.
const reactDom = await bundleAndLoad(false);
const engineDom = await bundleAndLoad(true);

const runtimeResults = engineDom.runtimeAll(win.document);

const rows = [];
let failures = 0;
for (let i = 0; i < reactSsr.length; i += 1) {
  const r = reactSsr[i];
  const e = engineSsr[i];
  const rt = runtimeResults[i];
  const normId = (h) => h.replace(/radix-[_:][A-Za-z0-9._-]+[_:]/g, "radix-ID");
  const exactRaw = r.html === e.html;
  const exact = exactRaw || normId(r.html) === normId(e.html);
  const ok = exact && rt.hydrated && rt.recoverableErrors === 0 && rt.cleanUnmount;
  if (!ok) {
    failures += 1;
    if (!exact) {
      const nr = normId(r.html);
      const ne = normId(e.html);
      let diffAt = 0;
      while (diffAt < nr.length && diffAt < ne.length && nr[diffAt] === ne[diffAt]) {
        diffAt += 1;
      }
      console.error(`\n[SSR DIFF (id-norm)] ${r.name} at char ${diffAt}`);
      console.error(`  react (${nr.length}B):`, nr.slice(Math.max(0, diffAt - 60), diffAt + 200));
      console.error(`  engine(${ne.length}B):`, ne.slice(Math.max(0, diffAt - 60), diffAt + 200));
    }
    if (rt.errors.length > 0) {
      console.error(`[RUNTIME ERR] ${rt.name}:`, rt.errors);
    }
  }
  rows.push({
    Suite: r.name,
    SSR: exactRaw
      ? `EXACT (${e.html.length}B)`
      : exact
        ? "EXACT (id-norm)"
        : `DIFF (${e.html.length}/${r.html.length}B)`,
    Hydrate: rt.hydrated ? "OK" : "FAIL",
    RecovErrs: rt.recoverableErrors,
    Unmount: rt.cleanUnmount ? "CLEAN" : "DIRTY",
    Status: ok ? "PASS" : "FAIL",
  });
}

console.log("\n=== Public OSS Shadow Test (Excalidraw + Cal + shadcn/ui v4) on @briskjs ===");
console.table(rows);
console.log(`${rows.length - failures}/${rows.length} SSR/hydration suites passed.`);

const interactive = await engineDom.interactiveAll(win.document);
const iFail = interactive.filter((r) => r.Status !== "PASS").length;
console.log("\n=== Interactive OSS Flows (Cal + shadcn/ui v4) on React 19.3.1 ===");
console.table(await reactDom.interactiveAll(win.document));
console.log("\n=== Interactive OSS Flows (Cal + shadcn/ui v4) on @briskjs ===");
console.table(interactive);
console.log(`${interactive.length - iFail}/${interactive.length} interactive flows passed.`);
process.exit(failures > 0 || iFail > 0 ? 1 : 0);
