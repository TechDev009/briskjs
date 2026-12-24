// Builds the same demo sources twice: on React 19, and with react and react-dom aliased to Graftdom.
import { copyFileSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
export const CATEGORIES = ["radix", "ui", "motion", "state", "data", "hooks"];

const src = (path) => join(ROOT, "packages", path);
export const GRAFTDOM = {
  "react/jsx-runtime": src("core/src/jsx-runtime.ts"),
  "react/jsx-dev-runtime": src("core/src/jsx-runtime.ts"),
  react: src("compat/src/index.ts"),
  "react-dom": src("dom/src/index.ts"),
  "react-dom/client": src("dom/src/client.ts"),
  "react-dom/server": src("dom/src/server.ts"),
  "react-dom/server.browser": src("dom/src/server.ts"),
  "@graftdom/shared": src("shared/src/index.ts"),
  "@graftdom/security": src("security/src/index.ts"),
  "@graftdom/core": src("core/src/index.ts"),
  "@graftdom/dom": src("dom/src/index.ts"),
  // Only use-context-selector needs this: it imports React's `scheduler` package directly.
  scheduler: join(ROOT, "harness/dual-run/src/shims/scheduler.ts"),
};

export async function buildGallery(outDir, baseline) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const common = {
    entryPoints: [
      join(HERE, "mount.jsx"),
      ...CATEGORIES.map((c) => join(HERE, "demos", `${c}.jsx`)),
    ],
    entryNames: "[name]",
    chunkNames: "chunk-[hash]",
    bundle: true,
    splitting: true,
    // site/tsconfig.json maps react to Graftdom; honouring it would put Graftdom in the React build.
    tsconfigRaw: "{}",
    format: "esm",
    minify: true,
    target: "es2022",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    loader: { ".js": "jsx" },
    legalComments: "none",
    logLevel: "warning",
  };
  await build({
    ...common,
    outdir: join(outDir, "react"),
    // Real paths: through a symlink (/tmp on macOS) esbuild would bundle React twice.
    nodePaths: [join(realpathSync(baseline), "node_modules")],
  });
  await build({
    ...common,
    outdir: join(outDir, "graftdom"),
    plugins: [
      {
        name: "graftdom-aliases",
        setup(b) {
          b.onResolve({ filter: /.*/ }, ({ path }) =>
            Object.hasOwn(GRAFTDOM, path) ? { path: GRAFTDOM[path] } : null,
          );
        },
      },
    ],
  });
  for (const file of ["frame.html", "frame.js"]) copyFileSync(join(HERE, file), join(outDir, file));
}
