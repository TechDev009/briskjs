// Runs the benchmarks several times and writes site/results.json, the only source of the site's timings.
// Usage: node site/measure.mjs [runs]
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SITE, "..");
const RUNS = Number(process.argv[2] ?? 7);
const run = (script) =>
  execFileSync("node", [script], { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 24 });

/** console.table rows as cells, quotes and padding removed. */
const rows = (out) =>
  out
    .split("\n")
    .filter((line) => line.startsWith("│"))
    .map((line) =>
      line
        .split("│")
        .slice(1, -1)
        .map((cell) => cell.trim().replace(/^'|'$/g, "")),
    );

const samples = { node: {}, browser: {} };
const loads = [];
const leaks = [];
const add = (group, name, column, text) => {
  const value = Number.parseFloat(text);
  if (Number.isNaN(value)) return;
  group[name] ??= {};
  group[name][column] ??= [];
  group[name][column].push(value);
};

for (let i = 0; i < RUNS; i += 1) {
  loads.push(loadavg()[0]);
  for (const [index, name, react, preact, vdom, block, , list] of rows(run("scripts/bench.mjs"))) {
    if (!/^[1-5]$/.test(index)) continue;
    const cells = { react, preact, graftdom: vdom, block, list };
    for (const [column, text] of Object.entries(cells)) add(samples.node, name, column, text);
  }
  loads.push(loadavg()[0]);
  const browser = run("scripts/browser-leak-speed.mjs");
  leaks.push(JSON.parse(browser.match(/cycles: (\{.*\})/)[1]));
  for (const [name, graftdom, react] of rows(browser)) {
    add(samples.browser, name, "graftdom", graftdom);
    add(samples.browser, name, "react", react);
  }
  console.log(`run ${i + 1}/${RUNS}, load ${loadavg()[0].toFixed(1)}`);
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const summarise = (group) =>
  Object.entries(group).map(([name, columns]) => ({
    name,
    ...Object.fromEntries(
      Object.entries(columns).map(([column, values]) => [
        column,
        { median: median(values), min: Math.min(...values), max: Math.max(...values) },
      ]),
    ),
  }));

writeFileSync(
  join(SITE, "results.json"),
  `${JSON.stringify(
    {
      date: new Date().toISOString().slice(0, 10),
      machine: `${cpus()[0].model}, ${cpus().length} cores`,
      node: process.version,
      runs: RUNS,
      load: { min: Math.round(Math.min(...loads)), max: Math.round(Math.max(...loads)) },
      heapGrowthBytes: Math.max(...leaks.map((l) => l.heapBytes)),
      browser: summarise(samples.browser),
      node_dom: summarise(samples.node),
    },
    null,
    2,
  )}\n`,
);
