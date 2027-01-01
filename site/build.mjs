// Builds docs/ from site/. The page is server-rendered and hydrated by BriskJS itself.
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
  jsxImportSource: "@briskjs/core",
  alias: {
    react: src("compat/src/index.ts"),
    "react-dom": src("dom/src/client.ts"),
    "react-dom/client": src("dom/src/client.ts"),
    "react-dom/server": src("dom/src/server.ts"),
    "@briskjs/core/jsx-runtime": src("core/src/jsx-runtime.ts"),
    "@briskjs/shared": src("shared/src/index.ts"),
    "@briskjs/security": src("security/src/index.ts"),
    "@briskjs/core": src("core/src/index.ts"),
    "@briskjs/dom": src("dom/src/index.ts"),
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
const { html, galleryHtml, testsHtml } = await import(`data:text/javascript;base64,${bundle}`);

copyFileSync(join(SITE, "styles.css"), join(DOCS, "styles.css"));
copyFileSync(join(SITE, "tokens.css"), join(DOCS, "tokens.css"));
copyFileSync(join(SITE, "og.jpg"), join(DOCS, "og.jpg"));

const SITE_URL = "https://techdev009.github.io/briskjs";
const OG_IMAGE = `${SITE_URL}/og.jpg`;
const OG_ALT =
  "BriskJS: React, without the weight. 2.3x smaller gzipped client, 10.1x faster row swap, 130/130 library demos identical, 771/798 React DOM tests passing.";

const document = ({ file, path, title, description, body, script }) => {
  const url = path ? `${SITE_URL}/${path}` : `${SITE_URL}/`;
  return writeFileSync(
    join(DOCS, file),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="theme-color" content="#06080f">
<link rel="canonical" href="${url}">
<meta property="og:site_name" content="BriskJS">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:type" content="website">
<meta property="og:image" content="${OG_IMAGE}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${OG_ALT}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${OG_IMAGE}">
<meta name="twitter:image:alt" content="${OG_ALT}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='9' fill='%235b8cff'/%3E%3Cpath d='M18.5 4.5 8 18h7l-2 9.5L24 13.5h-7z' fill='%2306080f'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400;500&display=swap">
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
};

const PAGES = [
  {
    file: "index.html",
    path: "",
    title: "BriskJS: a drop-in runtime for React 18 and 19 apps",
    description:
      "A drop-in runtime for React 18 and 19 apps: swap your bundler aliases. Benchmarks, library comparisons and test results, losses included.",
    body: html,
    script: "app.js",
  },
  {
    file: "gallery.html",
    path: "gallery.html",
    title: "BriskJS: libraries, side by side with React 19",
    description:
      "130 React library demos built twice — on React 19 and on BriskJS — running live side by side and compared in Chromium and Firefox.",
    body: galleryHtml,
    script: "gallery.js",
  },
  {
    file: "tests.html",
    path: "tests.html",
    title: "BriskJS: every test, passing and failing",
    description:
      "Every upstream React DOM conformance test run against BriskJS, listed by name with a written reason for each remaining failure.",
    body: testsHtml,
    script: "tests.js",
  },
];

for (const page of PAGES) {
  document(page);
}

writeFileSync(
  join(DOCS, "robots.txt"),
  `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
);

const sitemapUrls = PAGES.map(
  (page) => `  <url><loc>${page.path ? `${SITE_URL}/${page.path}` : `${SITE_URL}/`}</loc></url>`,
).join("\n");
writeFileSync(
  join(DOCS, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapUrls}\n</urlset>\n`,
);

console.log("docs/ built");
