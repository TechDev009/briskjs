// Builds docs/ from site/. The page is server-rendered and hydrated by Graftdom itself.
// The live race needs a React 19 install outside the workspace, as scripts/bench.mjs does.
import { copyFileSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildGallery } from "./gallery/build.mjs";

const SITE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SITE, "..");
const DOCS = join(ROOT, "docs");
const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";

if (!existsSync(join(BASELINE, "node_modules/react-dom"))) {
  console.error(`React 19 baseline missing. Run: npm install --prefix ${BASELINE} react react-dom`);
  process.exit(1);
}

const src = (path) => join(ROOT, "packages", path);
const common = {
  bundle: true,
  minify: true,
  target: "es2022",
  jsx: "automatic",
  jsxImportSource: "@graftdom/core",
  alias: {
    react: src("compat/src/index.ts"),
    "react-dom": src("dom/src/client.ts"),
    "react-dom/client": src("dom/src/client.ts"),
    "react-dom/server": src("dom/src/server.ts"),
    "@graftdom/core/jsx-runtime": src("core/src/jsx-runtime.ts"),
    "@graftdom/shared": src("shared/src/index.ts"),
    "@graftdom/security": src("security/src/index.ts"),
    "@graftdom/core": src("core/src/index.ts"),
    "@graftdom/dom": src("dom/src/index.ts"),
  },
};

// IIFE rather than ESM so docs/index.html also works from file://.
await build({
  ...common,
  entryPoints: [join(SITE, "client.tsx")],
  format: "iife",
  outfile: join(DOCS, "app.js"),
});

await build({
  bundle: true,
  minify: true,
  target: "es2022",
  format: "iife",
  globalName: "ReactBaseline",
  define: { "process.env.NODE_ENV": '"production"' },
  stdin: {
    contents: `
      export { createElement, version } from "react";
      export { createRoot } from "react-dom/client";
      export { flushSync } from "react-dom";
    `,
    resolveDir: BASELINE,
  },
  outfile: join(DOCS, "react19.js"),
});

// The side-by-side frames are ES modules: they need a server, not file://.
await buildGallery(join(DOCS, "gallery"), BASELINE);
for (const page of ["gallery", "tests"]) {
  await build({
    ...common,
    entryPoints: [join(SITE, `${page}-page.tsx`)],
    format: "iife",
    outfile: join(DOCS, `${page}.js`),
  });
}

const server = await build({
  ...common,
  entryPoints: [join(SITE, "server.tsx")],
  format: "esm",
  platform: "node",
  write: false,
});
const bundle = Buffer.from(server.outputFiles[0].contents).toString("base64");
const { html } = await import(`data:text/javascript;base64,${bundle}`);

copyFileSync(join(SITE, "styles.css"), join(DOCS, "styles.css"));
copyFileSync(join(SITE, "tokens.css"), join(DOCS, "tokens.css"));

const DESCRIPTION =
  "A drop-in runtime for React 18 and 19 apps: swap your bundler aliases. Benchmarks, library comparisons and test results, losses included.";

const document = (file, title, body, script) =>
  writeFileSync(
    join(DOCS, file),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${DESCRIPTION}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,800&family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="tokens.css">
<link rel="stylesheet" href="styles.css">
</head>
<body>
<div id="root">${body}</div>
<script src="${script}"></script>
</body>
</html>
`,
  );

document("index.html", "Graftdom: a drop-in runtime for React 18 and 19 apps", html, "app.js");
document("gallery.html", "Graftdom: libraries, side by side with React 19", "", "gallery.js");
document("tests.html", "Graftdom: every test, passing and failing", "", "tests.js");
console.log("docs/ built");
