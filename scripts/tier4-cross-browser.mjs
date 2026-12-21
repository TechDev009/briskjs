import { existsSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PW_DIR = process.env["REACTANT_PW_DIR"] ?? "/tmp/reactant-playwright";
const STRICT = process.argv.includes("--strict");
const browsersArg = process.argv.find((a) => a.startsWith("--browsers="));
const REQUESTED_BROWSERS = browsersArg
  ? browsersArg
      .slice("--browsers=".length)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : ["chromium", "firefox", "webkit"];

function loadPlaywright() {
  const pkgPath = join(PW_DIR, "package.json");
  if (!existsSync(pkgPath) || !existsSync(join(PW_DIR, "node_modules/playwright"))) {
    console.error(
      `Playwright not found at ${PW_DIR}. Install it in isolation first:\n` +
        `  mkdir -p ${PW_DIR} && cd ${PW_DIR} && npm init -y && npm install playwright && npx playwright install chromium firefox webkit`,
    );
    process.exit(1);
  }
  const req = createRequire(pkgPath);
  return req("playwright");
}

const ALIAS_MAP = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["scheduler", join(ROOT, "harness/dual-run/src/shims/scheduler.ts")],
  [
    "use-sync-external-store/shim",
    join(ROOT, "harness/dual-run/src/shims/use-sync-external-store-shim.ts"),
  ],
  [
    "use-sync-external-store/shim/with-selector",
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
import { renderToString } from "react-dom/server";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tabs from "@radix-ui/react-tabs";
import { create } from "zustand";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";

const h = React.createElement;

function wait(ms) {
  return new Promise((res) => setTimeout(res, ms));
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

function setInputValue(el, value) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (proto && proto.set) proto.set.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

const SUITES = [
  {
    name: "keyed-list-reorder",
    async run() {
      function List() {
        const [items, setItems] = React.useState(["a", "b", "c", "d"]);
        return h("div", null,
          h("button", { id: "rev", onClick: () => setItems((xs) => [...xs].reverse()) }, "Rev"),
          h("ul", null, items.map((k) => h("li", { key: k, "data-k": k }, k))),
        );
      }
      const m = mount(h(List, null));
      const firstBefore = m.host.querySelector('[data-k="a"]');
      flushSync(() => m.host.querySelector("#rev").click());
      const firstAfter = m.host.querySelector('[data-k="a"]');
      const order = Array.from(m.host.querySelectorAll("li")).map((n) => n.textContent).join(",");
      m.cleanup();
      return { passed: firstBefore === firstAfter && order === "d,c,b,a", order, reusedNode: firstBefore === firstAfter };
    },
  },
  {
    name: "events-capture-bubble-controlled-input",
    async run() {
      const log = [];
      function Form() {
        const [val, setVal] = React.useState("");
        return h("div", { onClickCapture: () => log.push("cap"), onClick: () => log.push("bub") },
          h("button", { id: "ev-btn", onClick: () => log.push("tgt") }, "Go"),
          h("input", { id: "ev-inp", value: val, onChange: (e) => setVal(e.target.value.toUpperCase()) }),
          h("span", { id: "ev-out" }, val),
        );
      }
      const m = mount(h(Form, null));
      flushSync(() => m.host.querySelector("#ev-btn").click());
      flushSync(() => setInputValue(m.host.querySelector("#ev-inp"), "hello"));
      const out = m.host.querySelector("#ev-out")?.textContent;
      m.cleanup();
      return { passed: log.join(">") === "cap>tgt>bub" && out === "HELLO", log: log.join(">"), out };
    },
  },
  {
    name: "hooks-optimistic-action-activity-viewtransition",
    async run() {
      let effectActive = 0;
      function Child() {
        React.useEffect(() => {
          effectActive += 1;
          return () => { effectActive -= 1; };
        }, []);
        return h("span", { id: "act-child" }, "alive");
      }
      function Demo() {
        const id = React.useId();
        const [show, setShow] = React.useState(true);
        const [base, setBase] = React.useState(0);
        const [opt, addOpt] = React.useOptimistic(base);
        const [act, dispatch] = React.useActionState(async (p) => p + 10, 5);
        return h("div", { id },
          h("span", { id: "h-out" }, base + ":" + opt + ":" + act),
          h("button", { id: "h-opt", onClick: () => React.startTransition(() => { React.addTransitionType("demo"); addOpt(99); setBase(1); }) }, "Opt"),
          h("button", { id: "h-act", onClick: () => dispatch() }, "Act"),
          h("button", { id: "h-tog", onClick: () => setShow((s) => !s) }, "Tog"),
          h(React.ViewTransition, { name: "x-box" },
            h(React.Activity, { mode: show ? "visible" : "hidden" }, h(Child, null)),
          ),
        );
      }
      const m = mount(h(Demo, null));
      await wait(15);
      const activeInitially = effectActive;
      flushSync(() => m.host.querySelector("#h-tog").click());
      await wait(15);
      const activeHidden = effectActive;
      flushSync(() => m.host.querySelector("#h-opt").click());
      flushSync(() => m.host.querySelector("#h-act").click());
      await wait(40);
      const out = m.host.querySelector("#h-out")?.textContent;
      const hasVt = m.host.querySelector('[style*="view-transition-name"]') !== null;
      m.cleanup();
      return {
        passed: activeInitially === 1 && activeHidden === 0 && out === "1:1:15" && hasVt,
        activeInitially, activeHidden, out, hasVt,
      };
    },
  },
  {
    name: "svg-namespace-canvas-and-ssr",
    async run() {
      const m = mount(
        h("div", null,
          h("svg", { id: "t-svg", width: 40, height: 40 }, h("circle", { cx: 20, cy: 20, r: 10 })),
          h("canvas", { id: "t-cv", width: 80, height: 40 }),
        ),
      );
      const svg = m.host.querySelector("#t-svg");
      const cv = m.host.querySelector("#t-cv");
      const nsOk = svg?.namespaceURI === "http://www.w3.org/2000/svg";
      const bbox = svg?.getBBox();
      const ctxOk = cv?.getContext("2d") !== null;
      const ssr = renderToString(h("div", { className: "ssr" }, h("span", null, "ok")));
      m.cleanup();
      return {
        passed: nsOk && bbox && bbox.width > 0 && ctxOk && ssr === '<div class="ssr"><span>ok</span></div>',
        nsOk, bboxW: bbox?.width, ctxOk, ssr,
      };
    },
  },
  {
    name: "radix-dialog-tabs-zustand-react-query-framer",
    async run() {
      const useStore = create((set) => ({ n: 1, inc: () => set((s) => ({ n: s.n + 1 })) }));
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      function App() {
        const n = useStore((s) => s.n);
        const { data } = useQuery({ queryKey: ["x"], queryFn: async () => "ready" });
        return h("div", null,
          h("span", { id: "x-z" }, String(n)),
          h("span", { id: "x-q" }, data ?? "loading"),
          h(motion.div, { id: "x-fm", initial: { opacity: 0.5 }, animate: { opacity: 1 }, transition: { duration: 0 } }, "fm"),
          h(Dialog.Root, null,
            h(Dialog.Trigger, { id: "x-dt" }, "Open"),
            h(Dialog.Portal, null, h(Dialog.Content, { id: "x-dc" }, h(Dialog.Title, null, "T"))),
          ),
          h(Tabs.Root, { defaultValue: "a" },
            h(Tabs.List, null, h(Tabs.Trigger, { id: "x-tb", value: "b" }, "B")),
            h(Tabs.Content, { id: "x-pb", value: "b" }, "Beta"),
          ),
        );
      }
      const m = mount(h(QueryClientProvider, { client: qc }, h(App, null)));
      flushSync(() => useStore.getState().inc());
      flushSync(() => m.host.querySelector("#x-dt").click());
      flushSync(() => {
        const tb = m.host.querySelector("#x-tb");
        tb.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
        tb.click();
      });
      await wait(120);
      const z = m.host.querySelector("#x-z")?.textContent;
      const q = m.host.querySelector("#x-q")?.textContent;
      const dc = document.querySelector("#x-dc") !== null;
      const pb = m.host.querySelector("#x-pb")?.textContent;
      const fmOp = Number(getComputedStyle(m.host.querySelector("#x-fm")).opacity);
      m.cleanup();
      return { passed: z === "2" && q === "ready" && dc && pb === "Beta" && fmOp >= 0.99, z, q, dc, pb, fmOp };
    },
  },
];

(async () => {
  const pageErrors = [];
  window.addEventListener("error", (ev) => pageErrors.push(ev.message || "error"));
  window.addEventListener("unhandledrejection", (ev) => pageErrors.push(String(ev.reason)));

  const results = [];
  for (const s of SUITES) {
    try {
      results.push({ name: s.name, ...(await s.run()) });
    } catch (err) {
      results.push({ name: s.name, passed: false, error: String(err && err.stack || err) });
    }
  }
  window.__TIER4_RESULT__ = { results, pageErrors };
})();
`;

const pw = loadPlaywright();

const bundle = await build({
  stdin: { contents: ENTRY_CODE, resolveDir: ROOT, loader: "js" },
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
const htmlFile = join(tmpdir(), `reactant-tier4-${process.pid}.html`);
writeFileSync(
  htmlFile,
  `<!doctype html><html><head><meta charset="utf-8"><title>Reactant Tier 4 Cross-Browser</title></head><body><script>${js}</script></body></html>`,
  "utf8",
);

const matrix = [];
let failed = 0;

try {
  for (const name of REQUESTED_BROWSERS) {
    const engine = pw[name];
    if (!engine) {
      console.error(`Unknown Playwright browser: ${name}`);
      failed += 1;
      continue;
    }
    const execPath = engine.executablePath();
    if (!existsSync(execPath)) {
      const status = STRICT ? "FAIL (MISSING)" : "SKIP (NOT INSTALLED)";
      matrix.push({ Browser: name, Status: status, Passed: "-", PageErrors: "-", TimeMs: "-" });
      if (STRICT) failed += 1;
      else
        console.log(
          `[SKIP] ${name} not installed (${execPath}). Run: npx playwright install ${name}`,
        );
      continue;
    }

    const t0 = performance.now();
    let browser;
    try {
      browser = await engine.launch({ headless: true });
      const page = await browser.newPage();
      await page.goto(pathToFileURL(htmlFile).href, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => Boolean(window.__TIER4_RESULT__), undefined, {
        timeout: 15000,
      });
      const data = await page.evaluate(() => window.__TIER4_RESULT__);
      const passedCount = data.results.filter((r) => r.passed).length;
      const totalCount = data.results.length;
      const ok = passedCount === totalCount && data.pageErrors.length === 0;
      if (!ok) {
        failed += 1;
        console.error(`\n[FAIL] ${name}`);
        for (const r of data.results) {
          if (!r.passed) console.error("  -", r.name, JSON.stringify(r));
        }
        if (data.pageErrors.length > 0) console.error("  pageErrors:", data.pageErrors);
      }
      matrix.push({
        Browser: name,
        Status: ok ? "PASS" : "FAIL",
        Passed: `${passedCount}/${totalCount}`,
        PageErrors: data.pageErrors.length,
        TimeMs: Math.round(performance.now() - t0),
      });
    } finally {
      if (browser) await browser.close();
    }
  }
} finally {
  rmSync(htmlFile, { force: true });
}

console.log("\n=== Tier 4 Cross-Browser Playwright Matrix (@reactant) ===");
console.table(matrix);
process.exit(failed > 0 ? 1 : 0);
