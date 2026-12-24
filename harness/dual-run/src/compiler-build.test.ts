// @vitest-environment happy-dom
/**
 * Builds the same app with a real Vite build twice, with and without the compiler, runs both,
 * and requires the same DOM after every state change. Comparing emitted strings cannot catch a
 * wrong child path, a missing import or a slot that renders differently from the VDOM.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVitePlugin } from "@graftdom/compiler";
import { afterAll, describe, expect, it } from "vitest";
import { buildCompilerFuzzApp } from "../../../scripts/lib/compiler-fuzz.mjs";

const COUNT = Number(process.env["COMPILER_FUZZ_COUNT"] ?? 600);
const dir = mkdtempSync(join(tmpdir(), "graftdom-compiler-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function compileAndRun(
  optimize: boolean,
): Promise<{ code: string; result: { snapshots: string[][]; hits: number[] } }> {
  const code = await buildCompilerFuzzApp({
    createPlugin: createVitePlugin,
    dir,
    count: COUNT,
    optimize,
  });
  const app = new Function(`${code}\nreturn App;`)() as {
    run(): { snapshots: string[][]; hits: number[] };
  };
  return { code, result: app.run() };
}

describe("compiled output in a real Vite build", () => {
  it("renders, updates and handles events exactly like the VDOM build", async () => {
    const plain = await compileAndRun(false);
    const compiled = await compileAndRun(true);

    // Guard against the compiler silently doing nothing.
    const blocks = compiled.code.match(/createDomCompiledBlockFactory\(\s*["']</g)?.length ?? 0;
    expect(blocks).toBeGreaterThan(COUNT / 3);

    for (let i = 0; i < plain.result.snapshots.length; i += 1) {
      expect({ i, states: compiled.result.snapshots[i] }).toEqual({
        i,
        states: plain.result.snapshots[i],
      });
    }
    expect(compiled.result.hits).toEqual(plain.result.hits);
  }, 120_000);
});
