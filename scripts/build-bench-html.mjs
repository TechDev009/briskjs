import { existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REACT_BASELINE_DIR = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const OUT_FILE = join(ROOT, "benchmark.html");

const engineAlias = {
  "@graftdom/shared": join(ROOT, "packages/shared/src/index.ts"),
  "@graftdom/security": join(ROOT, "packages/security/src/index.ts"),
  "@graftdom/core": join(ROOT, "packages/core/src/index.ts"),
  "@graftdom/dom": join(ROOT, "packages/dom/src/index.ts"),
  "@graftdom/compat": join(ROOT, "packages/compat/src/index.ts"),
};

// 1. @graftdom client + server
const engineClientBuild = await build({
  stdin: {
    contents: `
      import * as core from "./packages/core/src/index.ts";
      import * as dom from "./packages/dom/src/index.ts";
      window.__BENCH_ENGINE__ = { ...core, ...dom };
    `,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  alias: engineAlias,
});

const engineSizeBuild = await build({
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
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  alias: engineAlias,
});

const engineServerBuild = await build({
  stdin: {
    contents: `
      import { renderToString } from "./packages/dom/src/server.ts";
      window.__BENCH_ENGINE_SSR__ = { renderToString };
    `,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  alias: engineAlias,
});

// 2. React 19 baseline
if (!existsSync(join(REACT_BASELINE_DIR, "node_modules/react"))) {
  console.error(`React 19 baseline not found at ${REACT_BASELINE_DIR}. Set REACT_BASELINE_DIR.`);
  process.exit(1);
}

const reactClientBuild = await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot } from "react-dom/client";
      import { flushSync } from "react-dom";
      window.__BENCH_REACT__ = { React, createRoot, flushSync };
    `,
    resolveDir: REACT_BASELINE_DIR,
    loader: "js",
  },
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
});

const reactSizeBuild = await build({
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
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
});

const reactServerBuild = await build({
  stdin: {
    contents: `
      import { renderToString } from "react-dom/server";
      window.__BENCH_REACT_SSR__ = { renderToString };
    `,
    resolveDir: REACT_BASELINE_DIR,
    loader: "js",
  },
  bundle: true,
  minify: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
});

// 3. Preact baseline
const hasPreact = existsSync(join(REACT_BASELINE_DIR, "node_modules/preact"));
let preactClientJs = "";
let preactServerJs = "";
let preactGzBytes = null;

if (hasPreact) {
  const preactClientBuild = await build({
    stdin: {
      contents: `
        import { h, render } from "preact";
        window.__BENCH_PREACT__ = { h, render };
      `,
      resolveDir: REACT_BASELINE_DIR,
      loader: "js",
    },
    bundle: true,
    minify: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    write: false,
  });
  preactClientJs = preactClientBuild.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

  const preactSizeBuild = await build({
    stdin: {
      contents: `export { h, render } from "preact";`,
      resolveDir: REACT_BASELINE_DIR,
      loader: "js",
    },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
  });
  preactGzBytes = gzipSync(preactSizeBuild.outputFiles[0].contents, { level: 9 }).byteLength;

  if (existsSync(join(REACT_BASELINE_DIR, "node_modules/preact-render-to-string"))) {
    const preactServerBuild = await build({
      stdin: {
        contents: `
          import { render } from "preact-render-to-string";
          window.__BENCH_PREACT_SSR__ = { renderToString: render };
        `,
        resolveDir: REACT_BASELINE_DIR,
        loader: "js",
      },
      bundle: true,
      minify: true,
      format: "iife",
      platform: "browser",
      target: "es2022",
      write: false,
    });
    preactServerJs = preactServerBuild.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  }
}

const engineGzBytes = gzipSync(engineSizeBuild.outputFiles[0].contents, { level: 9 }).byteLength;
const reactGzBytes = gzipSync(reactSizeBuild.outputFiles[0].contents, { level: 9 }).byteLength;

const esc = (s) => s.replace(/<\/script/gi, "<\\/script");
const engineClientJs = esc(engineClientBuild.outputFiles[0].text);
const engineServerJs = esc(engineServerBuild.outputFiles[0].text);
const reactClientJs = esc(reactClientBuild.outputFiles[0].text);
const reactServerJs = esc(reactServerBuild.outputFiles[0].text);

const bundleSizes = JSON.stringify({
  reactKb: +(reactGzBytes / 1024).toFixed(2),
  preactKb: preactGzBytes === null ? null : +(preactGzBytes / 1024).toFixed(2),
  engineKb: +(engineGzBytes / 1024).toFixed(2),
});

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>React 19 vs Preact vs @graftdom — Browser Benchmark</title>
<style>
  :root {
    --bg: #0f1115;
    --surface: #171a21;
    --border: #262b36;
    --text: #e6e9ef;
    --muted: #8b95a7;
    --react: #61dafb;
    --preact: #a78bfa;
    --vdom: #34d399;
    --block: #f59e0b;
    --direct: #fb7185;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 24px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  .wrap { max-width: 1120px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0 0 6px; letter-spacing: -0.02em; }
  .sub { color: var(--muted); font-size: 13px; margin-bottom: 20px; }
  .sizes {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
    margin-bottom: 18px;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
  }
  .card .lbl { font-size: 12px; color: var(--muted); }
  .card .val { font-size: 20px; font-weight: 700; margin-top: 4px; }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 16px;
    margin-bottom: 18px;
  }
  label { font-size: 13px; color: var(--muted); display: flex; align-items: center; gap: 6px; }
  select, button {
    font: inherit;
    font-size: 13px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: #1f242e;
    color: var(--text);
    padding: 7px 12px;
    cursor: pointer;
  }
  button.primary { background: #2563eb; border-color: #2563eb; font-weight: 600; }
  button:disabled { opacity: 0.5; cursor: not-allowed; }
  .status { margin-left: auto; font-size: 13px; color: var(--muted); }
  table {
    width: 100%;
    border-collapse: collapse;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    font-size: 13px;
  }
  th, td {
    padding: 11px 12px;
    border-bottom: 1px solid var(--border);
    text-align: right;
  }
  th:first-child, td:first-child { text-align: left; }
  th { font-size: 12px; color: var(--muted); font-weight: 600; background: #14171d; }
  tr:last-child td { border-bottom: none; }
  .winner { color: #34d399; font-weight: 700; }
  .tag { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
  .bars { margin-top: 18px; display: grid; gap: 12px; }
  .bar-group { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px 16px; }
  .bar-title { font-size: 13px; font-weight: 600; margin-bottom: 8px; }
  .bar-row { display: grid; grid-template-columns: 120px 1fr 78px; gap: 10px; align-items: center; margin: 4px 0; font-size: 12px; }
  .bar-track { height: 10px; background: #0d0f14; border-radius: 99px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 99px; }
  .mount-stage { position: fixed; left: -9999px; top: 0; width: 1000px; height: 800px; overflow: hidden; pointer-events: none; }
  .bench-checks { display: flex; flex-wrap: wrap; gap: 12px; width: 100%; padding-top: 6px; border-top: 1px solid var(--border); }
  .bench-checks label { color: var(--text); font-size: 12px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>React 19 vs Preact vs @graftdom — Interactive Browser Benchmark</h1>
  <div class="sub">All runtimes are bundled locally &amp; production-minified. Click <strong>Run Benchmarks</strong> to measure real browser DOM performance (median of N runs).</div>

  <div class="sizes" id="size-cards"></div>

  <div class="controls">
    <label>Rows
      <select id="row-count">
        <option value="100">100</option>
        <option value="500">500</option>
        <option value="1000" selected>1,000</option>
        <option value="2500">2,500</option>
        <option value="5000">5,000</option>
      </select>
    </label>
    <label>Runs (median)
      <select id="run-count">
        <option value="3">3</option>
        <option value="5">5</option>
        <option value="7" selected>7</option>
        <option value="11">11</option>
        <option value="15">15</option>
      </select>
    </label>
    <button class="primary" id="run-btn">Run Benchmarks</button>
    <button id="copy-btn" disabled>Copy JSON</button>
    <button id="clear-btn">Clear</button>
    <span class="status" id="status">Ready</span>
    <div class="bench-checks" id="bench-checks"></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Benchmark</th>
        <th><span class="tag" style="background:var(--react)"></span>React 19</th>
        <th><span class="tag" style="background:var(--preact)"></span>Preact</th>
        <th><span class="tag" style="background:var(--vdom)"></span>@graftdom VDOM</th>
        <th><span class="tag" style="background:var(--block)"></span>@graftdom Block</th>
        <th><span class="tag" style="background:var(--direct)"></span>Direct List</th>
        <th>Fastest vs React</th>
      </tr>
    </thead>
    <tbody id="results-body">
      <tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px;">Click <strong>Run Benchmarks</strong> to execute all tests in your browser.</td></tr>
    </tbody>
  </table>

  <div class="bars" id="bars"></div>
</div>

<div class="mount-stage" id="stage"></div>

<script>${reactClientJs}</script>
<script>${reactServerJs}</script>
<script>${preactClientJs}</script>
<script>${preactServerJs}</script>
<script>${engineClientJs}</script>
<script>${engineServerJs}</script>
<script>
(() => {
  const SIZES = ${bundleSizes};
  const R = window.__BENCH_REACT__;
  const R_SSR = window.__BENCH_REACT_SSR__;
  const P = window.__BENCH_PREACT__ || null;
  const P_SSR = window.__BENCH_PREACT_SSR__ || null;
  const E = window.__BENCH_ENGINE__;
  const E_SSR = window.__BENCH_ENGINE_SSR__;
  const stage = document.getElementById("stage");
  const statusEl = document.getElementById("status");
  const tbody = document.getElementById("results-body");
  const barsEl = document.getElementById("bars");
  const runBtn = document.getElementById("run-btn");
  const copyBtn = document.getElementById("copy-btn");
  const clearBtn = document.getElementById("clear-btn");

  const sizeCards = document.getElementById("size-cards");
  const sizeEntries = [
    { label: "React 19 (gzip)", value: SIZES.reactKb + " KB", color: "var(--react)" },
    { label: "Preact (gzip)", value: SIZES.preactKb != null ? SIZES.preactKb + " KB" : "Not installed", color: "var(--preact)" },
    { label: "@graftdom client (gzip)", value: SIZES.engineKb + " KB", color: "var(--vdom)" },
    { label: "@graftdom vs React", value: (SIZES.reactKb / SIZES.engineKb).toFixed(2) + "x smaller", color: "var(--block)" },
  ];
  sizeCards.innerHTML = sizeEntries.map((x) =>
    '<div class="card"><div class="lbl">' + x.label + '</div><div class="val" style="color:' + x.color + '">' + x.value + '</div></div>'
  ).join("");

  const BENCH_DEFS = [
    { id: "create", label: "Create N rows" },
    { id: "update10", label: "Update every 10th row" },
    { id: "swap", label: "Swap 2 rows (1 <-> N-2)" },
    { id: "reverse", label: "Reverse all rows" },
    { id: "select", label: "Select row (class toggle)" },
    { id: "append", label: "Append 100 rows" },
    { id: "clear", label: "Clear all rows" },
    { id: "ssr", label: "SSR renderToString (N rows)" },
  ];

  const checksEl = document.getElementById("bench-checks");
  checksEl.innerHTML = BENCH_DEFS.map((b) =>
    '<label><input type="checkbox" checked data-bench="' + b.id + '"> ' + b.label + '</label>'
  ).join("");

  function makeRows(n) {
    const out = new Array(n);
    for (let i = 0; i < n; i += 1) {
      out[i] = { id: i + 1, label: "Item #" + (i + 1), selected: false };
    }
    return out;
  }

  function median(values) {
    const s = values.slice().sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
  }

  function measure(runs, fn) {
    fn(); // warmup
    const p0 = performance.now();
    let probe = 0;
    let elapsed = 0;
    while (elapsed < 12 && probe < 200) {
      fn();
      probe += 1;
      elapsed = performance.now() - p0;
    }
    const estPerOp = elapsed / probe;
    const batch = estPerOp < 20 ? Math.min(500, Math.max(1, Math.ceil(25 / Math.max(estPerOp, 0.05)))) : 1;
    const times = [];
    for (let i = 0; i < runs; i += 1) {
      const t0 = performance.now();
      for (let b = 0; b < batch; b += 1) fn();
      times.push((performance.now() - t0) / batch);
    }
    return median(times);
  }

  function nextTick() {
    return new Promise((res) => requestAnimationFrame(() => setTimeout(res, 0)));
  }

  function makeTable() {
    stage.innerHTML = "";
    const table = document.createElement("table");
    stage.appendChild(table);
    return table;
  }

  const RowBlock = E.createDomCompiledBlockFactory(
    '<tr class=""><td class="col-md-1"> </td><td class="col-md-4"><a> </a></td></tr>',
    [
      { kind: "attr", path: [], attrName: "className" },
      { kind: "text", path: [0, 0] },
      { kind: "text", path: [1, 0, 0] },
    ],
  );

  const createDirectRowList = E.createDomCompiledBlockListFactory(
    '<tr class=""><td class="col-md-1"> </td><td class="col-md-4"><a> </a></td></tr>',
    [
      { kind: "attr", path: [], attrName: "className" },
      { kind: "text", path: [0, 0] },
      { kind: "text", path: [1, 0, 0] },
    ],
    (r) => r.id,
    (r) => [r.selected ? "danger" : "", String(r.id), r.label],
  );

  function reactRows(rows) {
    const h = R.React.createElement;
    const ch = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      ch[i] = h("tr", { key: r.id, className: r.selected ? "danger" : "" },
        h("td", { className: "col-md-1" }, String(r.id)),
        h("td", { className: "col-md-4" }, h("a", null, r.label)),
      );
    }
    return h("tbody", null, ch);
  }

  function preactRows(rows) {
    const h = P.h;
    const ch = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      ch[i] = h("tr", { key: r.id, className: r.selected ? "danger" : "" },
        h("td", { className: "col-md-1" }, String(r.id)),
        h("td", { className: "col-md-4" }, h("a", null, r.label)),
      );
    }
    return h("tbody", null, ch);
  }

  function vdomRows(rows) {
    const h = E.createElement;
    const ch = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      ch[i] = h("tr", { key: r.id, className: r.selected ? "danger" : "" },
        h("td", { className: "col-md-1" }, String(r.id)),
        h("td", { className: "col-md-4" }, h("a", null, r.label)),
      );
    }
    return h("tbody", null, ch);
  }

  function blockRows(rows) {
    const ch = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      ch[i] = E.createCompiledBlockVNode(
        RowBlock,
        [r.selected ? "danger" : "", String(r.id), r.label],
        r.id,
      );
    }
    return E.createElement("tbody", null, ch);
  }

  function makeRunners(N, runs) {
    const base = makeRows(N);
    const extra = new Array(100);
    for (let i = 0; i < 100; i += 1) extra[i] = { id: N + i + 1, label: "Extra #" + (i + 1), selected: false };
    const appended = base.concat(extra);

    const adapters = {
      react: {
        mount(rows) {
          const table = makeTable();
          const root = R.createRoot(table);
          R.flushSync(() => root.render(reactRows(rows)));
          return {
            update(next) { R.flushSync(() => root.render(reactRows(next))); },
            unmount() { R.flushSync(() => root.unmount()); table.remove(); },
          };
        },
        ssr: (rows) => R_SSR.renderToString(reactRows(rows)),
      },
      preact: P ? {
        mount(rows) {
          const table = makeTable();
          P.render(preactRows(rows), table);
          return {
            update(next) { P.render(preactRows(next), table); },
            unmount() { P.render(null, table); table.remove(); },
          };
        },
        ssr: P_SSR ? (rows) => P_SSR.renderToString(preactRows(rows)) : null,
      } : null,
      vdom: {
        mount(rows) {
          const table = makeTable();
          const root = E.createRoot(table);
          root.render(vdomRows(rows));
          E.flushSync();
          return {
            update(next) { root.render(vdomRows(next)); E.flushSync(); },
            unmount() { root.unmount(); table.remove(); },
          };
        },
        ssr: (rows) => E_SSR.renderToString(vdomRows(rows)),
      },
      block: {
        mount(rows) {
          const table = makeTable();
          const root = E.createRoot(table);
          root.render(blockRows(rows));
          E.flushSync();
          return {
            update(next) { root.render(blockRows(next)); E.flushSync(); },
            unmount() { root.unmount(); table.remove(); },
          };
        },
        ssr: null,
      },
      direct: {
        mount(rows) {
          const table = makeTable();
          const tb = document.createElement("tbody");
          table.appendChild(tb);
          const list = createDirectRowList(tb);
          list.update(rows);
          return {
            update(next) { list.update(next); },
            unmount() { list.clear(); table.remove(); },
          };
        },
        ssr: null,
      },
    };

    const runBench = (id, key) => {
      const a = adapters[key];
      if (!a) return null;
      if (id === "ssr") {
        if (!a.ssr) return null;
        return measure(runs, () => a.ssr(makeRows(N)));
      }
      if (id === "create") {
        return measure(runs, () => {
          const inst = a.mount(makeRows(N));
          inst.unmount();
        });
      }
      if (id === "clear") {
        const times = [];
        for (let i = 0; i < runs; i += 1) {
          const inst = a.mount(base);
          const t0 = performance.now();
          inst.update([]);
          times.push(performance.now() - t0);
          inst.unmount();
        }
        return median(times);
      }
      const inst = a.mount(base);
      let ms = 0;
      if (id === "update10") {
        let tick = 0;
        ms = measure(runs, () => {
          tick += 1;
          const next = base.map((r, i) => (i % 10 === 0 ? { ...r, label: r.label + " !" + tick } : r));
          inst.update(next);
        });
      } else if (id === "swap") {
        let swapped = false;
        const hi = Math.max(2, N - 2);
        ms = measure(runs, () => {
          swapped = !swapped;
          const next = base.slice();
          if (swapped) {
            const tmp = next[1];
            next[1] = next[hi];
            next[hi] = tmp;
          }
          inst.update(next);
        });
      } else if (id === "reverse") {
        let rev = false;
        ms = measure(runs, () => {
          rev = !rev;
          inst.update(rev ? base.slice().reverse() : base);
        });
      } else if (id === "select") {
        let idx = 0;
        ms = measure(runs, () => {
          idx = (idx + 7) % N;
          const next = base.slice();
          next[idx] = { ...next[idx], selected: true };
          inst.update(next);
        });
      } else if (id === "append") {
        let on = false;
        ms = measure(runs, () => {
          on = !on;
          inst.update(on ? appended : base);
        });
      }
      inst.unmount();
      return ms;
    };

    return runBench;
  }

  let lastReport = null;

  function fmt(v) {
    if (v == null) return "—";
    return (v < 10 ? v.toFixed(3) : v.toFixed(2)) + " ms";
  }

  function renderResults(rows) {
    const keys = ["react", "preact", "vdom", "block", "direct"];
    tbody.innerHTML = rows.map((row) => {
      const vals = keys.map((k) => row[k]).filter((x) => x != null);
      const min = vals.length ? Math.min(...vals) : null;
      const cells = keys.map((k) => {
        const v = row[k];
        if (v == null) return '<td style="color:var(--muted)">—</td>';
        const cls = min != null && Math.abs(v - min) < 0.001 ? ' class="winner"' : "";
        return '<td' + cls + '>' + fmt(v) + '</td>';
      }).join("");
      const vs = row.react != null && min != null && min > 0
        ? (row.react / min).toFixed(2) + "x faster"
        : "—";
      return "<tr><td>" + row.label + "</td>" + cells + "<td>" + vs + "</td></tr>";
    }).join("");

    const palette = {
      react: ["React 19", "var(--react)"],
      preact: ["Preact", "var(--preact)"],
      vdom: ["@graftdom VDOM", "var(--vdom)"],
      block: ["@graftdom Block", "var(--block)"],
      direct: ["Direct List", "var(--direct)"],
    };
    barsEl.innerHTML = rows.map((row) => {
      const vals = keys.map((k) => row[k]).filter((x) => x != null);
      const max = vals.length ? Math.max(...vals, 0.01) : 1;
      const items = keys.map((k) => {
        const v = row[k];
        if (v == null) return "";
        const [name, color] = palette[k];
        const pct = Math.max(2, (v / max) * 100).toFixed(1);
        return '<div class="bar-row"><span>' + name + '</span><div class="bar-track"><div class="bar-fill" style="width:' + pct + '%;background:' + color + '"></div></div><span style="text-align:right">' + fmt(v) + '</span></div>';
      }).join("");
      return '<div class="bar-group"><div class="bar-title">' + row.label + '</div>' + items + '</div>';
    }).join("");
  }

  runBtn.addEventListener("click", async () => {
    const N = Number(document.getElementById("row-count").value);
    const runs = Number(document.getElementById("run-count").value);
    const selected = BENCH_DEFS.filter((b) => {
      const cb = checksEl.querySelector('[data-bench="' + b.id + '"]');
      return cb && cb.checked;
    });
    if (!selected.length) return;

    runBtn.disabled = true;
    copyBtn.disabled = true;
    const runBench = makeRunners(N, runs);
    const results = [];
    for (let i = 0; i < selected.length; i += 1) {
      const b = selected[i];
      statusEl.textContent = "Running " + (i + 1) + "/" + selected.length + ": " + b.label + "...";
      await nextTick();
      const row = {
        id: b.id,
        label: b.label.replace("N", String(N)),
        react: runBench(b.id, "react"),
        preact: runBench(b.id, "preact"),
        vdom: runBench(b.id, "vdom"),
        block: runBench(b.id, "block"),
        direct: runBench(b.id, "direct"),
      };
      results.push(row);
      renderResults(results);
    }
    lastReport = { rows: N, runs, userAgent: navigator.userAgent, bundleSizesKb: SIZES, results };
    statusEl.textContent = "Done (" + results.length + " benchmarks, " + N + " rows, median of " + runs + ")";
    runBtn.disabled = false;
    copyBtn.disabled = false;
  });

  copyBtn.addEventListener("click", async () => {
    if (!lastReport) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(lastReport, null, 2));
      statusEl.textContent = "Copied JSON to clipboard.";
    } catch {
      statusEl.textContent = "Clipboard unavailable — see window.__LAST_BENCH__.";
      window.__LAST_BENCH__ = lastReport;
    }
  });

  clearBtn.addEventListener("click", () => {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:24px;">Click <strong>Run Benchmarks</strong> to execute all tests in your browser.</td></tr>';
    barsEl.innerHTML = "";
    statusEl.textContent = "Ready";
    copyBtn.disabled = true;
    lastReport = null;
  });
})();
</script>
</body>
</html>
`;

writeFileSync(OUT_FILE, html, "utf8");
console.log(
  `Generated ${OUT_FILE} (${(Buffer.byteLength(html, "utf8") / 1024).toFixed(1)} KB self-contained).`,
);
console.log(
  `Bundle sizes (gzip): React 19 ${JSON.parse(bundleSizes).reactKb} KB | Preact ${JSON.parse(bundleSizes).preactKb ?? "N/A"} KB | @graftdom ${JSON.parse(bundleSizes).engineKb} KB`,
);
