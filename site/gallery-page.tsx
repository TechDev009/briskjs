import { useEffect, useRef, useState } from "react";
import { hydrateRoot } from "react-dom/client";
import { Footer, Header } from "./chrome.tsx";
import { NAME } from "./data.ts";
import { Badges, CHECKED, LIBRARY_RESULTS, type Library, Pair, identical } from "./pair.tsx";

const CATEGORIES: Record<string, string> = {
  radix: "Radix UI",
  ui: "Components",
  motion: "Motion and gesture",
  state: "State",
  data: "Data, forms and routing",
  hooks: "Hooks",
};

/** Frames exist only near the viewport: 260 live documents at once would stall the page. */
function Card({ row }: { row: Library }) {
  const ref = useRef<HTMLLIElement | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => setNear(entry?.isIntersecting === true),
      { rootMargin: "300px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const differences = [row.chromium.detail, row.firefox.detail].filter(Boolean);
  return (
    <li className="card" ref={ref}>
      <div className="card-head">
        <h3>{row.lib}</h3>
        <span className="version">{row.version}</span>
        <Badges row={row} />
      </div>
      {near ? <Pair row={row} /> : <div className="pair pair-idle" />}
      {differences.length > 0 && (
        <details>
          <summary>What differs</summary>
          <pre>{differences[0]}</pre>
        </details>
      )}
    </li>
  );
}

export function Gallery() {
  const [category, setCategory] = useState("all");
  const [only, setOnly] = useState(false);
  const [query, setQuery] = useState("");
  const total = LIBRARY_RESULTS.length;
  const same = LIBRARY_RESULTS.filter(identical).length;
  const shown = LIBRARY_RESULTS.filter(
    (row) =>
      (category === "all" || row.category === category) &&
      (!only || !identical(row)) &&
      row.lib.includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <Header page="gallery" />
      <main>
        <section className="page-head">
          <h1>
            {same} of {total} libraries come out identical
          </h1>
          <p>
            Each row is one source file built twice: on React 19, and with <code>react</code> and{" "}
            <code>react-dom</code> aliased to {NAME}. Both frames are live, so click around.
          </p>
          <p className="fine">
            Checked {CHECKED} in Chromium and Firefox: same input, then DOM, document title, page
            errors and screenshot compared. One small demo per library, not its whole API.
          </p>
        </section>
        <div className="toolbar">
          <input
            type="search"
            aria-label="Search libraries"
            placeholder="Search libraries"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <fieldset className="filters" aria-label="Category">
            {["all", ...Object.keys(CATEGORIES)].map((id) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === category}
                onClick={() => setCategory(id)}
              >
                {CATEGORIES[id] ?? "All"}
              </button>
            ))}
            <button type="button" aria-pressed={only} onClick={() => setOnly(!only)}>
              Only differences ({total - same})
            </button>
          </fieldset>
        </div>
        <ul className="cards">
          {shown.map((row) => (
            <Card key={row.lib} row={row} />
          ))}
        </ul>
        {shown.length === 0 && <p className="empty">No library matches that filter.</p>}
      </main>
      <Footer />
    </>
  );
}

if (typeof document !== "undefined") {
  const root = document.getElementById("root");
  if (root) hydrateRoot(root, <Gallery />);
}
