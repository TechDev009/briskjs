import { useState } from "react";
import { BROWSERS, NAME, RESULTS } from "./data.ts";

type Spread = { median: number; min: number; max: number };
type Engine = "chromium" | "firefox";

const ENGINES: { id: Engine; label: string }[] = [
  { id: "chromium", label: "Chromium" },
  { id: "firefox", label: "Firefox" },
];
const SHOWN = 6;

const ms = (n: number) => n.toFixed(n < 10 ? 2 : 1);
const range = (s: Spread) => `${ms(s.min)} to ${ms(s.max)} ms`;

function score(engine: Engine) {
  return BROWSERS.browsers[engine].ops
    .map(({ name, react, preact, briskjs }) => {
      const ours = briskjs.total;
      const theirs = react.total;
      const ratio = theirs.median / ours.median;
      // Only a gap with no overlap between the two ranges counts.
      const clear = ours.max < theirs.min || theirs.max < ours.min;
      return { name, ours, theirs, preact: preact.total, ratio, clear };
    })
    .sort((a, b) => b.ratio - a.ratio);
}

export function Performance() {
  const [engine, setEngine] = useState<Engine>("chromium");
  const [all, setAll] = useState(false);
  const scores = score(engine);
  const wins = scores.filter((s) => s.clear && s.ratio >= 1).length;
  const losses = scores.filter((s) => s.clear && s.ratio < 1).length;
  return (
    <section id="numbers" className="section wrap">
      <header className="section-head">
        <h2>
          Faster where it shows.{" "}
          <span className="dim">{losses ? `Slower in ${losses}.` : "Never clearly slower."}</span>
        </h2>
        <p>
          {scores.length} everyday operations in a real browser, script plus layout, against React
          19. {wins} are clearly faster, {losses} clearly slower, and{" "}
          {scores.length - wins - losses} are within noise.
        </p>
      </header>
      <div className="panel chart">
        <div className="chart-head">
          <fieldset className="segmented" aria-label="Browser">
            {ENGINES.map((e) => (
              <button
                type="button"
                key={e.id}
                aria-pressed={e.id === engine}
                onClick={() => setEngine(e.id)}
              >
                {e.label} {BROWSERS.browsers[e.id].version.split(".")[0]}
              </button>
            ))}
          </fieldset>
          <ul className="legend">
            <li className="is-ours">{NAME}</li>
            <li className="is-react">React 19</li>
            <li className="is-preact">Preact</li>
          </ul>
        </div>
        <ol className="ops">
          {(all ? scores : scores.slice(0, SHOWN)).map((s) => {
            const slowest = Math.max(s.ours.median, s.theirs.median, s.preact.median);
            const bars = [
              ["ours", NAME, s.ours],
              ["react", "React 19", s.theirs],
              ["preact", "Preact", s.preact],
            ] as const;
            const gap = s.ratio >= 1 ? s.ratio : 1 / s.ratio;
            return (
              <li key={s.name}>
                <div className="op-name">
                  <h3>{s.name}</h3>
                  <span className={s.clear ? "verdict is-clear" : "verdict"}>
                    {s.clear
                      ? `${gap.toFixed(gap < 2 ? 2 : 1)}× ${s.ratio >= 1 ? "faster" : "slower"}`
                      : "within noise"}
                  </span>
                </div>
                <div className="bars">
                  {bars.map(([id, label, spread]) => (
                    <div
                      key={id}
                      className={`bar-row is-${id}`}
                      title={`${label}: ${range(spread)}`}
                    >
                      <span className="bar-track">
                        <span style={{ transform: `scaleX(${spread.median / slowest})` }} />
                      </span>
                      <span className="bar-value">
                        <span className="sr-only">{label} </span>
                        {ms(spread.median)} ms
                      </span>
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
        <button type="button" className="more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${scores.length} operations`}
        </button>
      </div>
      <p className="note">
        {BROWSERS.machine}, headless, median of {BROWSERS.rounds} fresh pages, measured{" "}
        {BROWSERS.date} at load average {BROWSERS.load.min} to {BROWSERS.load.max}. Paint is not
        included. Reproduce with <code>node scripts/browser-bench.mjs 7</code>.
      </p>
      <Simulated />
    </section>
  );
}

const COLUMNS = [
  ["react", "React 19"],
  ["preact", "Preact"],
  ["briskjs", NAME],
  ["block", `${NAME} Block`],
] as const;

function Simulated() {
  return (
    <details className="disclosure">
      <summary>Script cost alone, in a simulated DOM, with the compiled Block API</summary>
      <p>
        <code>npm run bench</code>: 1,000 rows in happy-dom, median of {RESULTS.runs} runs, in
        milliseconds. No layout or paint. Block needs the compiled block API; aliasing alone gives
        you the {NAME} column.
      </p>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Operation</th>
              {COLUMNS.map(([key, label]) => (
                <th scope="col" key={key}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {RESULTS.node_dom.map((row) => {
              const cells = row as unknown as Record<string, Spread | undefined>;
              const best = Math.min(
                ...COLUMNS.map(([key]) => cells[key]?.median ?? Number.POSITIVE_INFINITY),
              );
              return (
                <tr key={row.name}>
                  <th scope="row">{row.name}</th>
                  {COLUMNS.map(([key]) => {
                    const cell = cells[key];
                    return (
                      <td key={key} className={cell?.median === best ? "best" : ""}>
                        {cell ? ms(cell.median) : "-"}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
