/**
 * In headless Chromium: mount/unmount loops must not grow the heap, DOM nodes or listeners,
 * and the js-framework-benchmark operations are timed against stock React (if installed at
 * REACT_BASELINE_DIR). Timings are for comparison on one machine, not a published score.
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { withPage } from "./lib/chromium.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const HEAP_LIMIT = 1024 * 1024;

const bundle = async (contents, resolveDir) => {
  const output = await build({
    stdin: { contents, resolveDir, loader: "ts" },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    minify: true,
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
    alias:
      resolveDir === ROOT
        ? Object.fromEntries(
            ["shared", "security", "core", "dom", "compat"].map((name) => [
              `@reactant/${name}`,
              join(ROOT, `packages/${name}/src/index.ts`),
            ]),
          )
        : {},
  });
  return output.outputFiles[0].text;
};

const engine = await bundle(
  `
  import * as React from "./packages/compat/src/index.ts";
  import { createRoot, flushSync } from "./packages/dom/src/client.ts";
  import { createDomCompiledBlockFactory } from "./packages/dom/src/block.ts";
  import { createCompiledBlockVNode } from "./packages/core/src/index.ts";
  window.__ENGINE__ = { React, createRoot, flushSync, createPortal: React.createPortal };
  const block = createDomCompiledBlockFactory("<button> </button>", [
    { kind: "text", path: [0] },
    { kind: "event", path: [], eventName: "click" },
  ]);
  window.__BLOCK__ = (label) => createCompiledBlockVNode(block, [label, () => label]);
`,
  ROOT,
);
const stock = existsSync(join(BASELINE, "node_modules/react-dom"))
  ? await bundle(
      `
  import * as React from "react";
  import { createRoot } from "react-dom/client";
  import { createPortal, flushSync } from "react-dom";
  window.__STOCK__ = { React, createRoot, flushSync, createPortal };
`,
      BASELINE,
    )
  : null;

const LEAK = `
window.__cycle = async (times) => {
  const { React, createRoot, flushSync, createPortal } = window.__ENGINE__;
  const h = React.createElement;
  const Theme = React.createContext("light");
  const target = document.createElement("aside");
  document.body.appendChild(target);
  function App({ tick }) {
    const [n, setN] = React.useState(0);
    const [ready] = React.useState(() => Promise.resolve("done"));
    const theme = React.useContext(Theme);
    React.useEffect(() => {
      const listener = () => setN((value) => value + 1);
      window.addEventListener("resize", listener);
      return () => window.removeEventListener("resize", listener);
    }, []);
    React.useLayoutEffect(() => {}, [tick]);
    const Late = () => h("i", null, React.use(ready));
    return h("div", { onClick: () => setN(n + 1) },
      h("ul", null, Array.from({ length: 20 }, (_, i) => h("li", { key: i, onMouseDown: () => i }, theme, i + tick))),
      createPortal(h("button", { onClick: () => n }, "portal" + n), target),
      h(React.Suspense, { fallback: "…" }, h(Late, null)),
      window.__BLOCK__("b" + tick));
  }
  for (let i = 0; i < times; i += 1) {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    flushSync(() => root.render(h(Theme.Provider, { value: "dark" }, h(App, { tick: 0 }))));
    host.querySelector("li").click();
    flushSync(() => root.render(h(Theme.Provider, { value: "light" }, h(App, { tick: 1 }))));
    await Promise.resolve();
    root.unmount();
    host.remove();
    if (i % 50 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  target.remove();
};
`;

const SPEED = `
window.__speed = (name) => {
  const { React, createRoot, flushSync } = window[name];
  const h = React.createElement;
  let id = 1;
  const rows = (count) => Array.from({ length: count }, () => ({ id: id++, label: "row " + id }));
  const Row = React.memo(({ row, selected, select, remove }) =>
    h("tr", { className: selected ? "danger" : "" },
      h("td", null, row.id),
      h("td", null, h("a", { onClick: () => select(row.id) }, row.label)),
      h("td", null, h("a", { onClick: () => remove(row.id) }, "x"))));
  let set;
  function Table() {
    const [state, setState] = React.useState({ data: [], selected: 0 });
    set = setState;
    const select = React.useCallback((selected) => setState((s) => ({ ...s, selected })), []);
    const remove = React.useCallback((gone) => setState((s) => ({ ...s, data: s.data.filter((r) => r.id !== gone) })), []);
    return h("table", null, h("tbody", null, state.data.map((row) =>
      h(Row, { key: row.id, row, selected: state.selected === row.id, select, remove }))));
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(h(Table, null)));
  const put = (data) => flushSync(() => set({ data, selected: 0 }));
  const change = (make) => flushSync(() => set((s) => make(s)));
  const OPS = [
    ["create 1,000", () => put([]), () => put(rows(1000))],
    ["replace 1,000", () => put(rows(1000)), () => put(rows(1000))],
    ["update every 10th", () => put(rows(1000)), () => change((s) => ({ ...s, data: s.data.map((r, i) => (i % 10 ? r : { ...r, label: r.label + " !" })) }))],
    ["select row", () => put(rows(1000)), () => change((s) => ({ ...s, selected: s.data[5].id }))],
    ["swap rows", () => put(rows(1000)), () => change((s) => { const d = s.data.slice(); [d[1], d[998]] = [d[998], d[1]]; return { ...s, data: d }; })],
    ["remove row", () => put(rows(1000)), () => change((s) => ({ ...s, data: s.data.filter((_, i) => i !== 4) }))],
    ["create 10,000", () => put([]), () => put(rows(10000))],
    ["append 1,000", () => put(rows(1000)), () => change((s) => ({ ...s, data: s.data.concat(rows(1000)) }))],
    ["clear 1,000", () => put(rows(1000)), () => put([])],
  ];
  const results = {};
  for (const [label, setup, op] of OPS) {
    const times = [];
    for (let i = 0; i < 12; i += 1) {
      setup();
      document.body.offsetHeight;
      const start = performance.now();
      op();
      document.body.offsetHeight;
      if (i >= 3) times.push(performance.now() - start);
    }
    results[label] = times.sort((a, b) => a - b)[times.length >> 1];
  }
  root.unmount();
  host.remove();
  return results;
};
`;

let failed = false;
await withPage(async (page) => {
  await page.evaluate(`${engine}\n${LEAK}\n${SPEED}`);
  await page.send("HeapProfiler.enable");
  const measure = async () => {
    for (let i = 0; i < 3; i += 1) await page.send("HeapProfiler.collectGarbage");
    const { usedSize } = await page.send("Runtime.getHeapUsage");
    const { nodes, jsEventListeners } = await page.send("Memory.getDOMCounters");
    return { usedSize, nodes, jsEventListeners };
  };
  await page.evaluate("window.__cycle(300)");
  const before = await measure();
  await page.evaluate("window.__cycle(2000)");
  const after = await measure();
  const growth = {
    heapBytes: after.usedSize - before.usedSize,
    domNodes: after.nodes - before.nodes,
    listeners: after.jsEventListeners - before.jsEventListeners,
  };
  console.log(`Growth over 2,000 mount/unmount cycles: ${JSON.stringify(growth)}`);
  failed = growth.heapBytes > HEAP_LIMIT || growth.domNodes > 0 || growth.listeners > 0;

  const mine = await page.evaluate('window.__speed("__ENGINE__")');
  let theirs = null;
  if (stock) {
    await page.evaluate(stock);
    theirs = await page.evaluate('window.__speed("__STOCK__")');
  }
  console.table(
    Object.fromEntries(
      Object.entries(mine).map(([label, ms]) => [
        label,
        {
          "engine ms": ms.toFixed(2),
          ...(theirs
            ? { "React ms": theirs[label].toFixed(2), ratio: (ms / theirs[label]).toFixed(2) }
            : {}),
        },
      ]),
    ),
  );
});

if (failed) {
  console.error("FAILED: memory, DOM nodes or listeners grew.");
  process.exit(1);
}
