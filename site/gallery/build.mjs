// Builds the same demo sources twice: on React 19, and with react and react-dom aliased to BriskJS.
import { copyFileSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { writeNotices } from "./notices.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
export const CATEGORIES = ["radix", "ui", "motion", "state", "data", "hooks"];

const src = (path) => join(ROOT, "packages", path);
export const BRISKJS = {
  "react/jsx-runtime": src("core/src/jsx-runtime.ts"),
  "react/jsx-dev-runtime": src("core/src/jsx-runtime.ts"),
  react: src("compat/src/index.ts"),
  "react-dom": src("dom/src/index.ts"),
  "react-dom/client": src("dom/src/client.ts"),
  "react-dom/server": src("dom/src/server.ts"),
  "react-dom/server.browser": src("dom/src/server.ts"),
  "@briskjs/shared": src("shared/src/index.ts"),
  "@briskjs/security": src("security/src/index.ts"),
  "@briskjs/core": src("core/src/index.ts"),
  "@briskjs/dom": src("dom/src/index.ts"),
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
    // site/tsconfig.json maps react to BriskJS; honouring it would put BriskJS in the React build.
    tsconfigRaw: "{}",
    format: "esm",
    minify: true,
    target: "es2022",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    loader: { ".js": "jsx" },
    legalComments: "none",
    metafile: true,
    logLevel: "warning",
  };
  const react = await build({
    ...common,
    outdir: join(outDir, "react"),
    // Real paths: through a symlink (/tmp on macOS) esbuild would bundle React twice.
    nodePaths: [join(realpathSync(baseline), "node_modules")],
  });
  const briskjs = await build({
    ...common,
    outdir: join(outDir, "briskjs"),
    plugins: [
      {
        name: "briskjs-aliases",
        setup(b) {
          b.onResolve({ filter: /.*/ }, ({ path }) =>
            Object.hasOwn(BRISKJS, path) ? { path: BRISKJS[path] } : null,
          );
        },
      },
    ],
  });
  for (const file of ["frame.html", "frame.js"]) copyFileSync(join(HERE, file), join(outDir, file));
  writeNotices(join(outDir, "THIRD-PARTY-NOTICES.txt"), [react.metafile, briskjs.metafile]);
}
