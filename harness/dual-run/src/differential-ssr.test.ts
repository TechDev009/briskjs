/**
 * Renders the same random trees with stock React and with this engine and requires identical
 * HTML. Needs a stock React install: `REACT_BASELINE_DIR` (default /tmp/react-bench-baseline).
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as Engine from "@reactant/compat";
import { renderToStaticMarkup, renderToString } from "@reactant/dom/server";
import { describe, expect, it } from "vitest";

const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const available = existsSync(join(BASELINE, "node_modules/react-dom"));

interface Lib {
  readonly React: typeof Engine;
  readonly renderToString: (element: unknown) => string;
  readonly renderToStaticMarkup: (element: unknown) => string;
}

function stock(): Lib {
  const load = createRequire(join(BASELINE, "package.json"));
  const server = load("react-dom/server") as Omit<Lib, "React">;
  return {
    React: load("react") as Lib["React"],
    renderToString: server.renderToString,
    renderToStaticMarkup: server.renderToStaticMarkup,
  };
}

const engine: Lib = { React: Engine, renderToString, renderToStaticMarkup };

type Rng = () => number;

function createRng(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)] as T;

const TEXTS = ["", "a", "<b>&\"'</b>", "  spaced  ", "é 漢 🎉", "\n", "</script>", "0"];
const TAGS = "div span p ul li b em label button section h1 nav".split(" ");
const PROPS = (
  "className id title role data-x data-y aria-hidden aria-label tabIndex disabled hidden " +
  "readOnly spellCheck draggable contentEditable htmlFor name type placeholder maxLength " +
  "colSpan autoFocus autoComplete multiple required open download value unknownprop " +
  "onClick onclick ONCLICK suppressHydrationWarning cellPadding acceptCharset httpEquiv " +
  "srcSet useMap inputMode encType noValidate autoCapitalize itemProp capture async defer " +
  "allowFullScreen playsInline controls loop muted reversed scoped seamless itemScope"
).split(" ");
const values = (rng: Rng): unknown =>
  pick<unknown>(rng, [
    pick(rng, TEXTS),
    pick(rng, TEXTS),
    Math.floor(rng() * 20) - 5,
    true,
    false,
    null,
    undefined,
    () => 1,
    ["a", "b"],
    Number.NaN,
  ]);

const STYLES: ReadonlyArray<Record<string, unknown>> = [
  { color: "red", marginTop: 4 },
  { "--gap": 3, opacity: 0.5, zIndex: 2, lineHeight: 1 },
  { WebkitTransition: "all", msTransition: "all", flexGrow: 0, width: 0 },
  { fontFamily: '"a", b', content: null, height: false, top: "" },
  {},
];

/** A library-independent description of a tree, so both renderers get the same input. */
type Spec =
  | { kind: "text"; value: unknown }
  | { kind: "element"; tag: string; props: Record<string, unknown>; children: Spec[] }
  | { kind: "fragment" | "array" | "component" | "memo" | "forwardRef" | "class"; children: Spec[] }
  | { kind: "context"; value: string; children: Spec[] }
  | { kind: "suspense"; children: Spec[] }
  | { kind: "consumer" };

function element(rng: Rng, depth: number): Spec {
  const tag = pick(rng, [...TAGS, "a", "img", "input", "br", "textarea", "select", "svg", "style"]);
  const props: Record<string, unknown> = {};
  const count = Math.floor(rng() * 4);
  for (let i = 0; i < count; i += 1) {
    const name = pick(rng, PROPS);
    props[name] = values(rng);
  }
  if (rng() < 0.2) props["style"] = pick(rng, STYLES);
  if (tag === "a") props["href"] = pick(rng, ["/x?a=1&b=2", "https://e.test/", "#", "mailto:a@b"]);
  if (tag === "img") props["src"] = pick(rng, ["/i.png", "https://e.test/i.png"]);
  let children: Spec[] = [];
  if (tag === "input") {
    if (rng() < 0.5) props[pick(rng, ["value", "defaultValue"])] = pick(rng, TEXTS);
    if (rng() < 0.5) props[pick(rng, ["checked", "defaultChecked"])] = rng() < 0.5;
    props["onChange"] = () => 1;
  } else if (tag === "textarea") {
    props[pick(rng, ["value", "defaultValue"])] = pick(rng, TEXTS);
    props["onChange"] = () => 1;
  } else if (tag === "select") {
    props["defaultValue"] = pick(rng, ["a", "b"]);
    children = ["a", "b"].map((value) => ({
      kind: "element",
      tag: "option",
      props: { value },
      children: [{ kind: "text", value }],
    }));
  } else if (tag === "style") {
    children = [{ kind: "text", value: pick(rng, ["a > b{}", 'x::after{content:"&"}']) }];
  } else if (tag !== "img" && tag !== "br") {
    children = nodes(rng, depth + 1);
  }
  return { kind: "element", tag, props, children };
}

function node(rng: Rng, depth: number): Spec {
  if (depth > 3 || rng() < 0.3) {
    return { kind: "text", value: pick<unknown>(rng, [...TEXTS, 7, null, false, true]) };
  }
  const roll = rng();
  if (roll < 0.55) return element(rng, depth);
  if (roll < 0.58) return { kind: "consumer" };
  if (roll < 0.65) {
    return { kind: "context", value: pick(rng, TEXTS), children: nodes(rng, depth + 1) };
  }
  const kind = pick(rng, [
    "fragment",
    "array",
    "component",
    "memo",
    "forwardRef",
    "class",
    "suspense",
  ] as const);
  return { kind, children: nodes(rng, depth + 1) };
}

function nodes(rng: Rng, depth: number): Spec[] {
  return Array.from({ length: Math.floor(rng() * 4) }, () => node(rng, depth));
}

function build(lib: Lib, spec: Spec, context: Engine.Context<string>, key?: number): unknown {
  const { React } = lib;
  const h = React.createElement as (...args: unknown[]) => unknown;
  const kids = (list: Spec[]): unknown[] => list.map((c, i) => build(lib, c, context, i));
  const keyed = key === undefined ? {} : { key };
  switch (spec.kind) {
    case "text":
      return spec.value;
    case "element": {
      const children = kids(spec.children);
      return h(spec.tag, { ...spec.props, ...keyed }, ...children);
    }
    case "fragment":
      return h(React.Fragment, keyed, ...kids(spec.children));
    case "array":
      return kids(spec.children);
    case "component": {
      const Component = (): unknown => h("i", { "data-id": "x" }, ...kids(spec.children));
      return h(Component, keyed);
    }
    case "memo":
      return h(
        React.memo(() => kids(spec.children)),
        keyed,
      );
    case "forwardRef":
      return h(
        React.forwardRef(() => h(React.Fragment, null, ...kids(spec.children))),
        keyed,
      );
    case "class": {
      const view = h("u", null, ...kids(spec.children));
      class View extends React.Component {
        override render(): unknown {
          return view;
        }
      }
      return h(View, keyed);
    }
    case "context":
      return h(context.Provider, { value: spec.value, ...keyed }, ...kids(spec.children));
    case "consumer":
      return h(context.Consumer, keyed, (value: string) => value);
    case "suspense":
      return h(React.Suspense, { fallback: "…", ...keyed }, ...kids(spec.children));
  }
}

function normalizeTag(tag: string): string {
  const attributes = [...tag.matchAll(/ ([^ =/>"]+)="([^"]*)"/g)];
  if (attributes.length === 0) return tag;
  const sorted = attributes.map((m) => ` ${m[1]?.toLowerCase()}="${m[2]}"`).sort();
  return `<${tag.slice(1).split(/[ />]/)[0]}${sorted.join("")}${tag.endsWith("/>") ? "/>" : ">"}`;
}

/**
 * The differences that do not matter: React 19 adds image preload hints, orders a few
 * attributes its own way, and keeps camelCase names that HTML reads as lowercase.
 */
function normalize(html: string): string {
  return html
    .replace(/<link rel="preload" as="image"[^>]*\/>/g, "")
    .replace(/<[^/!][^>]*>/g, normalizeTag);
}

/** React emits `<!-- -->` and Suspense markers; both are part of what hydration expects. */
function render(lib: Lib, spec: Spec, method: "renderToString" | "renderToStaticMarkup"): string {
  const context = lib.React.createContext("default");
  try {
    return normalize(lib[method](build(lib, spec, context)));
  } catch {
    return "<threw>";
  }
}

const ITERATIONS = Number(process.env["DIFF_ITERATIONS"] ?? 4000);

describe.skipIf(!available)("differential SSR against stock React", () => {
  const react = available ? stock() : engine;

  for (const method of ["renderToStaticMarkup", "renderToString"] as const) {
    it(`${method} matches on ${ITERATIONS} random trees`, () => {
      const originalError = console.error;
      console.error = () => {};
      const mismatches: Array<{ seed: number; react: string; engine: string }> = [];
      try {
        for (let seed = 0; seed < ITERATIONS && mismatches.length < 8; seed += 1) {
          const spec = node(createRng(seed), 0);
          const expected = render(react, spec, method);
          const actual = render(engine, spec, method);
          if (expected !== actual) mismatches.push({ seed, react: expected, engine: actual });
        }
      } finally {
        console.error = originalError;
      }
      expect(mismatches).toEqual([]);
    });
  }
});
