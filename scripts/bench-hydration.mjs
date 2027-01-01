/**
 * In headless Chromium: the longest time input is blocked while hydrating 20,000 rows, against
 * stock React (REACT_BASELINE_DIR). Median of 5, at full speed and with the CPU slowed 4x.
 * Also checks that a sliced hydration behaves: exits non-zero if it does not.
 *
 * BRISKJS_BROWSER=firefox|webkit runs both in that engine, without the slowed CPU, through the
 * Playwright installed at BRISKJS_PW_DIR.
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { withPage } from "./lib/chromium.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const ROWS = 20_000;
const RUNS = 5;

if (!existsSync(join(BASELINE, "node_modules/react-dom"))) {
  console.error(`React 19 baseline missing. Run: npm install --prefix ${BASELINE} react react-dom`);
  process.exit(1);
}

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
              `@briskjs/${name}`,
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
  import { hydrateRoot } from "./packages/dom/src/client.ts";
  import { renderToString } from "./packages/dom/src/server.ts";
  window.__ENGINE__ = { React, hydrateRoot, renderToString };
`,
  ROOT,
);
const stock = await bundle(
  `
  import * as React from "react";
  import { hydrateRoot } from "react-dom/client";
  import { renderToString } from "react-dom/server";
  window.__STOCK__ = { React, hydrateRoot, renderToString };
`,
  BASELINE,
);

const BROWSER = process.env["BRISKJS_BROWSER"] ?? "chromium";

async function inBrowser(use) {
  if (BROWSER === "chromium") return withPage(use);
  const dir = process.env["BRISKJS_PW_DIR"] ?? "/tmp/briskjs-playwright";
  const playwright = createRequire(join(dir, "package.json"))("playwright-core");
  const browser = await playwright[BROWSER].launch({ headless: true });
  try {
    const page = await browser.newPage();
    return await use({ evaluate: (expression) => page.evaluate(expression) });
  } finally {
    await browser.close();
  }
}

const BENCH = `
window.__bench = async (name, shape) => {
  const { React, hydrateRoot, renderToString } = window[name];
  const h = React.createElement;
  let done;
  const finished = new Promise((resolve) => { done = resolve; });
  const click = () => {};
  function Row({ id, tag }) {
    React.useLayoutEffect(() => { if (id === ${ROWS} - 1) done(); }, []);
    return tag === "tr"
      ? h("tr", { onClick: click }, h("td", null, id))
      : h("li", { onClick: click }, id);
  }
  const ids = Array.from({ length: ${ROWS} }, (_, i) => i);
  const rows = (list, tag) => list.map((id) => h(Row, { key: id, id, tag }));
  const boundary = (child, key) => h(React.Suspense, { key, fallback: null }, child);
  const shapes = {
    "rows in <Suspense>": () => h("ul", null, boundary(rows(ids, "li"))),
    "<tbody> in <Suspense>": () => boundary(h("table", null, h("tbody", null, rows(ids, "tr")))),
    "20 boundaries": () =>
      h("ul", null, Array.from({ length: 20 }, (_, i) =>
        boundary(rows(ids.slice(i * 1000, (i + 1) * 1000), "li"), i))),
  };
  const host = document.createElement("div");
  host.innerHTML = renderToString(shapes[shape]());
  document.body.appendChild(host);
  host.offsetHeight;
  await new Promise((resolve) => setTimeout(resolve, 100));

  const channel = new MessageChannel();
  let last = performance.now();
  let worst = 0;
  let running = true;
  const tick = () => {
    const now = performance.now();
    worst = Math.max(worst, now - last);
    last = now;
  };
  channel.port1.onmessage = () => {
    tick();
    if (running) channel.port2.postMessage(null);
  };
  channel.port2.postMessage(null);
  const start = performance.now();
  const root = hydrateRoot(host, shapes[shape]());
  await finished;
  tick();
  running = false;
  const total = performance.now() - start;
  root.unmount();
  host.remove();
  return { worst, total };
};`;

/** Clicks at the first pause, then looks at what the click and the commit saw. */
const CHECK = `
window.__check = async () => {
  const { React, hydrateRoot, renderToString } = window.__ENGINE__;
  const h = React.createElement;
  let clicks = 0, effects = 0, atClick = -1, rendered = 0, client = false;
  function Row({ id }) {
    React.useLayoutEffect(() => { effects += 1; }, []);
    if (client) {
      if (rendered === 0) queueMicrotask(() => { atClick = rendered; host.querySelector("li").click(); });
      rendered += 1;
      const end = performance.now() + 0.1;
      while (performance.now() < end);
    }
    return h("li", { onClick: () => { clicks += 1; } }, id);
  }
  const app = () => h(React.Suspense, { fallback: null },
    h("div", null,
      h("ul", null, Array.from({ length: 500 }, (_, id) => h(Row, { key: id, id }))),
      h("select", { defaultValue: "7" },
        Array.from({ length: 20 }, (_, i) => h("option", { key: i, value: String(i) }, i)))));
  const host = document.createElement("div");
  host.innerHTML = renderToString(app());
  document.body.appendChild(host);
  const before = [...host.querySelectorAll("*")];
  const errors = [];
  client = true;
  const root = hydrateRoot(host, app(), { onRecoverableError: (e) => errors.push(String(e)) });
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const after = [...host.querySelectorAll("*")];
  const result = {
    pausedPartWay: atClick > 0 && atClick < 500,
    clickedOnce: clicks === 1,
    effectsOnce: effects === 500,
    sameNodes: after.length === before.length && after.every((n, i) => n === before[i]),
    selectValue: host.querySelector("select").value === "7",
    noErrors: errors.length === 0,
  };
  root.unmount();
  host.remove();
  return result;
};`;

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const table = [];
let check;
await inBrowser(async (page) => {
  await page.evaluate(`${engine}\n${stock}\n${BENCH}\n${CHECK}`);
  check = await page.evaluate("window.__check()");
  for (const rate of page.send ? [1, 4] : [1]) {
    await page.send?.("Emulation.setCPUThrottlingRate", { rate });
    for (const shape of ["rows in <Suspense>", "<tbody> in <Suspense>", "20 boundaries"]) {
      const row = { shape, cpu: `${rate}x` };
      for (const [label, name] of [
        ["BriskJS", "__ENGINE__"],
        ["React", "__STOCK__"],
      ]) {
        const runs = [];
        for (let i = 0; i < RUNS; i += 1) {
          await page.send?.("HeapProfiler.collectGarbage");
          runs.push(await page.evaluate(`window.__bench("${name}", ${JSON.stringify(shape)})`));
        }
        row[`${label} blocked ms`] = Math.round(median(runs.map((run) => run.worst)));
        row[`${label} total ms`] = Math.round(median(runs.map((run) => run.total)));
      }
      table.push(row);
    }
  }
});
console.table(table);
console.log(`${BROWSER}: ${JSON.stringify(check)}`);
if (!Object.values(check).every(Boolean)) process.exit(1);
