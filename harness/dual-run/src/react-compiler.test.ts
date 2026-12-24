// @vitest-environment happy-dom
/**
 * Real Vite builds of what two compilers emit: React Compiler's output (hand-written here in its
 * shape) through our plugin's aliases, and our own `compileAllFastPaths` output.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileAllFastPaths, createVitePlugin } from "@graftdom/compiler";
import { type PluginOption, build } from "vite";
import { afterAll, describe, expect, it } from "vitest";

// Inside the repo, so that `@graftdom/*` resolves through each package's real exports.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
mkdirSync(join(ROOT, ".cache"), { recursive: true });
const dir = mkdtempSync(join(ROOT, ".cache/react-compiler-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Builds `source` as an IIFE and returns what its `run` export produces. */
async function run(source: string, plugins: PluginOption[], jsxImportSource: string) {
  writeFileSync(join(dir, "app.jsx"), source);
  const output = await build({
    configFile: false,
    root: dir,
    logLevel: "silent",
    plugins,
    esbuild: { jsx: "automatic", jsxImportSource },
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      minify: false,
      lib: { entry: join(dir, "app.jsx"), formats: ["iife"], name: "App" },
    },
  });
  const [bundle] = Array.isArray(output) ? output : [output];
  const code = (bundle as { output: { code: string }[] }).output[0]?.code;
  return (new Function(`${code}\nreturn App;`)() as { run(): unknown }).run();
}

const MEMOIZED = `
import { useState } from "react";
import { c as _c } from "react/compiler-runtime";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

const seen = [];
let api;

function useDoubled(n) {
  const $ = _c(2);
  let t0;
  if ($[0] !== n) {
    t0 = { value: n * 2 };
    $[0] = n;
    $[1] = t0;
  } else {
    t0 = $[1];
  }
  return t0;
}

function App() {
  const $ = _c(1);
  const [count, setCount] = useState(1);
  const [, setTick] = useState(0);
  let stable;
  if ($[0] === Symbol.for("react.memo_cache_sentinel")) {
    stable = {};
    $[0] = stable;
  } else {
    stable = $[0];
  }
  const doubled = useDoubled(count);
  seen.push([stable, doubled]);
  api = { count: () => setCount((n) => n + 1), tick: () => setTick((n) => n + 1) };
  return <p>{doubled.value}</p>;
}

export function run() {
  const server = renderToString(<App />);
  seen.length = 0;
  const container = document.createElement("div");
  const root = createRoot(container);
  const text = [];
  flushSync(() => root.render(<App />));
  text.push(container.textContent);
  flushSync(() => api.tick());
  text.push(container.textContent);
  flushSync(() => api.count());
  text.push(container.textContent);
  root.unmount();
  const [first, ticked, counted] = seen;
  return {
    server,
    text,
    stableKept: first[0] === ticked[0] && ticked[0] === counted[0],
    memoKept: first[1] === ticked[1],
    memoRecomputed: ticked[1] !== counted[1],
  };
}
`;

const LIST = `
import { createRoot } from "@graftdom/dom/client";
import { flushSync } from "@graftdom/dom";

export function Table({ rows }) {
  return <table><tbody>{rows.map((r) => <tr key={r.id}><td>{r.label}</td></tr>)}</tbody></table>;
}

export function run() {
  const container = document.createElement("div");
  const root = createRoot(container);
  const show = (rows) => {
    flushSync(() => root.render(<Table rows={rows} />));
    return [...container.querySelectorAll("td")].map((td) => td.textContent).join();
  };
  const out = [
    show([{ id: 1, label: "a" }, { id: 2, label: "b" }]),
    show([{ id: 2, label: "b" }, { id: 1, label: "c" }, { id: 3, label: "d" }]),
    show([]),
  ];
  root.unmount();
  return out;
}
`;

describe("compiled components in a real Vite build", () => {
  it("runs React Compiler output through the plugin's aliases", async () => {
    expect(await run(MEMOIZED, [createVitePlugin()], "react")).toEqual({
      server: "<p>2</p>",
      text: ["2", "2", "4"],
      stableKept: true,
      memoKept: true,
      memoRecomputed: true,
    });
  }, 60_000);

  it("renders a keyed list compiled by compileAllFastPaths", async () => {
    const { code, blocks } = compileAllFastPaths(LIST, {
      filename: "src/Table.jsx",
      dev: false,
      optimizeNodeModules: false,
      trustPrimitiveSlots: true,
    });
    expect(blocks.length).toBeGreaterThan(0);
    expect(await run(code, [], "@graftdom/core")).toEqual(["a,b", "b,c,d", ""]);
  }, 60_000);
});
