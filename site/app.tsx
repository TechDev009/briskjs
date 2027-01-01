import { useState } from "react";
import { Footer, Header } from "./chrome.tsx";
import { Code, Copy } from "./code.tsx";
import { CONFIGS, NAME, REPO, SIZE, SOURCE } from "./data.ts";
import { Hero } from "./hero.tsx";
import { Badges, LIBRARY_RESULTS, Pair, identical } from "./pair.tsx";
import { Performance } from "./perf.tsx";
import { Race } from "./race.tsx";
import { totals } from "./tests.json";

function Stats() {
  const same = LIBRARY_RESULTS.filter(identical).length;
  const stats = [
    {
      value: `${(SIZE.react / SIZE.ours).toFixed(1)}×`,
      label: "smaller than React 19, gzipped",
      href: "#why",
    },
    {
      value: `${same}/${LIBRARY_RESULTS.length}`,
      label: "libraries render identically",
      href: "gallery.html",
    },
    {
      value: `${totals.upstream.pass}/${totals.upstream.all}`,
      label: "of React's own DOM tests pass",
      href: "tests.html",
    },
    { value: "0", label: "lines of your components to change", href: "#switch" },
  ];
  return (
    <ul className="stats-strip wrap">
      {stats.map((stat) => (
        <li key={stat.label}>
          <a href={stat.href}>
            <strong>{stat.value}</strong>
            <span>{stat.label}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const shortName = (lib: string) => lib.replace("@radix-ui/react-", "radix/");

function Marquee({ names }: { names: string[] }) {
  return (
    <div className="marquee">
      {/* Twice, so the loop has no seam; the copy is hidden from assistive technology. */}
      {["a", "b"].map((copy) => (
        <ul key={copy} aria-hidden={copy === "b" ? "true" : "false"}>
          {names.map((name) => (
            <li key={name}>{shortName(name)}</li>
          ))}
        </ul>
      ))}
    </div>
  );
}

const REACT_APIS = [
  "useActionState",
  "useOptimistic",
  "<Activity>",
  "<ViewTransition>",
  "<Context value>",
  "cacheSignal",
  "ReactDOM.render",
  "findDOMNode",
  "string refs",
  "legacy context",
];
const SERVER_APIS = [
  "renderToString",
  "renderToPipeableStream",
  "hydrateRoot",
  "Suspense streaming",
  "RSC helpers",
];

function Chips({ items }: { items: string[] }) {
  return (
    <ul className="chips">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function Features() {
  const names = LIBRARY_RESULTS.filter(identical).map((row) => row.lib);
  const third = Math.ceil(names.length / 6);
  return (
    <section id="why" className="section wrap">
      <header className="section-head">
        <h2>
          Everything your app expects. <span className="dim">A fraction of the download.</span>
        </h2>
      </header>
      <div className="bento">
        <article className="card-f span-4 reveal">
          <h3>Drop-in, not a rewrite</h3>
          <p>
            Your bundler resolves React's package names to {NAME}. Nothing above that line moves.
          </p>
          <div className="stack-diagram" aria-hidden="true">
            <span>Your components</span>
            <span>Hooks and state</span>
            <span>Third-party libraries</span>
            <span className="swap-line">
              <s>react-dom</s> <b>@briskjs/dom</b>
            </span>
          </div>
        </article>
        <article className="card-f span-2 reveal">
          <h3>{(SIZE.react / SIZE.ours).toFixed(1)}× smaller</h3>
          <p>
            Gzipped client, in KB. <a href="#compare">Why not Preact? →</a>
          </p>
          <ul className="weights">
            {[
              ["React 19", SIZE.react, "is-react"],
              [NAME, SIZE.ours, "is-ours"],
              ["Preact", SIZE.preact, "is-preact"],
            ].map(([label, kb, tone]) => (
              <li key={String(label)} className={String(tone)}>
                <span>{label}</span>
                <b>{kb}</b>
                <i style={{ transform: `scaleX(${Number(kb) / SIZE.react})` }} />
              </li>
            ))}
          </ul>
        </article>
        <article className="card-f span-6 reveal">
          <h3>The ecosystem comes with you</h3>
          <p>
            {names.length} libraries, each built on React 19 and on {NAME}, then compared in two
            browsers. <a href="gallery.html">Run any of them live →</a>
          </p>
          <Marquee names={names.slice(0, third * 2)} />
          <Marquee names={names.slice(third * 2, third * 4)} />
          <Marquee names={names.slice(third * 4)} />
        </article>
        <article className="card-f span-2 reveal">
          <h3>React 19, and what it removed</h3>
          <p>New APIs for new code, the old ones for the app you already have.</p>
          <Chips items={REACT_APIS} />
        </article>
        <article className="card-f span-2 reveal">
          <h3>Server rendering built in</h3>
          <p>String and streaming renderers, hydration and server-component helpers.</p>
          <Chips items={SERVER_APIS} />
        </article>
        <article className="card-f span-2 reveal">
          <h3>Guarded sinks</h3>
          <p>
            <code>javascript:</code> URLs are blocked and <code>&lt;style&gt;</code> is written as
            text. A strict policy is one option away.
          </p>
          <ul className="log" aria-label="Example">
            <li className="bad">href="javascript:steal()"</li>
            <li className="good">replaced, rendering goes on</li>
          </ul>
        </article>
      </div>
    </section>
  );
}

const COMPARE_ROWS = [
  {
    label: "Gzipped client",
    react: `${SIZE.react} KB`,
    ours: `${SIZE.ours} KB`,
    preact: `${SIZE.preact} KB (core)`,
    best: "preact",
  },
  {
    label: "How you adopt it",
    react: "Default",
    ours: "Bundler alias",
    preact: "preact/compat alias",
    best: null,
  },
  {
    label: "React 19 / 19.2 APIs",
    react: "Built in",
    ours: "Built in",
    preact: "Partial",
    best: "ours",
  },
  {
    label: "React 18 removed APIs",
    react: "Removed in 19",
    ours: "Included",
    preact: "Separate / legacy",
    best: "ours",
  },
  {
    label: "React's own DOM tests",
    react: `${totals.upstream.all} / ${totals.upstream.all}`,
    ours: `${totals.upstream.pass} / ${totals.upstream.all}`,
    preact: "Not measured here",
    best: null,
  },
  {
    label: "Template-cloning compiler",
    react: "No (memoizing compiler)",
    ours: "Opt-in",
    preact: "No",
    best: "ours",
  },
  {
    label: "Guarded HTML / URL sinks",
    react: "Partial",
    ours: "Built in + strict policy",
    preact: "No",
    best: "ours",
  },
  {
    label: "Maturity",
    react: "Production standard",
    ours: "Pre-release (0.0.1)",
    preact: "Battle-tested",
    best: null,
  },
] as const;

function Compare() {
  return (
    <section id="compare" className="section wrap">
      <header className="section-head">
        <h2>
          Why not Preact? <span className="dim">Depends on what you want.</span>
        </h2>
        <p>
          Preact is far smaller and battle-tested. {NAME} trades extra KB for React 18 and 19
          parity, guarded sinks, and an opt-in block compiler.
        </p>
      </header>
      <div className="panel table-wrap">
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col">Feature</th>
              <th scope="col">React 19</th>
              <th scope="col" className="col-ours">
                {NAME}
              </th>
              <th scope="col">Preact</th>
            </tr>
          </thead>
          <tbody>
            {COMPARE_ROWS.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.react}</td>
                <td className={`col-ours${row.best === "ours" ? " best" : ""}`}>{row.ours}</td>
                <td className={row.best === "preact" ? "best" : undefined}>{row.preact}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="compare-note">
        Need the smallest possible runtime and a mature ecosystem? Pick Preact (adding{" "}
        <code>preact/compat</code> increases the core size shown above). Want React 18 and 19 APIs
        with verified DOM test parity at less than half React&apos;s size? Try {NAME}.
      </p>
    </section>
  );
}

const FEATURED = [
  "@radix-ui/react-tabs",
  "recharts",
  "react-day-picker",
  "@tanstack/react-table",
  "react-hook-form",
  "zustand",
];

function SideBySide() {
  const [lib, setLib] = useState(FEATURED[0]);
  const row = LIBRARY_RESULTS.find((r) => r.lib === lib);
  return (
    <section id="ecosystem" className="section wrap">
      <header className="section-head">
        <h2>
          Don't take our word for it. <span className="dim">Click both.</span>
        </h2>
        <p>One source file, built twice, running live on this page.</p>
      </header>
      <div className="panel">
        <fieldset className="tabs" aria-label="Library">
          {FEATURED.map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={name === lib}
              onClick={() => setLib(name)}
            >
              {shortName(String(name))}
            </button>
          ))}
        </fieldset>
        {row ? (
          <>
            <Pair key={row.lib} row={row} />
            <Badges row={row} />
          </>
        ) : null}
      </div>
    </section>
  );
}

function Setup() {
  const [active, setActive] = useState("vite");
  const config = CONFIGS.find((c) => c.id === active) ?? CONFIGS[0];
  if (!config) return null;
  const build = `git clone ${REPO}\ncd briskjs\n${SOURCE}`;
  return (
    <section id="switch" className="section wrap">
      <header className="section-head">
        <h2>
          Switch this afternoon. <span className="dim">Switch back in a minute.</span>
        </h2>
        <p>The packages are not on npm yet, so you build from source for now.</p>
      </header>
      <ol className="steps">
        <li className="reveal">
          <h3>Build it</h3>
          <p>Clone, install, type-check and test.</p>
          <div className="code-card">
            <div className="code-bar">
              <span>terminal</span>
              <Copy text={build} />
            </div>
            <Code source={build} />
          </div>
        </li>
        <li className="reveal">
          <h3>Point your aliases at it</h3>
          <p>Your application code does not change.</p>
          <div className="code-card">
            <div className="code-bar">
              <fieldset className="tabs" aria-label="Build tool">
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
            <div className="code-file">{config.file}</div>
            <Code source={config.code} />
          </div>
        </li>
        <li className="reveal">
          <h3>Run your own tests</h3>
          <p>
            This is a pre-release. Your test suite is the judge; removing the aliases puts React
            back.
          </p>
        </li>
      </ol>
    </section>
  );
}

const GAPS = [
  ["Development warnings", "They are not emitted."],
  [
    "Hydration granularity",
    "Hydration pauses between <Suspense> boundaries, not inside one. Splitting a very large list into several boundaries avoids most of the wait.",
  ],
  [
    "Retry after errors",
    "After a failed render only that component is retried, not the whole tree.",
  ],
  [
    "Batching under ReactDOM.render",
    "setState in a timeout or promise is batched; React 18 applies it at once.",
  ],
  [
    "Fallbacks over existing content",
    "A <Suspense> fallback shown over existing content does not run that content's layout effect cleanups or class lifecycles.",
  ],
];

function Gaps() {
  return (
    <section id="limits" className="section wrap split">
      <header className="section-head">
        <h2>
          What differs from React. <span className="dim">Said plainly.</span>
        </h2>
        <p>
          {totals.upstream.fail} of React's {totals.upstream.all} DOM tests fail.{" "}
          <a href="tests.html">Each has a written reason</a>. These are the ones you could notice.
        </p>
      </header>
      <div>
        {GAPS.map(([title, body]) => (
          <details key={title} className="disclosure">
            <summary>{title}</summary>
            <p>{body}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

export function App() {
  return (
    <>
      <Header page="home" />
      <main id="main">
        <Hero />
        <Stats />
        <Features />
        <Compare />
        <SideBySide />
        <Performance />
        <div className="section wrap">
          <Race />
        </div>
        <Setup />
        <Gaps />
        <section className="cta wrap reveal">
          <h2>
            Keep your code. <span className="gradient">Swap the engine.</span>
          </h2>
          <p>MIT licensed and open source. Try it on a branch and measure it yourself.</p>
          <div className="actions">
            <a className="btn btn-primary" href="#switch">
              Get started <span aria-hidden="true">→</span>
            </a>
            <a className="btn" href={REPO}>
              View on GitHub
            </a>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
