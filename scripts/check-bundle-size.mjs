import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const BUDGETS = [
  {
    label: "Browser client (@reactant/core + @reactant/dom/client)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/client.ts";
    `,
    maxGzipBytes: 17.5 * 1024, // 17.5 KB budget (incl. continuous event lane heuristic, StrictMode hydration replay, hydration prop skip, unnamed hidden input skip, Flight RSC react.lazy, root thenable retry, Document hydration, Activity, ViewTransition, addTransitionType, useOptimistic revert, SuspenseList, error boundaries)
  },
  {
    label: "Full DOM barrel (@reactant/core + @reactant/dom)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/index.ts";
    `,
    maxGzipBytes: 20.5 * 1024, // 20.5 KB incl. continuous event lane heuristic, StrictMode hydration replay, select conformance, Flight RSC react.lazy, root thenable retry, safe <style> sink, block, list, resources, IME, DevTools, Activity, ViewTransition
  },
  {
    label: "Server SSR (@reactant/dom/server)",
    code: `export * from "./packages/dom/src/server.ts";`,
    maxGzipBytes: 12 * 1024, // 12 KB hard budget
  },
];

const alias = {
  "@reactant/shared": join(ROOT, "packages/shared/src/index.ts"),
  "@reactant/security": join(ROOT, "packages/security/src/index.ts"),
  "@reactant/core": join(ROOT, "packages/core/src/index.ts"),
  "@reactant/dom": join(ROOT, "packages/dom/src/index.ts"),
};

let failed = false;
for (const budget of BUDGETS) {
  const result = await build({
    stdin: { contents: budget.code, resolveDir: ROOT, loader: "ts" },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "browser",
    target: "es2023",
    write: false,
    alias,
  });

  const output = result.outputFiles[0];
  if (!output) {
    console.error(`Bundle size check failed for "${budget.label}": no output.`);
    failed = true;
    continue;
  }

  const rawBytes = output.contents.byteLength;
  const gzipBytes = gzipSync(output.contents, { level: 9 }).byteLength;
  const status = gzipBytes <= budget.maxGzipBytes ? "OK" : "EXCEEDED";
  console.log(
    `[${status}] ${budget.label}: ${rawBytes} B raw / ${gzipBytes} B gzipped (budget: ${budget.maxGzipBytes} B)`,
  );
  if (gzipBytes > budget.maxGzipBytes) failed = true;
}

if (failed) {
  process.exit(1);
}
