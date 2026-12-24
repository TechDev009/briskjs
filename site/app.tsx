import { useState } from "react";
import { BROWSERS, CONFIGS, LIBRARIES, NAME, RESULTS, SIZE, SOURCE } from "./data.ts";
import { Race } from "./race.tsx";

type Spread = { median: number; min: number; max: number };

const ms = (n: number) => n.toFixed(n < 10 ? 2 : 1);
const range = (s: Spread) => `${ms(s.min)} to ${ms(s.max)} ms`;

const ENGINES = [
  { id: "chromium", label: "Chromium" },
  { id: "firefox", label: "Firefox" },
] as const;

function score(engine: (typeof ENGINES)[number]["id"]) {
  return BROWSERS.browsers[engine].ops
    .map(({ name, react, preact, graftdom }) => {
      const ours = graftdom.total;
      const theirs = react.total;
      // Doublings, so that twice as fast and twice as slow mirror each other.
      const doublings = Math.log2(theirs.median / ours.median);
      const clear = ours.max < theirs.min || theirs.max < ours.min;
      return {
        name,
        ours,
        theirs,
        preact: preact.total,
        doublings,
        clear,
        faster: doublings >= 0,
      };
    })
    .sort((a, b) => b.doublings - a.doublings);
}

const SIZES = [
  { label: "React 19", kb: SIZE.react, tone: "weight-react" },
  { label: NAME, kb: SIZE.ours, tone: "weight-ours" },
  { label: "Preact", kb: SIZE.preact, tone: "weight-react" },
];

function Copy({ text }: { text: string }) {
  const [label, setLabel] = useState("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setLabel("Copied");
    } catch {
      setLabel("Select and copy");
    }
    setTimeout(() => setLabel("Copy"), 1600);
  }
  return (
    <button type="button" className="copy" onClick={copy}>
      {label}
    </button>
  );
}

function Scoreboard() {
  const [engine, setEngine] = useState<(typeof ENGINES)[number]["id"]>("chromium");
  const scores = score(engine);
  const widest = Math.max(...scores.map((s) => Math.abs(s.doublings)));
  const wins = scores.filter((s) => s.clear && s.faster).length;
  const losses = scores.filter((s) => s.clear && !s.faster).length;
  return (
    <section id="numbers">
      <h2>
        {wins} clearly faster, {losses} clearly slower, {scores.length - wins - losses} too close to
        call
      </h2>
      <p>
        {scores.length} React operations against React 19, script and layout, median of{" "}
        {BROWSERS.rounds} fresh pages. Every library had to produce the same DOM. A bar is solid
        only when the two ranges do not overlap; a hollow bar is noise.
      </p>
      <fieldset className="filters" aria-label="Browser">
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
      <ul className="legend" aria-hidden="true">
        <li className="slower">{NAME} slower</li>
        <li className="faster">{NAME} faster</li>
      </ul>
      <div className="table-wrap">
        <table className="scores">
          <thead>
            <tr>
              <th scope="col">Operation</th>
              <th scope="col" className="plot">
                Against React 19
              </th>
              <th scope="col">{NAME}</th>
              <th scope="col">React 19</th>
              <th scope="col">Preact</th>
            </tr>
          </thead>
          <tbody>
            {scores.map((s) => (
              <tr key={s.name}>
                <th scope="row">{s.name}</th>
                <td className="plot">
                  <span className="track" aria-hidden="true">
                    <span
                      className={`bar ${s.faster ? "faster" : "slower"}${s.clear ? "" : " hollow"}`}
                      style={{ width: `${(Math.abs(s.doublings) / widest) * 50}%` }}
                    />
                  </span>
                  <span className="verdict">
                    {(2 ** Math.abs(s.doublings)).toFixed(2)}× {s.faster ? "faster" : "slower"}
                    {s.clear ? "" : " (noise)"}
                  </span>
                </td>
                <td title={range(s.ours)}>{ms(s.ours.median)} ms</td>
                <td title={range(s.theirs)}>{ms(s.theirs.median)} ms</td>
                <td title={range(s.preact)}>{ms(s.preact.median)} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine">
        {BROWSERS.machine}, headless, measured {BROWSERS.date} at load average {BROWSERS.load.min}{" "}
        to {BROWSERS.load.max}. Paint is not included. Hover a time for its range. Reproduce with{" "}
        <code>node scripts/browser-bench.mjs 7</code>.
      </p>
    </section>
  );
}

const COLUMNS = [
  ["react", "React 19"],
  ["preact", "Preact"],
  ["graftdom", NAME],
  ["block", `${NAME} Block`],
] as const;

function Simulated() {
  return (
    <section id="node">
      <h2>Simulated DOM, Preact included</h2>
      <p>
        <code>npm run bench</code>: 1,000 rows in happy-dom, median of {RESULTS.runs} runs, in
        milliseconds. It isolates script cost and says nothing about layout or paint.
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
                      <td
                        key={key}
                        className={cell?.median === best ? "best" : undefined}
                        title={cell ? range(cell) : undefined}
                      >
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
      <p className="fine">
        Block needs the compiled block API. Aliasing alone gives you the {NAME} column.
      </p>
    </section>
  );
}

function Setup() {
  const [active, setActive] = useState("vite");
  const config = CONFIGS.find((c) => c.id === active) ?? CONFIGS[0];
  if (!config) return null;
  return (
    <section id="switch" className="split">
      <div>
        <h2>Change the aliases. Keep the app.</h2>
        <p>
          Imports of <code>react</code> and <code>react-dom</code> resolve to {NAME} at build time.
          The packages are not on npm yet, so for now you build from source.
        </p>
        <div className="install">
          <pre>
            <code>{SOURCE}</code>
          </pre>
          <Copy text={SOURCE} />
        </div>
      </div>
      <div className="code">
        <div className="code-bar">
          <fieldset aria-label="Build tool">
            {CONFIGS.map((c) => (
              <button
                type="button"
                key={c.id}
                aria-pressed={c.id === active}
                onClick={() => setActive(c.id)}
              >
                {c.label}
              </button>
            ))}
          </fieldset>
          <Copy text={config.code} />
        </div>
        <p className="code-file">{config.file}</p>
        <pre>
          <code>{config.code}</code>
        </pre>
      </div>
    </section>
  );
}

function Ecosystem() {
  const [filter, setFilter] = useState("All");
  const groups = Object.keys(LIBRARIES);
  const shown = filter === "All" ? Object.values(LIBRARIES).flat() : (LIBRARIES[filter] ?? []);
  return (
    <section id="ecosystem">
      <h2>22 npm libraries, unpatched</h2>
      <p>One interactive flow each in headless Chromium, with no page errors.</p>
      <fieldset className="filters" aria-label="Filter libraries">
        {["All", ...groups].map((g) => (
          <button type="button" key={g} aria-pressed={g === filter} onClick={() => setFilter(g)}>
            {g}
          </button>
        ))}
      </fieldset>
      <ul className="libs">
        {shown.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
    </section>
  );
}

export function App() {
  return (
    <>
      <header className="top">
        <a className="mark" href="#main">
          {NAME.toLowerCase()}
        </a>
        <nav aria-label="Primary">
          <a href="#numbers">Numbers</a>
          <a href="#race">Race</a>
          <a href="#switch">Switch</a>
          <a href="#limits">Limits</a>
        </nav>
      </header>

      <main id="main">
        <section className="hero">
          <h1>
            Keep your React code.
            <br />
            <span>Swap the engine.</span>
          </h1>
          <div className="hero-side">
            <p>
              {NAME} is a drop-in runtime for React 18 and 19 apps. Its gzipped client is{" "}
              {(SIZE.react / SIZE.ours).toFixed(1)}× smaller than React 19.
            </p>
            <p>Pre-release. This page is a React app running on it.</p>
            <a className="btn" href="#numbers">
              See the numbers
            </a>
          </div>
          <dl className="weights">
            {SIZES.map((s) => (
              <div key={s.label} className="size">
                <dt>{s.label}</dt>
                <dd>
                  <span
                    className={`weight ${s.tone}`}
                    style={{
                      width: `${(s.kb / SIZE.react) * 100}%`,
                      animationDuration: `${Math.round((s.kb / SIZE.react) * 1600)}ms`,
                    }}
                  />
                  {s.kb} KB
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <Scoreboard />
        <Race />
        <Simulated />
        <Setup />
        <Ecosystem />

        <section id="security" className="split">
          <h2>URL and HTML sinks are guarded in the runtime</h2>
          <ul className="facts">
            <li>
              <code>javascript:</code> URLs are neutralised on client render and on hydration.
            </li>
            <li>
              <code>&lt;style&gt;</code> content is written as text, never parsed as HTML.
            </li>
            <li>
              <code>dangerouslySetInnerHTML</code> is raw by default, as in React. Set{" "}
              <code>allowRawHtml: false</code> to reject it, or pass a{" "}
              <code>trustedHtmlSanitizer</code>.
            </li>
          </ul>
        </section>

        <section id="limits" className="split">
          <h2>What does not match React yet</h2>
          <div>
            <p>
              On React's own <code>react-dom</code> tests, 765 pass and 33 fail. Every remaining
              failure is triaged in <code>CONFORMANCE.md</code>.
            </p>
            <ul className="facts">
              <li>Development warnings are not emitted.</li>
              <li>Hydration does not yield in the middle of a render.</li>
              <li>
                The legacy <code>findDOMNode</code> API is not provided.
              </li>
            </ul>
          </div>
        </section>
      </main>

      <footer>
        <p className="mark">{NAME.toLowerCase()}</p>
        <p>MIT licensed. Version 0.0.1: run your own test suite before you ship it.</p>
      </footer>
    </>
  );
}
