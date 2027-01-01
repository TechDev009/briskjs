import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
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
    console.error(`Missing ${name} at ${dir}. Clone the public OSS targets into ${OSS_DIR}.`);
    process.exit(1);
  }
}

function findChromiumBinary() {
  const envPath = process.env["CHROME_PATH"];
  if (envPath && existsSync(envPath)) return envPath;

  const cacheDir = join(homedir(), "Library/Caches/ms-playwright");
  if (existsSync(cacheDir)) {
    const dirs = readdirSync(cacheDir)
      .filter((name) => name.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();
    for (const entry of dirs) {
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
export * as Toggle from "@radix-ui/react-toggle";
export * as ToggleGroup from "@radix-ui/react-toggle-group";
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

const plugin = {
  name: "oss-browser-e2e-engine",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      if (ENGINE_ALIAS.has(args.path)) return { path: ENGINE_ALIAS.get(args.path) };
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
      return null;
    });
    b.onLoad({ filter: /.*/, namespace: "css-stub" }, () => ({ contents: "", loader: "js" }));
    b.onLoad({ filter: /^radix-ui$/, namespace: "shim" }, () => ({
      contents: RADIX_UMBRELLA,
      loader: "js",
      resolveDir: ROOT,
    }));
    b.onLoad({ filter: /^cn$/, namespace: "shim" }, () => ({ contents: CN_SHIM, loader: "js" }));
    b.onLoad({ filter: /^cva$/, namespace: "shim" }, () => ({ contents: CVA_SHIM, loader: "js" }));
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

const ENTRY_CODE = `
import * as React from "react";
import { createRoot, hydrateRoot, flushSync } from "react-dom/client";
import { renderToString } from "react-dom/server";

import { Card as ExCard } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/Card.tsx"))};
import { Island as ExIsland } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/Island.tsx"))};
import { Ellipsify as ExEllipsify } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/Ellipsify.tsx"))};
import { ButtonSeparator as ExBtnSep } from ${JSON.stringify(join(EXCALIDRAW_DIR, "packages/excalidraw/components/ButtonSeparator.tsx"))};

import ErrorBoundary from ${JSON.stringify(join(CAL_DIR, "packages/ui/components/errorBoundary/ErrorBoundary.tsx"))};
import { Alert as CalAlert } from ${JSON.stringify(join(CAL_DIR, "packages/ui/components/alert/Alert.tsx"))};

import { Badge } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/badge.tsx"))};
import { Button } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/button.tsx"))};
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/card.tsx"))};
import { Tabs, TabsList, TabsTrigger, TabsContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/tabs.tsx"))};
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/accordion.tsx"))};
import { Switch } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/switch.tsx"))};
import { Checkbox } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/checkbox.tsx"))};
import { Separator } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/separator.tsx"))};
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/dialog.tsx"))};
import { Popover, PopoverTrigger, PopoverContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/popover.tsx"))};
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/dropdown-menu.tsx"))};
import { RadioGroup, RadioGroupItem } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/radio-group.tsx"))};
import { Command, CommandInput, CommandList, CommandItem } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/command.tsx"))};
import { Sheet, SheetTrigger, SheetContent, SheetTitle, SheetDescription } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/sheet.tsx"))};
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/collapsible.tsx"))};
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/alert-dialog.tsx"))};
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/tooltip.tsx"))};
import { HoverCard, HoverCardTrigger, HoverCardContent } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/hover-card.tsx"))};
import { Slider } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/slider.tsx"))};
import { ToggleGroup, ToggleGroupItem } from ${JSON.stringify(join(SHADCN_DIR, "apps/v4/registry/new-york-v4/ui/toggle-group.tsx"))};

const h = React.createElement;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function setInputVal(el, val) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (proto && proto.set) proto.set.call(el, val);
  else el.value = val;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const pageErrors = [];
window.addEventListener("error", (ev) => pageErrors.push(ev.message || "error"));
window.addEventListener("unhandledrejection", (ev) => pageErrors.push(String(ev.reason)));

async function runCase(name, fn) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  try {
    const details = await fn(host);
    return { Case: name, Status: "PASS", Details: details };
  } catch (err) {
    return { Case: name, Status: "FAIL", Details: String(err?.message || err) };
  } finally {
    host.remove();
  }
}

function hydrateStrict(host, el) {
  host.innerHTML = renderToString(el);
  const errs = [];
  const root = hydrateRoot(host, el, { onRecoverableError: (e) => errs.push(String(e)) });
  flushSync(() => {});
  return { root, errs };
}

(async () => {
  const results = [];
  try {
    results.push(await runCase("excalidraw/Card + Island + Ellipsify + ButtonSeparator", async (host) => {
      const el = h(ExIsland, { padding: 2, className: "toolbar" },
        h(ExCard, { color: "primary" },
          h(ExEllipsify, { title: "Long label" }, "Excalidraw Canvas"),
          h(ExBtnSep, null),
        ),
      );
      const { root, errs } = hydrateStrict(host, el);
      const ok = Boolean(host.querySelector(".Island")) && host.textContent?.includes("Excalidraw Canvas");
      flushSync(() => root.unmount());
      if (errs.length > 0 || !ok || host.innerHTML !== "") {
        throw new Error(\`errs=\${errs.length} ok=\${ok} empty=\${host.innerHTML === ""}\`);
      }
      return "hydrated (0 errs), clean unmount";
    }));

    results.push(await runCase("cal/ErrorBoundary (normal + caught throw)", async (host) => {
      const el = h(ErrorBoundary, { message: "Fallback shown" },
        h("div", { className: "slot" }, "10:00 AM UTC"),
      );
      const { root, errs } = hydrateStrict(host, el);
      flushSync(() => root.unmount());
      if (errs.length > 0) throw new Error("hydrate errs: " + errs.join(", "));

      const Boom = () => { throw new Error("render boom"); };
      const r2 = createRoot(host);
      const prevErr = console.error;
      console.error = () => {};
      try {
        flushSync(() => r2.render(h(ErrorBoundary, { message: "Fallback shown" }, h(Boom, null))));
      } finally {
        console.error = prevErr;
      }
      const txt = host.textContent || "";
      flushSync(() => r2.unmount());
      if (!txt.includes("Fallback shown") && !txt.includes("render boom")) {
        throw new Error("fallback missing: " + txt.slice(0, 80));
      }
      return "hydrated + caught error cleanly";
    }));

    results.push(await runCase("cal/Alert (cva variants + forwardRef)", async (host) => {
      const el = h("div", null,
        h(CalAlert, { severity: "info", title: "Heads up", message: "Timezone detected" }),
        h(CalAlert, { severity: "error", title: "Conflict", message: "Slot unavailable" }),
      );
      const { root, errs } = hydrateStrict(host, el);
      const ok = host.textContent?.includes("Heads up") && host.textContent?.includes("Conflict");
      flushSync(() => root.unmount());
      if (errs.length > 0 || !ok || host.innerHTML !== "") {
        throw new Error(\`errs=\${errs.length} ok=\${ok}\`);
      }
      return "hydrated (0 errs), clean unmount";
    }));

    results.push(await runCase("shadcn/Badge + Button + Card + Separator", async (host) => {
      const el = h(Card, null,
        h(CardHeader, null,
          h(CardTitle, null, "Workspace", h(Badge, { variant: "secondary" }, "Pro")),
          h(CardDescription, null, "Billing overview"),
        ),
        h(Separator, null),
        h(CardContent, null, h(Button, { variant: "outline", size: "sm" }, "Manage")),
      );
      const { root, errs } = hydrateStrict(host, el);
      const ok = host.textContent?.includes("Workspace") && host.textContent?.includes("Manage");
      flushSync(() => root.unmount());
      if (errs.length > 0 || !ok || host.innerHTML !== "") {
        throw new Error(\`errs=\${errs.length} ok=\${ok}\`);
      }
      return "hydrated (0 errs), clean unmount";
    }));

    results.push(await runCase("shadcn/Tabs + Switch + Checkbox (interactive)", async (host) => {
      const el = h("div", null,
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
      );
      const { root, errs } = hydrateStrict(host, el);
      await wait(20);
      const tabs = Array.from(host.querySelectorAll('[role="tab"]'));
      flushSync(() => {
        tabs[1].dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
        tabs[1].click();
      });
      await wait(20);
      const tab2Active = tabs[1]?.getAttribute("aria-selected") === "true";
      const panelText = host.querySelector('[role="tabpanel"][data-state="active"]')?.textContent;
      const sw = host.querySelector('[role="switch"]');
      const cb = host.querySelector('[role="checkbox"]');
      const swBefore = sw?.getAttribute("aria-checked");
      const cbBefore = cb?.getAttribute("aria-checked");
      flushSync(() => { sw?.click(); cb?.click(); });
      await wait(20);
      const swAfter = sw?.getAttribute("aria-checked");
      const cbAfter = cb?.getAttribute("aria-checked");
      flushSync(() => root.unmount());
      if (errs.length > 0) throw new Error("hydrate errs: " + errs.join(", "));
      if (!tab2Active || panelText !== "Preferences") throw new Error("tab switch failed: " + panelText);
      if (swBefore !== "true" || swAfter !== "false") throw new Error(\`switch \${swBefore}->\${swAfter}\`);
      if (cbBefore !== "true" || cbAfter !== "false") throw new Error(\`checkbox \${cbBefore}->\${cbAfter}\`);
      return "0 errs, tabs+switch+checkbox toggled";
    }));

    results.push(await runCase("shadcn/Accordion (hydrate + swap + collapse)", async (host) => {
      const el = h(Accordion, { type: "single", collapsible: true, defaultValue: "item-1" },
        h(AccordionItem, { value: "item-1" },
          h(AccordionTrigger, null, "Is it drop-in?"),
          h(AccordionContent, null, "Yes, zero source edits."),
        ),
        h(AccordionItem, { value: "item-2" },
          h(AccordionTrigger, null, "Is it fast?"),
          h(AccordionContent, null, "Yes."),
        ),
      );
      const { root, errs } = hydrateStrict(host, el);
      await wait(20);
      const triggers = Array.from(host.querySelectorAll('[data-slot="accordion-trigger"]'));
      flushSync(() => triggers[1].click());
      await wait(20);
      const s1 = triggers[0]?.getAttribute("aria-expanded");
      const s2 = triggers[1]?.getAttribute("aria-expanded");
      flushSync(() => triggers[1].click());
      await wait(20);
      const s2Closed = triggers[1]?.getAttribute("aria-expanded");
      flushSync(() => root.unmount());
      if (errs.length > 0) throw new Error("hydrate errs: " + errs.join(", "));
      if (s1 !== "false" || s2 !== "true" || s2Closed !== "false") {
        throw new Error(\`states=\${s1},\${s2},\${s2Closed}\`);
      }
      return "0 errs, expand/swap/collapse ok";
    }));

    results.push(await runCase("shadcn/Dialog (portal open + Escape close)", async (host) => {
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
      flushSync(() => host.querySelector("#oss-dlg-open")?.click());
      await wait(25);
      const dlg = document.querySelector("#oss-dlg-body");
      const openOk = dlg !== null && dlg.getAttribute("role") === "dialog" && !host.contains(dlg);
      dlg?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      flushSync(() => {});
      await wait(25);
      const closedOk = document.querySelector("#oss-dlg-body") === null;
      flushSync(() => root.unmount());
      if (!openOk || !closedOk) throw new Error(\`openOk=\${openOk} closedOk=\${closedOk}\`);
      return "portal opened & closed on Escape";
    }));

    results.push(await runCase("shadcn/Popover (portal open + Escape close)", async (host) => {
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          h(Popover, null,
            h(PopoverTrigger, { id: "pop-trig" }, "Info"),
            h(PopoverContent, { id: "pop-body" }, "Popover details"),
          ),
        );
      });
      flushSync(() => host.querySelector("#pop-trig")?.click());
      await wait(25);
      const pop = document.querySelector("#pop-body");
      const openOk = pop !== null && !host.contains(pop) && pop.textContent?.includes("Popover details");
      const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      pop?.dispatchEvent(ev);
      flushSync(() => {});
      await wait(60);
      const popAfter = document.querySelector("#pop-body");
      const stateAfter = popAfter?.getAttribute("data-state") ?? "gone";
      const closedOk = popAfter === null;
      flushSync(() => root.unmount());
      if (!openOk || !closedOk) throw new Error(\`openOk=\${openOk} closedOk=\${closedOk} stateAfter=\${stateAfter} prevented=\${ev.defaultPrevented}\`);
      return "portal opened & closed on Escape";
    }));

    results.push(await runCase("shadcn/DropdownMenu (open + select item + close)", async (host) => {
      let picked = null;
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          h(DropdownMenu, null,
            h(DropdownMenuTrigger, { id: "dd-trig" }, "Menu"),
            h(DropdownMenuContent, { id: "dd-menu" },
              h(DropdownMenuItem, { id: "dd-a", onSelect: () => { picked = "A"; } }, "Alpha"),
              h(DropdownMenuItem, { id: "dd-b", onSelect: () => { picked = "B"; } }, "Beta"),
            ),
          ),
        );
      });
      const trig = host.querySelector("#dd-trig");
      flushSync(() => {
        trig?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1 }));
        trig?.click();
      });
      await wait(25);
      const menu = document.querySelector("#dd-menu");
      const itemB = document.querySelector("#dd-b");
      if (!menu || !itemB) throw new Error(\`menu=\${Boolean(menu)} itemB=\${Boolean(itemB)}\`);
      flushSync(() => {
        itemB.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerId: 1 }));
        itemB.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerId: 1 }));
        itemB.click();
      });
      await wait(25);
      const closedOk = document.querySelector("#dd-menu") === null;
      flushSync(() => root.unmount());
      if (picked !== "B" || !closedOk) throw new Error(\`picked=\${picked} closedOk=\${closedOk}\`);
      return "menu opened, selected Beta, closed";
    }));

    results.push(await runCase("shadcn/RadioGroup (hydrate + selection switch)", async (host) => {
      const el = h(RadioGroup, { defaultValue: "daily" },
        h(RadioGroupItem, { value: "daily", id: "rg-daily", "aria-label": "Daily" }),
        h(RadioGroupItem, { value: "weekly", id: "rg-weekly", "aria-label": "Weekly" }),
      );
      const { root, errs } = hydrateStrict(host, el);
      await wait(20);
      const daily = host.querySelector("#rg-daily");
      const weekly = host.querySelector("#rg-weekly");
      const initOk = daily?.getAttribute("aria-checked") === "true" && weekly?.getAttribute("aria-checked") === "false";
      flushSync(() => weekly?.click());
      await wait(20);
      const afterOk = daily?.getAttribute("aria-checked") === "false" && weekly?.getAttribute("aria-checked") === "true";
      flushSync(() => root.unmount());
      if (errs.length > 0 || !initOk || !afterOk) {
        throw new Error(\`errs=\${errs.length} initOk=\${initOk} afterOk=\${afterOk}\`);
      }
      return "0 errs, daily->weekly switched";
    }));

    results.push(await runCase("shadcn/Command (cmdk filter + select)", async (host) => {
      let picked = null;
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          h(Command, null,
            h(CommandInput, { placeholder: "Search..." }),
            h(CommandList, null,
              h(CommandItem, { value: "billing", onSelect: (v) => { picked = v; } }, "Billing"),
              h(CommandItem, { value: "profile", onSelect: (v) => { picked = v; } }, "Profile"),
              h(CommandItem, { value: "security", onSelect: (v) => { picked = v; } }, "Security"),
            ),
          ),
        );
      });
      await wait(20);
      const inp = host.querySelector("input[cmdk-input]");
      flushSync(() => setInputVal(inp, "sec"));
      await wait(20);
      const items = Array.from(host.querySelectorAll("[cmdk-item]"));
      const filteredOk = items.length === 1 && items[0]?.textContent?.includes("Security");
      flushSync(() => items[0]?.click());
      await wait(20);
      flushSync(() => root.unmount());
      if (!filteredOk || picked !== "security") {
        throw new Error(\`count=\${items.length} picked=\${picked}\`);
      }
      return "filtered to 1 & selected security";
    }));

    results.push(await runCase("shadcn/Sheet (slide-over portal open + Escape)", async (host) => {
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          h(Sheet, null,
            h(SheetTrigger, { id: "sheet-trig" }, "Open Sheet"),
            h(SheetContent, { id: "sheet-body" },
              h(SheetTitle, null, "Filters"),
              h(SheetDescription, null, "Adjust results"),
            ),
          ),
        );
      });
      flushSync(() => host.querySelector("#sheet-trig")?.click());
      await wait(25);
      const sheet = document.querySelector("#sheet-body");
      const openOk = sheet !== null && sheet.getAttribute("role") === "dialog" && !host.contains(sheet);
      const ev = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
      sheet?.dispatchEvent(ev);
      flushSync(() => {});
      await wait(60);
      const sheetAfter = document.querySelector("#sheet-body");
      const stateAfter = sheetAfter?.getAttribute("data-state") ?? "gone";
      const closedOk = sheetAfter === null;
      flushSync(() => root.unmount());
      if (!openOk || !closedOk) throw new Error(\`openOk=\${openOk} closedOk=\${closedOk} stateAfter=\${stateAfter} prevented=\${ev.defaultPrevented}\`);
      return "sheet portal opened & closed";
    }));

    results.push(await runCase("shadcn/Collapsible (hydrate + expand + collapse)", async (host) => {
      const el = h(Collapsible, { defaultOpen: false },
        h(CollapsibleTrigger, { id: "col-trig" }, "Toggle"),
        h(CollapsibleContent, { id: "col-body" }, "Hidden details"),
      );
      const { root, errs } = hydrateStrict(host, el);
      await wait(20);
      const trig = host.querySelector("#col-trig");
      const initClosed = trig?.getAttribute("aria-expanded") === "false";
      flushSync(() => trig?.click());
      await wait(20);
      const openOk = trig?.getAttribute("aria-expanded") === "true" && host.textContent?.includes("Hidden details");
      flushSync(() => trig?.click());
      await wait(20);
      const reclosed = trig?.getAttribute("aria-expanded") === "false";
      flushSync(() => root.unmount());
      if (errs.length > 0 || !initClosed || !openOk || !reclosed) {
        throw new Error(\`errs=\${errs.length} init=\${initClosed} open=\${openOk} reclosed=\${reclosed}\`);
      }
      return "0 errs, expand & collapse ok";
    }));

    results.push(await runCase("shadcn/AlertDialog (focus-trap portal + Cancel)", async (host) => {
      let confirmed = false;
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          h(AlertDialog, null,
            h(AlertDialogTrigger, { id: "ad-trig" }, "Delete"),
            h(AlertDialogContent, { id: "ad-body" },
              h(AlertDialogTitle, null, "Confirm delete"),
              h(AlertDialogDescription, null, "This action cannot be undone."),
              h(AlertDialogCancel, { id: "ad-cancel" }, "Cancel"),
              h(AlertDialogAction, { id: "ad-ok", onClick: () => { confirmed = true; } }, "Continue"),
            ),
          ),
        );
      });
      flushSync(() => host.querySelector("#ad-trig")?.click());
      await wait(25);
      const dlg = document.querySelector("#ad-body");
      const openOk = dlg !== null && dlg.getAttribute("role") === "alertdialog" && !host.contains(dlg);
      flushSync(() => document.querySelector("#ad-cancel")?.click());
      await wait(25);
      const closedOk = document.querySelector("#ad-body") === null;
      flushSync(() => root.unmount());
      if (!openOk || !closedOk || confirmed) {
        throw new Error(\`openOk=\${openOk} closedOk=\${closedOk} confirmed=\${confirmed}\`);
      }
      return "alertdialog opened & cancelled cleanly";
    }));

    results.push(await runCase("shadcn/Tooltip (hover portal open + leave close)", async (host) => {
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          h(TooltipProvider, { delayDuration: 0 },
            h(Tooltip, null,
              h(TooltipTrigger, { id: "tt-trig" }, "Hover me"),
              h(TooltipContent, { id: "tt-body" }, "Helpful hint"),
            ),
          ),
        );
      });
      const trig = host.querySelector("#tt-trig");
      // As a browser would: React hears over and out, never a lone native enter or leave.
      const mouse = { bubbles: true, pointerType: "mouse" };
      flushSync(() => {
        trig?.dispatchEvent(new PointerEvent("pointerover", mouse));
        trig?.dispatchEvent(new PointerEvent("pointermove", mouse));
        trig?.dispatchEvent(new FocusEvent("focus", { bubbles: true }));
      });
      await wait(30);
      const tip = document.querySelector("#tt-body");
      const openOk = tip !== null && !host.contains(tip) && tip.textContent?.includes("Helpful hint");
      flushSync(() => {
        trig?.dispatchEvent(new PointerEvent("pointerout", { ...mouse, relatedTarget: document.body }));
        // Radix listens for this one natively, to start its grace area.
        trig?.dispatchEvent(new PointerEvent("pointerleave", { ...mouse, bubbles: false }));
        trig?.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
      });
      // The hoverable content keeps it open until the pointer moves away from the grace area.
      await wait(30);
      document.body.dispatchEvent(new PointerEvent("pointermove", { ...mouse, clientX: 900, clientY: 700 }));
      await wait(30);
      const closedOk = document.querySelector("#tt-body") === null;
      flushSync(() => root.unmount());
      if (!openOk || !closedOk) throw new Error(\`openOk=\${openOk} closedOk=\${closedOk}\`);
      return "tooltip portal opened & closed";
    }));

    results.push(await runCase("shadcn/HoverCard (portal open + leave close)", async (host) => {
      const root = createRoot(host);
      flushSync(() => {
        root.render(
          h(HoverCard, { openDelay: 0, closeDelay: 0 },
            h(HoverCardTrigger, { id: "hc-trig", href: "#profile" }, "@briskjs"),
            h(HoverCardContent, { id: "hc-body" }, "Drop-in React runtime"),
          ),
        );
      });
      const trig = host.querySelector("#hc-trig");
      flushSync(() => {
        trig?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
      });
      await wait(30);
      const card = document.querySelector("#hc-body");
      const openOk = card !== null && !host.contains(card) && card.textContent?.includes("Drop-in React runtime");
      flushSync(() => {
        trig?.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: document.body }));
      });
      await wait(30);
      const closedOk = document.querySelector("#hc-body") === null;
      flushSync(() => root.unmount());
      if (!openOk || !closedOk) throw new Error(\`openOk=\${openOk} closedOk=\${closedOk}\`);
      return "hovercard portal opened & closed";
    }));

    results.push(await runCase("shadcn/Slider (hydrate + ArrowRight step)", async (host) => {
      const el = h(Slider, { defaultValue: [25], min: 0, max: 100, step: 5 });
      const { root, errs } = hydrateStrict(host, el);
      await wait(20);
      const thumb = host.querySelector('[role="slider"]');
      const before = thumb?.getAttribute("aria-valuenow");
      flushSync(() => {
        thumb?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
      });
      await wait(20);
      const after = thumb?.getAttribute("aria-valuenow");
      flushSync(() => root.unmount());
      if (errs.length > 0 || before !== "25" || after !== "30") {
        throw new Error(\`errs=\${errs.length} \${before}->\${after}\`);
      }
      return "0 errs, 25->30 on ArrowRight";
    }));

    results.push(await runCase("shadcn/ToggleGroup (hydrate + single select)", async (host) => {
      const el = h(ToggleGroup, { type: "single", defaultValue: "left" },
        h(ToggleGroupItem, { value: "left", id: "tg-left" }, "L"),
        h(ToggleGroupItem, { value: "center", id: "tg-center" }, "C"),
        h(ToggleGroupItem, { value: "right", id: "tg-right" }, "R"),
      );
      const { root, errs } = hydrateStrict(host, el);
      await wait(20);
      const left = host.querySelector("#tg-left");
      const right = host.querySelector("#tg-right");
      const initOk = left?.getAttribute("aria-checked") === "true" && right?.getAttribute("aria-checked") === "false";
      flushSync(() => right?.click());
      await wait(20);
      const afterOk = left?.getAttribute("aria-checked") === "false" && right?.getAttribute("aria-checked") === "true";
      flushSync(() => root.unmount());
      if (errs.length > 0 || !initOk || !afterOk) {
        throw new Error(\`errs=\${errs.length} initOk=\${initOk} afterOk=\${afterOk}\`);
      }
      return "0 errs, left->right toggled";
    }));
  } catch (err) {
    pageErrors.push("TOP_LEVEL: " + String(err?.stack || err?.message || err));
  } finally {
    const pre = document.createElement("pre");
    pre.id = "__OSS_E2E_RESULT__";
    pre.textContent = JSON.stringify({ results, pageErrors });
    document.body.appendChild(pre);
  }
})();
`;

const bundle = await build({
  stdin: { contents: ENTRY_CODE, resolveDir: ROOT, loader: "tsx" },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  nodePaths: [join(ROOT, "node_modules")],
  jsx: "automatic",
  jsxImportSource: "react",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  plugins: [plugin],
});

const js = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const htmlFile = join(TEMP_DIR, `oss-e2e-${process.pid}.html`);
writeFileSync(
  htmlFile,
  `<!doctype html><html><head><meta charset="utf-8"><title>OSS @briskjs Chromium E2E</title></head><body><script>${js}</script></body></html>`,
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
    child.stdout.on("data", (c) => {
      stdout += c.toString();
    });
    child.stderr.on("data", (c) => {
      stderr += c.toString();
    });
    child.once("error", rej);
    child.once("close", res);
  });
  if (exit !== 0 && !stdout.includes("__OSS_E2E_RESULT__")) {
    throw new Error(`Chromium exited with code ${exit}: ${stderr}`);
  }
} finally {
  rmSync(htmlFile, { force: true });
}

const match = stdout.match(/<pre id="__OSS_E2E_RESULT__">([\s\S]*?)<\/pre>/);
if (!match) {
  console.error("Failed to extract __OSS_E2E_RESULT__ from Chromium DOM output.");
  if (stderr) console.error(stderr.slice(-1500));
  process.exit(1);
}

const decoded = match[1]
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&amp;/g, "&");

const { results, pageErrors } = JSON.parse(decoded);
console.log("\n=== Real-Chromium E2E: Excalidraw + Cal + shadcn/ui v4 on @briskjs ===");
console.table(results);
const pass = results.filter((r) => r.Status === "PASS").length;
console.log(`${pass}/${results.length} flows passed (${pageErrors.length} page errors).`);
if (pageErrors.length > 0) console.error("[PAGE ERRORS]", pageErrors);
process.exit(pass === results.length && pageErrors.length === 0 ? 0 : 1);
