/**
 * One React component workload, run in headless Chromium and Firefox against React, Preact
 * (preact/compat) and BriskJS. Every lane gets a fresh page per round, in random order, and
 * must produce the same DOM. Writes site/browsers.json.
 *
 * Needs React and Preact at REACT_BASELINE_DIR, and Playwright at BRISKJS_PW_DIR.
 * Usage: node scripts/browser-bench.mjs [rounds]
 */
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { cpus, loadavg } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const PW_DIR = process.env["BRISKJS_PW_DIR"] ?? "/tmp/briskjs-playwright";
const ROUNDS = Number(process.argv[2] ?? 5);
const playwright = createRequire(join(PW_DIR, "package.json"))("playwright");

const WORKLOAD = `
const h = React.createElement;
const host = document.getElementById("app");
let nextId = 1;
const rows = (n) => Array.from({ length: n }, () => ({ id: nextId, label: "row " + nextId++ }));
const ids = (n) => Array.from({ length: n }, (_, i) => i);
const noop = () => {};

const Row = React.memo(({ row, selected }) =>
  h("tr", { className: selected ? "danger" : "" },
    h("td", null, row.id),
    h("td", null, h("a", { onClick: noop }, row.label)),
    h("td", null, h("a", { onClick: noop }, "x"))));

let set;
function Table() {
  const [state, setState] = React.useState({ data: [], selected: 0 });
  set = setState;
  return h("table", null, h("tbody", null,
    state.data.map((row) => h(Row, { key: row.id, row, selected: state.selected === row.id }))));
}

const leaves = [];
function Leaf({ i }) {
  const [n, setN] = React.useState(0);
  leaves[i] = setN;
  return h("li", null, i + ":" + n);
}
const Theme = React.createContext(0);
const Consumer = React.memo(() => h("li", null, "t" + React.useContext(Theme)));
function Effected({ i }) {
  React.useLayoutEffect(noop, []);
  React.useEffect(() => noop, []);
  return h("li", null, i);
}
const Item = React.memo(({ i }) => h("li", null, h("span", null, "item " + i)));
function Screen({ kind }) {
  const [v, setV] = React.useState(0);
  set = setV;
  if (kind === "leaf") return h("ul", null, ids(1000).map((i) => h(Leaf, { key: i, i })));
  if (kind === "context") return h(Theme.Provider, { value: v },
    h("ul", null, ids(1000).map((i) => h(Consumer, { key: i }))));
  if (kind === "effects") return h("ul", null, v ? ids(1000).map((i) => h(Effected, { key: i, i })) : null);
  if (kind === "toggle") return h("div", null, v % 2 ? h("ul", null, ids(1000).map((i) => h(Item, { key: i, i }))) : h("p", null, "off"));
  return h("div", null, h("input", { value: "q" + v, onChange: noop }), h("ul", null, ids(1000).map((i) => h(Item, { key: i, i }))));
}

let root;
const mount = (element) => {
  if (root) flushSync(() => root.unmount());
  nextId = 1;
  root = createRoot(host);
  flushSync(() => root.render(element));
};
const put = (data) => flushSync(() => set({ data, selected: 0 }));
const change = (make) => flushSync(() => set((s) => make(s)));
const data = (make) => change((s) => ({ ...s, data: make(s.data) }));
const table = (count) => () => { mount(h(Table)); if (count) put(rows(count)); };
const screen = (kind) => () => mount(h(Screen, { kind }));
const value = (v) => flushSync(() => set(v));

// [name, setup, operation]. Setup is not timed.
window.OPS = [
  ["create 1,000 rows", table(0), () => put(rows(1000))],
  ["replace 1,000 rows", table(1000), () => put(rows(1000))],
  ["update every 10th row", table(1000), () => data((d) => d.map((r, i) => (i % 10 ? r : { ...r, label: r.label + " !" })))],
  ["select row", table(1000), () => change((s) => ({ ...s, selected: s.data[5].id }))],
  ["swap 2 rows", table(1000), () => data((d) => { const n = d.slice(); [n[1], n[998]] = [n[998], n[1]]; return n; })],
  ["remove row", table(1000), () => data((d) => d.filter((_, i) => i !== 4))],
  ["reverse 1,000 rows", table(1000), () => data((d) => d.slice().reverse())],
  ["prepend 1,000 rows", table(1000), () => data((d) => rows(1000).concat(d))],
  ["append 1,000 rows", table(1000), () => data((d) => d.concat(rows(1000)))],
  ["create 10,000 rows", table(0), () => put(rows(10000))],
  ["clear 1,000 rows", table(1000), () => put([])],
  ["one leaf updates among 1,000", screen("leaf"), () => flushSync(() => leaves[500]((n) => n + 1))],
  ["context change, 1,000 consumers", screen("context"), () => value(1)],
  ["mount 1,000 with effects", screen("effects"), () => value(1)],
  ["show a 1,000-item subtree", screen("toggle"), () => value(1)],
  ["type in input above 1,000 memo items", screen("input"), () => value(1)],
];
window.host = host;
`;

// BriskJS's opt-in list API: not something an aliased React app runs.
const DIRECT = `
const host = document.getElementById("app");
let nextId = 1;
const rows = (n) => Array.from({ length: n }, () => ({ id: nextId, label: "row " + nextId++ }));
const make = createDomCompiledBlockListFactory(
  '<tr class=""><td> </td><td><a> </a></td><td><a>x</a></td></tr>',
  [{ kind: "attr", path: [], attrName: "className" }, { kind: "text", path: [0, 0] }, { kind: "text", path: [1, 0, 0] }],
  (r) => r.id,
  (r) => [r.cls || "", String(r.id), r.label],
);
let list, data;
const table = (count) => () => {
  host.textContent = "";
  nextId = 1;
  const body = host.appendChild(document.createElement("table")).appendChild(document.createElement("tbody"));
  list = make(body);
  data = count ? rows(count) : [];
  list.update(data);
};
const put = (next) => { data = next; list.update(data); };
window.OPS = [
  ["create 1,000 rows", table(0), () => put(rows(1000))],
  ["replace 1,000 rows", table(1000), () => put(rows(1000))],
  ["update every 10th row", table(1000), () => put(data.map((r, i) => (i % 10 ? r : { ...r, label: r.label + " !" })))],
  ["select row", table(1000), () => put(data.map((r, i) => (i === 5 ? { ...r, cls: "danger" } : r)))],
  ["swap 2 rows", table(1000), () => { const n = data.slice(); [n[1], n[998]] = [n[998], n[1]]; put(n); }],
  ["remove row", table(1000), () => put(data.filter((_, i) => i !== 4))],
  ["reverse 1,000 rows", table(1000), () => put(data.slice().reverse())],
  ["prepend 1,000 rows", table(1000), () => put(rows(1000).concat(data))],
  ["append 1,000 rows", table(1000), () => put(data.concat(rows(1000)))],
  ["create 10,000 rows", table(0), () => put(rows(10000))],
  ["clear 1,000 rows", table(1000), () => put([])],
];
window.host = host;
`;

const RUNNER = `
window.run = async () => {
  const out = {};
  const median = (v) => v.sort((a, b) => a - b)[v.length >> 1];
  for (const [name, setup, op] of window.OPS) {
    const script = [], total = [];
    let dom = "";
    for (let i = 0; i < 13; i += 1) {
      setup();
      host.offsetHeight;
      const start = performance.now();
      op();
      const mutated = performance.now();
      host.offsetHeight;
      const laidOut = performance.now();
      if (i >= 4) { script.push(mutated - start); total.push(laidOut - start); }
      if (i === 12) {
        const text = host.textContent;
        dom = [host.getElementsByTagName("*").length, text.length, text.slice(0, 60), text.slice(-60),
          host.getElementsByClassName("danger").length].join("|");
      }
    }
    out[name] = { script: median(script), total: median(total), dom };
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
};
`;

const src = (path) => join(ROOT, "packages", path);
const bundle = async (contents, resolveDir, alias = {}) => {
  const result = await build({
    stdin: { contents, resolveDir, loader: "js" },
    bundle: true,
    minify: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    define: { "process.env.NODE_ENV": '"production"' },
    alias,
    write: false,
  });
  return result.outputFiles[0].text;
};
const imports = (react, client, dom) => `
  import * as React from "${react}";
  import { createRoot } from "${client}";
  import { flushSync } from "${dom}";
`;
const engineAlias = Object.fromEntries(
  ["shared", "security", "core", "dom", "compat"].map((name) => [
    `@briskjs/${name}`,
    src(`${name}/src/index.ts`),
  ]),
);

const LANES = {
  react: await bundle(
    imports("react", "react-dom/client", "react-dom") + WORKLOAD + RUNNER,
    BASELINE,
  ),
  preact: await bundle(
    imports("preact/compat", "preact/compat/client", "preact/compat") + WORKLOAD + RUNNER,
    BASELINE,
  ),
  briskjs: await bundle(
    imports(src("compat/src/index.ts"), src("dom/src/client.ts"), src("dom/src/client.ts")) +
      WORKLOAD +
      RUNNER,
    ROOT,
    engineAlias,
  ),
  direct: await bundle(
    `import { createDomCompiledBlockListFactory } from "${src("dom/src/index.ts")}";${DIRECT}${RUNNER}`,
    ROOT,
    engineAlias,
  ),
};

// Cross-origin isolation gives both browsers their finest performance.now().
const server = createServer((request, response) => {
  const [, requested, file] = request.url.split("/");
  const lane = Object.keys(LANES).find((name) => name === requested);
  if (lane === undefined) {
    response.writeHead(404).end();
    return;
  }
  response.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  response.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  if (file === "lane.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(LANES[lane]);
  } else {
    response.setHeader("Content-Type", "text/html");
    response.end(
      `<!doctype html><meta charset="utf-8"><div id="app"></div><script src="/${lane}/lane.js"></script>`,
    );
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${server.address().port}`;

const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];
const spread = (values) => ({
  median: median(values),
  min: Math.min(...values),
  max: Math.max(...values),
});
const report = {
  date: new Date().toISOString().slice(0, 10),
  machine: `${cpus()[0].model}, ${cpus().length} cores`,
  rounds: ROUNDS,
  browsers: {},
};
const loads = [];
let failed = false;

for (const name of ["chromium", "firefox"]) {
  const browser = await playwright[name].launch({ headless: true });
  const samples = {};
  const doms = {};
  for (let round = 0; round < ROUNDS; round += 1) {
    loads.push(loadavg()[0]);
    for (const lane of Object.keys(LANES).sort(() => Math.random() - 0.5)) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${origin}/${lane}/`);
      const result = await page.evaluate(() => window.run());
      if (errors.length > 0) throw new Error(`${name}/${lane}: ${errors[0]}`);
      for (const [op, { script, total, dom }] of Object.entries(result)) {
        // The direct list builds its own markup, so only the React lanes are compared.
        if (lane !== "direct") {
          doms[op] ??= dom;
          if (doms[op] !== dom) {
            failed = true;
            console.error(`DOM differs: ${name} ${lane} "${op}"\n  ${doms[op]}\n  ${dom}`);
          }
        }
        samples[op] ??= {};
        samples[op][lane] ??= { script: [], total: [] };
        samples[op][lane].script.push(script);
        samples[op][lane].total.push(total);
      }
      await context.close();
    }
    console.log(`${name} round ${round + 1}/${ROUNDS}, load ${loadavg()[0].toFixed(1)}`);
  }
  report.browsers[name] = {
    version: browser.version(),
    ops: Object.entries(samples).map(([op, lanes]) => ({
      name: op,
      ...Object.fromEntries(
        Object.entries(lanes).map(([lane, v]) => [
          lane,
          { total: spread(v.total), script: spread(v.script) },
        ]),
      ),
    })),
  };
  await browser.close();
}
server.close();
report.load = { min: Math.round(Math.min(...loads)), max: Math.round(Math.max(...loads)) };
report.sameDom = !failed;
writeFileSync(join(ROOT, "site/browsers.json"), `${JSON.stringify(report, null, 2)}\n`);

for (const [name, { version, ops }] of Object.entries(report.browsers)) {
  console.log(`\n${name} ${version}: ms with layout (script only)`);
  console.table(
    Object.fromEntries(
      ops.map((op) => [
        op.name,
        Object.fromEntries(
          Object.keys(LANES).map((lane) => [
            lane,
            op[lane]
              ? `${op[lane].total.median.toFixed(2)} (${op[lane].script.median.toFixed(3)})`
              : "-",
          ]),
        ),
      ]),
    ),
  );
}
process.exit(failed ? 1 : 0);
