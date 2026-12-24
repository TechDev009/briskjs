import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const BUDGETS = [
  {
    label: "Browser client (@graftdom/core + @graftdom/dom/client)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/client.ts";
    `,
    maxGzipBytes: 28.25 * 1024, // 28,921 B actual; adds React 18 legacy support, render retry, hydration pauses, Activity parity, React URL blocking and default error reporting
  },
  {
    label: "Full DOM barrel (@graftdom/core + @graftdom/dom)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/index.ts";
    `,
    maxGzipBytes: 31.55 * 1024, // 32,295 B actual; adds React 18 legacy APIs, render retry, hydration pauses, Activity parity, React URL blocking and default error reporting
  },
  {
    label: "Server SSR (@graftdom/dom/server)",
    code: `export * from "./packages/dom/src/server.ts";`,
    maxGzipBytes: 12 * 1024, // 12 KB hard budget
  },
];

const alias = {
  "@graftdom/shared": join(ROOT, "packages/shared/src/index.ts"),
  "@graftdom/security": join(ROOT, "packages/security/src/index.ts"),
  "@graftdom/core": join(ROOT, "packages/core/src/index.ts"),
  "@graftdom/dom": join(ROOT, "packages/dom/src/index.ts"),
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
