import { existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { Window } from "happy-dom";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REACT_BASELINE_DIR = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";

// 1. Bundle @graftdom/core + @graftdom/dom (production minified)
const engineBuild = await build({
  stdin: {
    contents: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/index.ts";
    `,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2023",
  write: false,
  alias: {
    "@graftdom/shared": join(ROOT, "packages/shared/src/index.ts"),
    "@graftdom/security": join(ROOT, "packages/security/src/index.ts"),
    "@graftdom/core": join(ROOT, "packages/core/src/index.ts"),
    "@graftdom/dom": join(ROOT, "packages/dom/src/index.ts"),
  },
});

const engineBytes = engineBuild.outputFiles[0].contents;
const engineOutFile = join(tmpdir(), `react-new-bench-engine-${process.pid}.mjs`);
writeFileSync(engineOutFile, engineBytes);
const engine = await import(pathToFileURL(engineOutFile).href);

const engineServerBuild = await build({
  entryPoints: [join(ROOT, "packages/dom/src/server.ts")],
  bundle: true,
  minify: true,
  format: "esm",
  platform: "node",
  target: "es2023",
  write: false,
  alias: {
    "@graftdom/shared": join(ROOT, "packages/shared/src/index.ts"),
    "@graftdom/security": join(ROOT, "packages/security/src/index.ts"),
    "@graftdom/core": join(ROOT, "packages/core/src/index.ts"),
    "@graftdom/dom": join(ROOT, "packages/dom/src/index.ts"),
  },
});
const engineServerFile = join(tmpdir(), `react-new-bench-engine-server-${process.pid}.mjs`);
writeFileSync(engineServerFile, engineServerBuild.outputFiles[0].contents);
const engineServer = await import(pathToFileURL(engineServerFile).href);

// 2. Optionally bundle stock React 19 (production minified) from isolated baseline dir
let reactBaseline = null;
let reactClientBytes = null;
if (existsSync(join(REACT_BASELINE_DIR, "node_modules/react"))) {
  const reactClientBuild = await build({
    stdin: {
      contents: `
        export * as React from "react";
        export { createRoot } from "react-dom/client";
        export { flushSync } from "react-dom";
      `,
      resolveDir: REACT_BASELINE_DIR,
      loader: "js",
    },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2023",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
  });
  reactClientBytes = reactClientBuild.outputFiles[0].contents;

  const reactFullBuild = await build({
    stdin: {
      contents: `
        export * as React from "react";
        export { createRoot } from "react-dom/client";
        export { flushSync } from "react-dom";
        export { renderToString } from "react-dom/server";
      `,
      resolveDir: REACT_BASELINE_DIR,
      loader: "js",
    },
    bundle: true,
    minify: true,
    format: "cjs",
    platform: "node",
    target: "es2023",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
  });
  const reactOutFile = join(tmpdir(), `react-new-bench-react19-${process.pid}.cjs`);
  writeFileSync(reactOutFile, reactFullBuild.outputFiles[0].contents);
  const require = createRequire(import.meta.url);
  reactBaseline = require(reactOutFile);
}

// 2b. Optionally bundle Preact (production minified) from isolated baseline dir
let preactBaseline = null;
let preactClientBytes = null;
if (existsSync(join(REACT_BASELINE_DIR, "node_modules/preact"))) {
  const preactClientBuild = await build({
    stdin: {
      contents: `export { h, render } from "preact";`,
      resolveDir: REACT_BASELINE_DIR,
      loader: "js",
    },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2023",
    write: false,
  });
  preactClientBytes = preactClientBuild.outputFiles[0].contents;

  const preactFullBuild = await build({
    stdin: {
      contents: `
        export { h, render } from "preact";
        export { render as renderToString } from "preact-render-to-string";
      `,
      resolveDir: REACT_BASELINE_DIR,
      loader: "js",
    },
    bundle: true,
    minify: true,
    format: "cjs",
    platform: "node",
    target: "es2023",
    write: false,
  });
  const preactOutFile = join(tmpdir(), `react-new-bench-preact-${process.pid}.cjs`);
  writeFileSync(preactOutFile, preactFullBuild.outputFiles[0].contents);
  const require = createRequire(import.meta.url);
  preactBaseline = require(preactOutFile);
}

// Set up shared happy-dom globals
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.Element = win.Element;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Text = win.Text;

function makeRows(count) {
  const rows = new Array(count);
  for (let i = 0; i < count; i += 1) {
    rows[i] = { id: i + 1, label: `Item #${i + 1}`, selected: false };
  }
  return rows;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function bench(iterations, fn) {
  fn(); // warmup
  const times = [];
  for (let i = 0; i < iterations; i += 1) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  return median(times);
}

const ROW_COUNT = 1000;
const RUNS = 7;

function runEngineSuite(renderFn) {
  const { createRoot, flushSync } = engine;

  const createMs = bench(RUNS, () => {
    const table = document.createElement("table");
    const root = createRoot(table);
    root.render(renderFn(makeRows(ROW_COUNT)));
    flushSync();
    root.unmount();
  });

  const updateTable = document.createElement("table");
  const updateRoot = createRoot(updateTable);
  const baseRows = makeRows(ROW_COUNT);
  updateRoot.render(renderFn(baseRows));
  flushSync();

  let tick = 0;
  const partialUpdateMs = bench(RUNS, () => {
    tick += 1;
    const next = baseRows.map((r, idx) =>
      idx % 10 === 0 ? { ...r, label: `${r.label} !!!${tick}` } : r,
    );
    updateRoot.render(renderFn(next));
    flushSync();
  });

  let isSwapped = false;
  const swapMs = bench(RUNS, () => {
    isSwapped = !isSwapped;
    const next = [...baseRows];
    if (isSwapped) {
      const tmp = next[1];
      next[1] = next[998];
      next[998] = tmp;
    }
    updateRoot.render(renderFn(next));
    flushSync();
  });
  updateRoot.unmount();

  const clearTimes = [];
  for (let i = 0; i < RUNS; i += 1) {
    const table = document.createElement("table");
    const root = createRoot(table);
    root.render(renderFn(baseRows));
    flushSync();
    const t0 = performance.now();
    root.render(renderFn([]));
    flushSync();
    clearTimes.push(performance.now() - t0);
    root.unmount();
  }

  return { createMs, partialUpdateMs, swapMs, clearMs: median(clearTimes) };
}

function runReactSuite(R) {
  const { React, createRoot, flushSync, renderToString } = R;
  const h = React.createElement;

  function renderReactRows(rows) {
    const children = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      children[i] = h(
        "tr",
        { key: r.id, className: r.selected ? "danger" : "" },
        h("td", { className: "col-md-1" }, String(r.id)),
        h("td", { className: "col-md-4" }, h("a", null, r.label)),
      );
    }
    return h("tbody", null, children);
  }

  const createMs = bench(RUNS, () => {
    const table = document.createElement("table");
    const root = createRoot(table);
    flushSync(() => root.render(renderReactRows(makeRows(ROW_COUNT))));
    flushSync(() => root.unmount());
  });

  const updateTable = document.createElement("table");
  const updateRoot = createRoot(updateTable);
  const baseRows = makeRows(ROW_COUNT);
  flushSync(() => updateRoot.render(renderReactRows(baseRows)));

  let tick = 0;
  const partialUpdateMs = bench(RUNS, () => {
    tick += 1;
    const next = baseRows.map((r, idx) =>
      idx % 10 === 0 ? { ...r, label: `${r.label} !!!${tick}` } : r,
    );
    flushSync(() => updateRoot.render(renderReactRows(next)));
  });

  let isSwapped = false;
  const swapMs = bench(RUNS, () => {
    isSwapped = !isSwapped;
    const next = [...baseRows];
    if (isSwapped) {
      const tmp = next[1];
      next[1] = next[998];
      next[998] = tmp;
    }
    flushSync(() => updateRoot.render(renderReactRows(next)));
  });
  flushSync(() => updateRoot.unmount());

  const clearTimes = [];
  for (let i = 0; i < RUNS; i += 1) {
    const table = document.createElement("table");
    const root = createRoot(table);
    flushSync(() => root.render(renderReactRows(baseRows)));
    const t0 = performance.now();
    flushSync(() => root.render(renderReactRows([])));
    clearTimes.push(performance.now() - t0);
    flushSync(() => root.unmount());
  }

  const ssrMs = bench(RUNS, () => {
    renderToString(renderReactRows(makeRows(ROW_COUNT)));
  });

  return { createMs, partialUpdateMs, swapMs, clearMs: median(clearTimes), ssrMs };
}

function runPreactSuite(P) {
  const { h, render, renderToString } = P;

  function renderPreactRows(rows) {
    const children = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      children[i] = h(
        "tr",
        { key: r.id, className: r.selected ? "danger" : "" },
        h("td", { className: "col-md-1" }, String(r.id)),
        h("td", { className: "col-md-4" }, h("a", null, r.label)),
      );
    }
    return h("tbody", null, children);
  }

  const createMs = bench(RUNS, () => {
    const table = document.createElement("table");
    render(renderPreactRows(makeRows(ROW_COUNT)), table);
    render(null, table);
  });

  const updateTable = document.createElement("table");
  const baseRows = makeRows(ROW_COUNT);
  render(renderPreactRows(baseRows), updateTable);

  let tick = 0;
  const partialUpdateMs = bench(RUNS, () => {
    tick += 1;
    const next = baseRows.map((r, idx) =>
      idx % 10 === 0 ? { ...r, label: `${r.label} !!!${tick}` } : r,
    );
    render(renderPreactRows(next), updateTable);
  });

  let isSwapped = false;
  const swapMs = bench(RUNS, () => {
    isSwapped = !isSwapped;
    const next = [...baseRows];
    if (isSwapped) {
      const tmp = next[1];
      next[1] = next[998];
      next[998] = tmp;
    }
    render(renderPreactRows(next), updateTable);
  });
  render(null, updateTable);

  const clearTimes = [];
  for (let i = 0; i < RUNS; i += 1) {
    const table = document.createElement("table");
    render(renderPreactRows(baseRows), table);
    const t0 = performance.now();
    render(renderPreactRows([]), table);
    clearTimes.push(performance.now() - t0);
    render(null, table);
  }

  const ssrMs = bench(RUNS, () => {
    renderToString(renderPreactRows(makeRows(ROW_COUNT)));
  });

  return { createMs, partialUpdateMs, swapMs, clearMs: median(clearTimes), ssrMs };
}

// @graftdom VDOM renderer
function renderVdomRows(rows) {
  const h = engine.createElement;
  const children = new Array(rows.length);
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    children[i] = h(
      "tr",
      { key: r.id, className: r.selected ? "danger" : "" },
      h("td", { className: "col-md-1" }, String(r.id)),
      h("td", { className: "col-md-4" }, h("a", null, r.label)),
    );
  }
  return h("tbody", null, children);
}

// @graftdom Compiled Block renderer
const RowBlock = engine.createDomCompiledBlockFactory(
  '<tr class=""><td class="col-md-1"> </td><td class="col-md-4"><a> </a></td></tr>',
  [
    { kind: "attr", path: [], attrName: "className" },
    { kind: "text", path: [0, 0] },
    { kind: "text", path: [1, 0, 0] },
  ],
);

function renderBlockRows(rows) {
  const children = new Array(rows.length);
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    children[i] = engine.createCompiledBlockVNode(
      RowBlock,
      [r.selected ? "danger" : "", String(r.id), r.label],
      r.id,
    );
  }
  return engine.createElement("tbody", null, children);
}

// @graftdom Direct Compiled Block List
const createDirectRowList = engine.createDomCompiledBlockListFactory(
  '<tr class=""><td class="col-md-1"> </td><td class="col-md-4"><a> </a></td></tr>',
  [
    { kind: "attr", path: [], attrName: "className" },
    { kind: "text", path: [0, 0] },
    { kind: "text", path: [1, 0, 0] },
  ],
  (r) => r.id,
  (r) => [r.selected ? "danger" : "", String(r.id), r.label],
);

function runDirectListSuite() {
  const createMs = bench(RUNS, () => {
    const tbody = document.createElement("tbody");
    const list = createDirectRowList(tbody);
    list.update(makeRows(ROW_COUNT));
    list.clear();
  });

  const updateTbody = document.createElement("tbody");
  const updateList = createDirectRowList(updateTbody);
  const baseRows = makeRows(ROW_COUNT);
  updateList.update(baseRows);

  let tick = 0;
  const partialUpdateMs = bench(RUNS, () => {
    tick += 1;
    const next = baseRows.map((r, idx) =>
      idx % 10 === 0 ? { ...r, label: `${r.label} !!!${tick}` } : r,
    );
    updateList.update(next);
  });

  let isSwapped = false;
  const swapMs = bench(RUNS, () => {
    isSwapped = !isSwapped;
    const next = [...baseRows];
    if (isSwapped) {
      const tmp = next[1];
      next[1] = next[998];
      next[998] = tmp;
    }
    updateList.update(next);
  });
  updateList.clear();

  const clearTimes = [];
  for (let i = 0; i < RUNS; i += 1) {
    const tbody = document.createElement("tbody");
    const list = createDirectRowList(tbody);
    list.update(baseRows);
    const t0 = performance.now();
    list.update([]);
    clearTimes.push(performance.now() - t0);
  }

  return { createMs, partialUpdateMs, swapMs, clearMs: median(clearTimes) };
}

const vdom = runEngineSuite(renderVdomRows);
const block = runEngineSuite(renderBlockRows);
const direct = runDirectListSuite();
const engineSsrMs = bench(RUNS, () => {
  engineServer.renderToString(renderVdomRows(makeRows(ROW_COUNT)));
});
const reactRes = reactBaseline ? runReactSuite(reactBaseline) : null;
const preactRes = preactBaseline ? runPreactSuite(preactBaseline) : null;

const fmt = (n) => `${n.toFixed(2)} ms`;
const ratio = (base, target) => `${(base / target).toFixed(2)}x`;

console.log(
  `\n=== Head-to-Head Benchmark (1,000 rows, happy-dom, production minified, median of ${RUNS} runs) ===`,
);

if (reactRes && reactClientBytes) {
  const engGz = gzipSync(engineBytes, { level: 9 }).byteLength;
  const reactGz = gzipSync(reactClientBytes, { level: 9 }).byteLength;
  const preactGz = preactClientBytes ? gzipSync(preactClientBytes, { level: 9 }).byteLength : null;

  console.table([
    {
      Benchmark: "Client Bundle (gzipped)",
      "React 19": `${(reactGz / 1024).toFixed(2)} KB`,
      Preact: preactGz ? `${(preactGz / 1024).toFixed(2)} KB` : "—",
      "@graftdom VDOM": `${(engGz / 1024).toFixed(2)} KB`,
      "@graftdom Block": `${(engGz / 1024).toFixed(2)} KB`,
      "vs React 19": `${(reactGz / engGz).toFixed(2)}x smaller`,
    },
    {
      Benchmark: "Create 1,000 rows",
      "React 19": fmt(reactRes.createMs),
      Preact: preactRes ? fmt(preactRes.createMs) : "—",
      "@graftdom VDOM": fmt(vdom.createMs),
      "@graftdom Block": fmt(block.createMs),
      "Direct List": fmt(direct.createMs),
      "vs React 19": `${ratio(reactRes.createMs, block.createMs)} (Block) / ${ratio(reactRes.createMs, direct.createMs)} (List)`,
    },
    {
      Benchmark: "Update every 10th row",
      "React 19": fmt(reactRes.partialUpdateMs),
      Preact: preactRes ? fmt(preactRes.partialUpdateMs) : "—",
      "@graftdom VDOM": fmt(vdom.partialUpdateMs),
      "@graftdom Block": fmt(block.partialUpdateMs),
      "Direct List": fmt(direct.partialUpdateMs),
      "vs React 19": `${ratio(reactRes.partialUpdateMs, block.partialUpdateMs)} (Block) / ${ratio(reactRes.partialUpdateMs, direct.partialUpdateMs)} (List)`,
    },
    {
      Benchmark: "Swap 2 rows (1 <-> 998)",
      "React 19": fmt(reactRes.swapMs),
      Preact: preactRes ? fmt(preactRes.swapMs) : "—",
      "@graftdom VDOM": fmt(vdom.swapMs),
      "@graftdom Block": fmt(block.swapMs),
      "Direct List": fmt(direct.swapMs),
      "vs React 19": `${ratio(reactRes.swapMs, block.swapMs)} (Block) / ${ratio(reactRes.swapMs, direct.swapMs)} (List)`,
    },
    {
      Benchmark: "Clear 1,000 rows",
      "React 19": fmt(reactRes.clearMs),
      Preact: preactRes ? fmt(preactRes.clearMs) : "—",
      "@graftdom VDOM": fmt(vdom.clearMs),
      "@graftdom Block": fmt(block.clearMs),
      "Direct List": fmt(direct.clearMs),
      "vs React 19": `${ratio(reactRes.clearMs, block.clearMs)} (Block) / ${ratio(reactRes.clearMs, direct.clearMs)} (List)`,
    },
    {
      Benchmark: "SSR renderToString (1,000 rows)",
      "React 19": fmt(reactRes.ssrMs),
      Preact: preactRes ? fmt(preactRes.ssrMs) : "—",
      "@graftdom VDOM": fmt(engineSsrMs),
      "@graftdom Block": "—",
      "vs React 19": `${ratio(reactRes.ssrMs, engineSsrMs)} faster`,
    },
  ]);
} else {
  console.log(
    "(React 19 baseline not found at REACT_BASELINE_DIR; showing @graftdom results only)",
  );
  console.table([
    {
      Benchmark: "Create 1,000 rows",
      "@graftdom VDOM": fmt(vdom.createMs),
      "@graftdom Block": fmt(block.createMs),
    },
    {
      Benchmark: "Update every 10th row",
      "@graftdom VDOM": fmt(vdom.partialUpdateMs),
      "@graftdom Block": fmt(block.partialUpdateMs),
    },
    {
      Benchmark: "Swap 2 rows (1 <-> 998)",
      "@graftdom VDOM": fmt(vdom.swapMs),
      "@graftdom Block": fmt(block.swapMs),
    },
    {
      Benchmark: "Clear 1,000 rows",
      "@graftdom VDOM": fmt(vdom.clearMs),
      "@graftdom Block": fmt(block.clearMs),
    },
    {
      Benchmark: "SSR renderToString (1,000 rows)",
      "@graftdom VDOM": fmt(engineSsrMs),
      "@graftdom Block": "—",
    },
  ]);
}
