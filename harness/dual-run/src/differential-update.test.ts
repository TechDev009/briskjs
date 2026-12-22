// @vitest-environment happy-dom
/**
 * Random component trees under random updates: the DOM must match stock React after every
 * step. Server differentials cannot see this, because a wrong insertion point only shows
 * once something updates itself. Needs `REACT_BASELINE_DIR` (default
 * /tmp/react-bench-baseline).
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as Engine from "@reactant/compat";
import { createRoot, flushSync } from "@reactant/dom/client";
import { describe, expect, it } from "vitest";

const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const available = existsSync(join(BASELINE, "node_modules/react-dom"));

interface Lib {
  // biome-ignore lint/suspicious/noExplicitAny: one tree description drives two libraries.
  readonly React: any;
  readonly createRoot: (host: Element) => { render(element: unknown): void; unmount(): void };
  readonly flushSync: (run: () => void) => void;
}

const engine = { React: Engine, createRoot, flushSync } as unknown as Lib;

function stock(): Lib {
  const load = createRequire(join(BASELINE, "package.json"));
  return {
    React: load("react"),
    createRoot: (load("react-dom/client") as Lib).createRoot,
    flushSync: (load("react-dom") as Lib).flushSync,
  };
}

type Rng = () => number;
const createRng = (seed: number): Rng => {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
};
const below = (rng: Rng, n: number): number => Math.floor(rng() * n);

const SHAPES = [
  "null",
  "text",
  "element",
  "fragment",
  "array",
  "keyed",
  "empty",
  "boolean",
  "children",
] as const;

interface Spec {
  readonly id: number;
  readonly kind: "function" | "class" | "memo" | "context" | "suspense";
  readonly children: Spec[];
}

function makeSpec(rng: Rng, depth: number, next: { id: number }): Spec {
  const kinds = ["function", "function", "class", "memo", "context", "suspense"] as const;
  const id = next.id++;
  const kind = kinds[below(rng, kinds.length)] ?? "function";
  const count = depth > 2 ? 0 : below(rng, 4);
  return {
    id,
    kind,
    children: Array.from({ length: count }, () => makeSpec(rng, depth + 1, next)),
  };
}

/** A component per spec node, each holding a shape it can be told to change. */
function build(lib: Lib, spec: Spec, setters: Map<number, (seed: number) => void>): unknown {
  const { React } = lib;
  const h = React.createElement;
  const kids = spec.children.map((child) => build(lib, child, setters));

  const show = (seed: number): unknown => {
    const rng = createRng(seed);
    const shape = SHAPES[below(rng, SHAPES.length)];
    const label = `${spec.id}.${below(rng, 10)}`;
    const keyed = (): unknown[] => {
      const list = kids.map((kid, i) => h(React.Fragment, { key: i }, kid));
      list.push(h("s", { key: "own" }, label));
      for (let i = list.length - 1; i > 0; i -= 1) {
        const j = below(rng, i + 1);
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list.slice(below(rng, 2));
    };
    switch (shape) {
      case "null":
        return null;
      case "text":
        return label;
      case "element":
        return h(rng() < 0.5 ? "p" : "div", { title: label }, ...kids);
      case "fragment":
        return h(React.Fragment, null, h("b", null, label), ...kids, rng() < 0.5 && h("u", null));
      case "array":
        return [
          rng() < 0.5 ? null : h("em", { key: "e" }, label),
          h(React.Fragment, { key: "k" }, ...kids),
        ];
      case "keyed":
        return keyed();
      case "empty":
        return h(React.Fragment);
      case "boolean":
        return rng() < 0.5;
      default:
        return h(React.Fragment, null, ...kids);
    }
  };

  const initial = spec.id * 7919;
  if (spec.kind === "class") {
    class View extends React.Component {
      state = { seed: initial };
      render(): unknown {
        setters.set(spec.id, (seed) =>
          (this as unknown as { setState(s: unknown): void }).setState({ seed }),
        );
        return show((this as unknown as { state: { seed: number } }).state.seed);
      }
    }
    return h(View);
  }
  const View = (): unknown => {
    const [seed, setSeed] = React.useState(initial);
    setters.set(spec.id, setSeed);
    return show(seed);
  };
  if (spec.kind === "memo") return h(React.memo(View));
  if (spec.kind === "context") {
    const Context = React.createContext(0);
    return h(Context.Provider, { value: spec.id }, h(View));
  }
  if (spec.kind === "suspense") return h(React.Suspense, { fallback: "…" }, h(View));
  return h(View);
}

function play(lib: Lib, seed: number): string[] {
  const rng = createRng(seed);
  const next = { id: 1 };
  const spec: Spec = {
    id: 0,
    kind: "function",
    children: Array.from({ length: 1 + below(rng, 3) }, () => makeSpec(rng, 1, next)),
  };
  const setters = new Map<number, (seed: number) => void>();
  const host = document.createElement("div");
  const root = lib.createRoot(host);
  const snapshots: string[] = [];
  // A sibling after the tree shows whether anything was appended past its place.
  const tree = lib.React.createElement(
    "main",
    null,
    lib.React.createElement("i", null, "<"),
    build(lib, spec, setters),
    lib.React.createElement("i", null, ">"),
  );
  lib.flushSync(() => root.render(tree));
  snapshots.push(host.innerHTML);
  for (let step = 0; step < 12; step += 1) {
    const ids = [...setters.keys()].sort((a, b) => a - b);
    const id = ids[below(rng, ids.length)] as number;
    lib.flushSync(() => setters.get(id)?.(below(rng, 100000)));
    snapshots.push(`${id}: ${host.innerHTML}`);
  }
  root.unmount();
  return snapshots;
}

const ITERATIONS = Number(process.env["DIFF_ITERATIONS"] ?? 400);

describe.skipIf(!available)("differential updates against stock React", () => {
  it(`keeps the DOM identical across ${ITERATIONS} random trees`, () => {
    const react = stock();
    const originalError = console.error;
    console.error = () => {};
    const mismatches: Array<{ seed: number; step: number; react?: string; engine?: string }> = [];
    try {
      for (let seed = 1; seed <= ITERATIONS && mismatches.length < 4; seed += 1) {
        const expected = play(react, seed);
        let actual: string[];
        try {
          actual = play(engine, seed);
        } catch (error) {
          actual = [`threw ${(error as Error).message}`];
        }
        const step = expected.findIndex((html, i) => html !== actual[i]);
        if (step !== -1) {
          const [was, is] = [expected[step], actual[step]];
          mismatches.push({ seed, step, ...(was && { react: was }), ...(is && { engine: is }) });
        }
      }
    } finally {
      console.error = originalError;
    }
    expect(mismatches).toEqual([]);
  }, 300_000);
});
