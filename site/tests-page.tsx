import { useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { Footer, Header } from "./chrome.tsx";
import { KINDS, reasonFor } from "./failures.ts";
import report from "./tests.json";

type Case = { file: string; group: string; name: string; status: string; note?: string };

const SUITES = report.suites as { id: string; label: string; cases: Case[] }[];
const count = (cases: Case[], status: string) => cases.filter((c) => c.status === status).length;
const FILTERS = [
  ["all", "All"],
  ["fail", "Failing"],
  ["pass", "Passing"],
  ["skip", "Skipped"],
] as const;

const UNEXPLAINED = { id: "none", label: "Not yet explained", affects: "Unknown" };
const kindOf = (test: Case) =>
  KINDS.find((k) => k.id === reasonFor(test.name)?.kind) ?? UNEXPLAINED;

function Row({ test }: { test: Case }) {
  const reason = test.status === "fail" ? reasonFor(test.name) : undefined;
  return (
    <li className={`test test-${test.status}`}>
      <span className={`badge badge-${test.status}`}>{test.status}</span>
      <span>
        {test.group ? <span className="test-group">{test.group} </span> : null}
        {test.name}
        {test.status === "fail" && (
          <span className="test-why">
            <strong>{kindOf(test).label}.</strong> {reason?.why}
          </span>
        )}
        {test.note ? <code className="test-note">{test.note}</code> : null}
      </span>
    </li>
  );
}

function Reasons({ failures }: { failures: Case[] }) {
  const rows = [...KINDS, UNEXPLAINED]
    .map((kind) => ({ ...kind, n: failures.filter((c) => kindOf(c).id === kind.id).length }))
    .filter((row) => row.n > 0);
  return (
    <table className="reasons">
      <caption>Why the {failures.length} fail</caption>
      <thead>
        <tr>
          <th scope="col">Tests</th>
          <th scope="col">Reason</th>
          <th scope="col">Can it affect your app?</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className={`reason-${row.id}`}>
            <td>{row.n}</td>
            <th scope="row">{row.label}</th>
            <td>{row.affects}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function File({ name, cases, open }: { name: string; cases: Case[]; open: boolean }) {
  const [expanded, setExpanded] = useState(open);
  const failed = count(cases, "fail");
  return (
    <li className="file">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <span className="file-name">{name}</span>
        <span className={failed ? "file-count has-fail" : "file-count"}>
          {failed ? `${failed} failing of ${cases.length}` : `${cases.length}`}
        </span>
      </button>
      {expanded && (
        <ul>
          {cases.map((test, i) => (
            <Row key={`${test.group} ${test.name} ${i}`} test={test} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function Tests() {
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = (c: Case) =>
    (status === "all" || c.status === status) &&
    `${c.file} ${c.group} ${c.name}`.toLowerCase().includes(needle);
  const all = SUITES.flatMap((s) => s.cases);
  const failing = count(all, "fail");
  // Narrow results are shown open, the full list closed.
  const open = needle !== "" || status === "fail" || status === "skip";
  return (
    <>
      <Header page="tests" />
      <main>
        <section className="page-head">
          <h1>
            {count(all, "pass")} tests pass, {failing} fail
          </h1>
          <p>Every case by name, with the reason and message for each one that does not pass.</p>
          <dl className="stats">
            {SUITES.map((s) => (
              <div key={s.id}>
                <dt>{s.label}</dt>
                <dd>
                  {count(s.cases, "pass")} / {s.cases.length}
                </dd>
              </div>
            ))}
          </dl>
          <p className="fine">
            Run {report.date}. React's tests run unmodified against {""}
            <code>@briskjs</code> in happy-dom through our own harness. Reproduce with{" "}
            <code>node scripts/collect-tests.mjs</code>.
          </p>
          <Reasons failures={all.filter((c) => c.status === "fail")} />
        </section>
        <div className="toolbar">
          <input
            type="search"
            aria-label="Search tests"
            placeholder="Search tests"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <fieldset className="filters" aria-label="Status">
            {FILTERS.map(([id, label]) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === status}
                onClick={() => setStatus(id)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
        {SUITES.map((suite) => {
          const files = new Map<string, Case[]>();
          for (const c of suite.cases.filter(matches)) {
            const list = files.get(c.file);
            if (list) list.push(c);
            else files.set(c.file, [c]);
          }
          const sorted = [...files].sort(([, a], [, b]) => count(b, "fail") - count(a, "fail"));
          return (
            <section key={suite.id}>
              <h2>{suite.label}</h2>
              {sorted.length === 0 ? (
                <p className="empty">No test matches that filter.</p>
              ) : (
                <ul className="files">
                  {sorted.map(([name, cases]) => (
                    <File
                      key={`${status} ${needle} ${name}`}
                      name={name}
                      cases={cases}
                      open={open}
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </main>
      <Footer />
    </>
  );
}

if (typeof document !== "undefined") {
  const root = document.getElementById("root");
  if (root) hydrateRoot(root, <Tests />);
}
