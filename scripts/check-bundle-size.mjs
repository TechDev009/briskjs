import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const BUDGETS = [
  {
    label: "Browser client (@briskjs/core + @briskjs/dom/client)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/client.ts";
    `,
    maxGzipBytes: 29 * 1024, // 29,431 B actual on CI's Node 22, 29,338 B on Node 26; includes compiled block hydration, context and hand-over to the VDOM
  },
  {
    label: "Full DOM barrel (@briskjs/core + @briskjs/dom)",
    code: `
      export * from "./packages/core/src/index.ts";
      export * from "./packages/dom/src/index.ts";
    `,
    maxGzipBytes: 33 * 1024, // 33,639 B actual on CI's Node 22, 33,490 B on Node 26; includes compiled block events, hydration matching, hand-over to the VDOM and root SecuritySink propagation
  },
  {
    label: "Server SSR (@briskjs/dom/server)",
    code: `export * from "./packages/dom/src/server.ts";`,
    maxGzipBytes: 12 * 1024, // 12 KB hard budget
  },
];

const alias = {
  "@briskjs/shared": join(ROOT, "packages/shared/src/index.ts"),
  "@briskjs/security": join(ROOT, "packages/security/src/index.ts"),
  "@briskjs/core": join(ROOT, "packages/core/src/index.ts"),
  "@briskjs/dom": join(ROOT, "packages/dom/src/index.ts"),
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
