/**
 * A fixed set of hand-written components plus `count` random ones, built by Vite with or
 * without the compiler. Shared by the happy-dom test and the real-browser script, because
 * only a spec-compliant HTML parser proves that a template keeps its child paths.
 */
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const createRng = (seed) => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};
const pick = (rng, items) => items[Math.floor(rng() * items.length)];

const TEXT = ["a", "b c", " lead", "trail ", "&amp;", "&lt;i&gt;", "é"];
const SLOTS = [
  "{String(n)}",
  "{n + 1}",
  "{n % 2 ? 'odd' : 'even'}",
  "{`t${n}`}",
  '{""}',
  "{n > 1 && 'many'}",
  "{label}",
  "{typeof label}",
  "{'  spaced  '}",
  "{/* comment */}",
];
const ATTRS = [
  'className="c d"',
  "className={`k${n}`}",
  'title={n % 2 ? "odd" : "even"}',
  "data-n={n}",
  "data-on={n % 2 === 0}",
  "aria-expanded={n % 2 === 0}",
  "aria-label={label}",
  "id={label}",
  "data-q='\"<&>'",
  "hidden",
  "tabIndex={0}",
  'role="note"',
  "onClick={() => hit(n)}",
];

// Includes the combinations the HTML parser rewrites, which the compiler must refuse.
const TAGS = (
  "div span section b em ul ol li p button a h1 h2 dl dt dd form nobr table thead tbody tr td th " +
  "caption svg g rect pre listing image body"
).split(" ");

function jsx(rng, depth) {
  const tag = pick(rng, TAGS);
  const attrs = new Map();
  for (let i = Math.floor(rng() * 3); i > 0; i -= 1) {
    const attr = pick(rng, ATTRS);
    attrs.set(attr.split("=")[0] ?? attr, attr);
  }
  const open = `<${tag}${[...attrs.values()].map((a) => ` ${a}`).join("")}>`;
  let body = "";
  for (let i = Math.floor(rng() * 4); i > 0; i -= 1) {
    const roll = rng();
    if (roll < 0.25) body += pick(rng, TEXT);
    else if (roll < 0.55) body += pick(rng, SLOTS);
    else if (roll < 0.6) body += "\n  ";
    else if (roll < 0.65) body += "<br />";
    else if (depth < 3) body += jsx(rng, depth + 1);
  }
  return `${open}${body}</${tag}>`;
}

const HAND_WRITTEN = `
function Card({ n, label, hit }) {
  return (
    <section className="card" data-n={n}>
      Count: {String(n)} of {label}
      <span>{String(n * 2)}</span>
      <Inner n={n}>
        <em>{String(n)}</em>
      </Inner>
      <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" /></svg>
      <button onClick={() => hit(n)}>go</button>
    </section>
  );
}
const Inner = ({ children }) => <div>{children}</div>;
function Choice({ n }) {
  return n % 2 ? <p title="odd">{String(n)}</p> : <p title="even">none</p>;
}
function Rows({ n }) {
  return (
    <ul>
      {[0, 1, 2].slice(0, (n % 3) + 1).map((i) => (
        <li key={i}>{String(i + n)}</li>
      ))}
    </ul>
  );
}
`;

function appSource(count) {
  const generated = Array.from(
    { length: count },
    (_, seed) =>
      `function C${seed}({ n, label, hit }) {\n  return ${jsx(createRng(seed + 1), 0)};\n}`,
  );
  return `
import { createRoot, flushSync } from "@reactant/dom/client";
${HAND_WRITTEN}
${generated.join("\n")}
const components = [Card, Choice, Rows, ${generated.map((_, i) => `C${i}`).join(", ")}];
// Attribute order and text-node splits are not observable, so neither is compared.
function serialize(node) {
  if (node.nodeType === 3) return node.nodeValue;
  if (node.nodeType !== 1) return "";
  const attrs = [...node.attributes].map((a) => " " + a.name + "=" + JSON.stringify(a.value)).sort();
  const children = [...node.childNodes].map(serialize).join("");
  return "<" + node.namespaceURI.slice(-3) + ":" + node.localName + attrs.join("") + ">" + children + "</>";
}
export function run() {
  const hits = [];
  const hit = (n) => hits.push(n);
  const snapshots = components.map((Component) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const states = [];
    for (const n of [0, 1, 2, 5]) {
      flushSync(() => root.render(<Component n={n} label={"L" + n} hit={hit} />));
      for (const el of host.querySelectorAll("*")) el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      states.push(serialize(host));
    }
    root.unmount();
    host.remove();
    return states;
  });
  return { snapshots, hits };
}
`;
}

/** An IIFE that defines `App.run()`. `createPlugin` is the compiler's `createVitePlugin`. */
export async function buildCompilerFuzzApp({ createPlugin, dir, count, optimize }) {
  writeFileSync(join(dir, "app.jsx"), appSource(count));
  const output = await build({
    configFile: false,
    root: dir,
    logLevel: "silent",
    plugins: [createPlugin({ optimize })],
    resolve: {
      alias: [
        {
          find: /^@reactant\/core\/jsx-(dev-)?runtime$/,
          replacement: `${ROOT}/packages/core/src/jsx-runtime.ts`,
        },
        { find: "@reactant/dom/client", replacement: `${ROOT}/packages/dom/src/client.ts` },
        ...["shared", "security", "core", "dom", "compat"].map((name) => ({
          find: new RegExp(`^@reactant/${name}$`),
          replacement: `${ROOT}/packages/${name}/src/index.ts`,
        })),
      ],
    },
    esbuild: { jsx: "automatic", jsxImportSource: "@reactant/core" },
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      minify: false,
      lib: { entry: join(dir, "app.jsx"), formats: ["iife"], name: "App" },
    },
  });
  const [bundle] = Array.isArray(output) ? output : [output];
  return bundle.output[0].code;
}
