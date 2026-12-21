import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const BUDGETS = [
  {
    label: "Browser client (@engine/core + @engine/dom/client)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/client.ts";
    `,
    maxGzipBytes: 15 * 1024, // 15 KB hard budget (incl. Activity, SuspenseList, StrictMode, scheduleChunked, memo ctx piercing, version export)
  },
  {
    label: "Full DOM barrel (@engine/core + @engine/dom)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/index.ts";
    `,
    maxGzipBytes: 18 * 1024, // 18 KB incl. block, list, resources, IME, DevTools, memo ctx piercing, positional slots & portal guard
  },
  {
    label: "Server SSR (@engine/dom/server)",
    code: `export * from "./packages/dom/src/server.ts";`,
    maxGzipBytes: 12 * 1024, // 12 KB hard budget
  },
];

const alias = {
  "@engine/shared": join(ROOT, "packages/shared/src/index.ts"),
  "@engine/security": join(ROOT, "packages/security/src/index.ts"),
  "@engine/core": join(ROOT, "packages/core/src/index.ts"),
  "@engine/dom": join(ROOT, "packages/dom/src/index.ts"),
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
