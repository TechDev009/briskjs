import { describe, expect, it } from "vitest";
import {
  compileAllFastPaths,
  compileComponentFastPath,
  compileConditionalFastPath,
  compileJsxFastPath,
  compileListMapFastPath,
} from "./index.ts";

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)] as T;
}

const OPTS = {
  filename: "src/Fuzz.tsx",
  dev: false,
  optimizeNodeModules: false,
  trustPrimitiveSlots: true,
} as const;

describe("@graftdom/compiler fuzzing & invariants", () => {
  it("never throws across 500 seeded valid and adversarial JSX inputs", () => {
    const rng = createRng(0x1337c0de);
    const htmlTags = ["div", "span", "p", "li", "button", "a", "svg", "path"];
    const compTags = ["Button", "Card", "Modal.Header", "NavItem"];
    const exprs = ["a", "item.id", "{ __html: raw }", "...props", "x ? 1 : 2", "'<span/>'"];
    const malformed = [
      "<div>",
      "<div className={",
      "<div {...",
      "<div></span>",
      "<A b={c}>",
      "rows.map((r) => <li>{r.x}</li>",
      "cond ? <div> : <span></span>",
      "cloneElement(a, b)",
      "<div>{(() => { return '{\"a\":1}'; })()}</div>",
    ];

    for (let i = 0; i < 500; i += 1) {
      let src: string;
      const mode = i % 5;
      if (mode === 0) {
        const tag = pick(rng, htmlTags);
        const expr = pick(rng, exprs);
        src = `const v = <${tag} data-i="${i}" className={${expr}}>{txt}</${tag}>;`;
      } else if (mode === 1) {
        const tag = pick(rng, compTags);
        src = `const c = <${tag} enabled label="${i}" {...rest}>ok</${tag}>;`;
      } else if (mode === 2) {
        src = "const l = rows.map((r) => <li key={r.id} onClick={r.fn}>{r.name}</li>);";
      } else if (mode === 3) {
        const a = pick(rng, htmlTags);
        const b = pick(rng, htmlTags);
        src = `const t = flag ? <${a}>{x}</${a}> : <${b}>{y}</${b}>;`;
      } else {
        src = pick(rng, malformed);
      }

      const all = compileAllFastPaths(src, OPTS);
      expect(typeof all.code).toBe("string");
      expect(typeof all.fellBackToVdom).toBe("boolean");

      // Individual passes must also be total functions (never throw)
      expect(() => compileJsxFastPath(src, OPTS)).not.toThrow();
      expect(() => compileListMapFastPath(src, OPTS)).not.toThrow();
      expect(() => compileConditionalFastPath(src, OPTS)).not.toThrow();
      expect(() => compileComponentFastPath(src, OPTS)).not.toThrow();
    }
  });

  it("preserves node_modules and cloneElement bailout invariants across 100 inputs", () => {
    const nmOpts = { ...OPTS, filename: "node_modules/pkg/index.tsx" };
    for (let i = 0; i < 100; i += 1) {
      const nm = compileAllFastPaths(`<div id="x${i}">{val}</div>`, nmOpts);
      expect(nm.fellBackToVdom).toBe(true);
      expect(nm.blocks).toHaveLength(0);
      expect(nm.lists).toHaveLength(0);
      expect(nm.componentCount).toBe(0);

      const ce = compileAllFastPaths(`cloneElement(<div id="x${i}" />, { a: ${i} })`, OPTS);
      expect(ce.fellBackToVdom).toBe(true);
    }
  });
});
