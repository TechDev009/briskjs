import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
// Block API lives on the full barrel only.
import { createCompiledBlockVNode, createElement } from "../packages/core/src/index.ts";
import { createDomCompiledBlockFactory } from "../packages/dom/src/index.ts";
import { NAME } from "./data.ts";

interface Row {
  id: number;
  label: string;
}

// biome-ignore lint/suspicious/noExplicitAny: the two runtimes have unrelated element types.
type Any = any;

interface Lane {
  mount(container: Element): { render(rows: Row[]): void; unmount(): void };
}

declare global {
  interface Window {
    ReactBaseline?: { createElement: Any; createRoot: Any; flushSync: Any; version: string };
  }
}

function vdomTable(h: Any, rows: Row[]): Any {
  return h(
    "table",
    null,
    h(
      "tbody",
      null,
      rows.map((r) =>
        h("tr", { key: r.id }, h("td", null, r.id), h("td", null, h("a", null, r.label))),
      ),
    ),
  );
}

const RowBlock = createDomCompiledBlockFactory("<tr><td> </td><td><a> </a></td></tr>", [
  { kind: "text", path: [0, 0] },
  { kind: "text", path: [1, 0, 0] },
]);

function blockTable(rows: Row[]): Any {
  return createElement(
    "table",
    null,
    createElement(
      "tbody",
      null,
      rows.map((r) => createCompiledBlockVNode(RowBlock, [String(r.id), r.label], r.id)),
    ),
  );
}

function lane(create: Any, flush: Any, view: (rows: Row[]) => Any): Lane {
  return {
    mount(container) {
      const root = create(container);
      return {
        render: (rows) => flush(() => root.render(view(rows))),
        unmount: () => flush(() => root.unmount()),
      };
    },
  };
}

const OPS = ["Create 1,000 rows", "Update every 10th", "Swap 2 rows", "Clear"] as const;
const LANES = [
  { id: "react", name: "React 19", note: "the baseline" },
  { id: "vdom", name: NAME, note: "drop-in alias, no code changes" },
  { id: "block", name: `${NAME} Block`, note: "opt-in compiled rows" },
];

const ROWS: Row[] = Array.from({ length: 1000 }, (_, i) => ({ id: i + 1, label: `Item ${i + 1}` }));
const RUNS = 7;
// Browsers coarsen performance.now(), so each sample times a batch and divides.
const BATCH = 6;

function median(values: number[]): number {
  return [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

function sample(before: () => void, run: () => void, batch: number): number {
  const times: number[] = [];
  for (let i = 0; i < RUNS; i += 1) {
    before();
    const start = performance.now();
    for (let j = 0; j < batch; j += 1) run();
    times.push((performance.now() - start) / batch);
  }
  return median(times);
}

function measure(target: Lane, container: Element): number[] {
  const app = target.mount(container);
  const create = sample(
    () => app.render([]),
    () => app.render(ROWS),
    1,
  );

  let tick = 0;
  const update = sample(
    () => {},
    () => {
      tick += 1;
      app.render(ROWS.map((r, i) => (i % 10 ? r : { ...r, label: `${r.label} · ${tick}` })));
    },
    BATCH,
  );

  const swapped = [...ROWS];
  [swapped[1], swapped[998]] = [swapped[998] as Row, swapped[1] as Row];
  app.render(ROWS);
  let flip = false;
  const swap = sample(
    () => {},
    () => {
      flip = !flip;
      app.render(flip ? swapped : ROWS);
    },
    BATCH,
  );

  const clear = sample(
    () => app.render(ROWS),
    () => app.render([]),
    1,
  );

  // Leave the rows on screen as proof that the work happened.
  app.render(ROWS);
  return [create, update, swap, clear];
}

function loadReact(): Promise<NonNullable<Window["ReactBaseline"]>> {
  return new Promise((resolve, reject) => {
    if (window.ReactBaseline) return resolve(window.ReactBaseline);
    const script = document.createElement("script");
    script.src = "react19.js";
    script.onload = () =>
      window.ReactBaseline ? resolve(window.ReactBaseline) : reject(new Error("empty bundle"));
    script.onerror = () => reject(new Error("react19.js did not load"));
    document.head.append(script);
  });
}

// The slowest bar of each row takes this long; every bar grows at the same speed.
const REPLAY_MS = 1600;
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 60));
const ms = (n: number) => (n < 0.1 ? "<0.1" : n.toFixed(n < 10 ? 2 : 1));

export function Race() {
  const [results, setResults] = useState<Record<string, number[]>>({});
  const [running, setRunning] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [stages] = useState<Record<string, HTMLDivElement | null>>(() => ({}));

  async function run() {
    setError("");
    setResults({});
    setRunning("load");
    try {
      const R = await loadReact();
      const lanes: Record<string, Lane> = {
        react: lane(R.createRoot, R.flushSync, (rows) => vdomTable(R.createElement, rows)),
        vdom: lane(createRoot, flushSync, (rows) => vdomTable(createElement, rows)),
        block: lane(createRoot, flushSync, blockTable),
      };
      setRunning("measure");
      // Random order, and one discarded pass each: the page has already warmed up its own
      // runtime, so React would otherwise be timed cold.
      const order = [...LANES].sort(() => Math.random() - 0.5);
      const timed: Record<string, number[]> = {};
      for (const pass of ["warm-up", "timed"]) {
        for (const { id } of order) {
          await nextFrame();
          const stage = stages[id];
          const target = lanes[id];
          if (!stage || !target) continue;
          const container = document.createElement("div");
          stage.replaceChildren(container);
          const times = measure(target, container);
          if (pass === "timed") timed[id] = times;
        }
      }
      // All lanes at once: revealing them as they are measured reads as a finishing order.
      await nextFrame();
      setResults(timed);
    } catch (cause) {
      setError(`The race stopped: ${(cause as Error).message}. Reload and run it again.`);
    }
    setRunning(null);
  }

  const worst = OPS.map((_, i) => Math.max(0.1, ...Object.values(results).map((r) => r[i] ?? 0)));

  return (
    <div className="race" id="race" data-busy={running !== null}>
      <div className="race-head">
        <div>
          <h2>Now race them on your machine</h2>
          <p>
            Same 1,000 rows, same operations, your CPU. All three are timed first, median of {RUNS},
            then replayed slowed down: the bar that stops first is the fastest. It skips layout and
            paint and uses simpler rows than the chart above, so its gaps are wider.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={run} disabled={running !== null}>
          {running ? "Racing…" : Object.keys(results).length ? "Run again" : "Run the race"}
        </button>
      </div>
      {error ? <p className="race-error">{error}</p> : null}
      <div className="lanes">
        {LANES.map((l) => (
          <section key={l.id} className={`lane lane-${l.id}`}>
            <h3>{l.name}</h3>
            <p className="lane-note">{l.note}</p>
            <dl>
              {OPS.map((op, i) => {
                const value = results[l.id]?.[i];
                const share = value === undefined ? 0 : Math.max(0.01, value / (worst[i] ?? 1));
                const replay = `${Math.round(share * REPLAY_MS)}ms`;
                return (
                  <div key={op} className="meter">
                    <dt>{op}</dt>
                    {/* The time appears as its bar stops. */}
                    <dd
                      style={{
                        opacity: value === undefined ? 0.4 : 1,
                        transitionDelay: replay,
                      }}
                    >
                      {value === undefined ? "–" : `${ms(value)} ms`}
                    </dd>
                    <span
                      className="meter-bar"
                      style={{ transform: `scaleX(${share})`, transitionDuration: replay }}
                    />
                  </div>
                );
              })}
            </dl>
            <div
              className="stage"
              aria-hidden="true"
              ref={(node: HTMLDivElement | null) => {
                stages[l.id] = node;
              }}
            />
          </section>
        ))}
      </div>
    </div>
  );
}
