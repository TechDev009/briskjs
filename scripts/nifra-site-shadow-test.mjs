import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NIFRA_ROOT = process.env["NIFRA_ROOT"] ?? resolve(ROOT, "../nifra");
const SITE_ROOT = join(NIFRA_ROOT, "site");
const ROUTES_DIR = join(SITE_ROOT, "routes");

if (!existsSync(ROUTES_DIR)) {
  console.error(
    `nifra site routes not found at ${ROUTES_DIR}. Set NIFRA_ROOT to your local nifra checkout.`,
  );
  process.exit(1);
}

const REACT_ROOT = existsSync(join(SITE_ROOT, "node_modules/react"))
  ? join(SITE_ROOT, "node_modules")
  : join(NIFRA_ROOT, "node_modules");

const ENGINE_ALIAS = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.edge", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.browser", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@graftdom/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@graftdom/security", join(ROOT, "packages/security/src/index.ts")],
  ["@graftdom/core", join(ROOT, "packages/core/src/index.ts")],
  ["@graftdom/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@graftdom/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const REACT_ALIAS = new Map([
  ["react/jsx-runtime", join(REACT_ROOT, "react/jsx-runtime.js")],
  ["react/jsx-dev-runtime", join(REACT_ROOT, "react/jsx-dev-runtime.js")],
  ["react", join(REACT_ROOT, "react/index.js")],
  ["react-dom/client", join(REACT_ROOT, "react-dom/client.js")],
  ["react-dom/server", join(REACT_ROOT, "react-dom/server.node.js")],
  ["react-dom/server.browser", join(REACT_ROOT, "react-dom/server.browser.js")],
  ["react-dom", join(REACT_ROOT, "react-dom/index.js")],
]);

function makePlugin(name, aliasMap) {
  return {
    name,
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        const hit = aliasMap.get(args.path);
        if (hit) return { path: hit };
        // Read-only resolution of @nifrajs/* workspace sources
        if (args.path === "@nifrajs/web-react/router") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/router.ts") };
        }
        if (args.path === "@nifrajs/web-react/client") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/client.ts") };
        }
        if (args.path === "@nifrajs/web-react/await") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/await.ts") };
        }
        if (args.path === "@nifrajs/web-react/island") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/island.ts") };
        }
        if (args.path === "@nifrajs/web-react/image") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/image.ts") };
        }
        if (args.path === "@nifrajs/web-react/content") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/content.ts") };
        }
        if (args.path === "@nifrajs/web-react/i18n") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/i18n.ts") };
        }
        if (args.path === "@nifrajs/web-react") {
          return { path: join(NIFRA_ROOT, "packages/web-react/src/index.ts") };
        }
        if (args.path === "@nifrajs/web/client") {
          return { path: join(NIFRA_ROOT, "packages/web/src/client.ts") };
        }
        if (args.path === "@nifrajs/web/islands") {
          return { path: join(NIFRA_ROOT, "packages/web/src/islands.ts") };
        }
        if (args.path === "@nifrajs/web") {
          return { path: join(NIFRA_ROOT, "packages/web/src/index.ts") };
        }
        if (args.path === "@nifrajs/core") {
          return { path: join(NIFRA_ROOT, "packages/core/src/index.ts") };
        }
        return null;
      });
    },
  };
}

const ROUTES = [
  { name: "index.tsx", file: join(ROUTES_DIR, "index.tsx"), props: { data: {} } },
  { name: "about.tsx", file: join(ROUTES_DIR, "about.tsx"), props: { data: {} } },
  { name: "contact.tsx", file: join(ROUTES_DIR, "contact.tsx"), props: { data: {} } },
  { name: "privacy.tsx", file: join(ROUTES_DIR, "privacy.tsx"), props: { data: {} } },
  { name: "terms.tsx", file: join(ROUTES_DIR, "terms.tsx"), props: { data: {} } },
  { name: "_404.tsx", file: join(ROUTES_DIR, "_404.tsx"), props: { data: {} } },
  { name: "onboard.tsx", file: join(ROUTES_DIR, "onboard.tsx"), props: { data: {} } },
  { name: "benchmarks.tsx", file: join(ROUTES_DIR, "benchmarks.tsx"), props: { data: {} } },
  {
    name: "frameworks.tsx",
    file: join(ROUTES_DIR, "frameworks.tsx"),
    props: { data: { greeting: "Hello from Nifra" } },
  },
  {
    name: "play.tsx",
    file: join(ROUTES_DIR, "play.tsx"),
    props: { data: { examples: [] } },
  },
];

function makeRunnerSource(label) {
  const imports = ROUTES.map((r, i) => `import Page${i} from ${JSON.stringify(r.file)};`).join(
    "\n",
  );
  const list = ROUTES.map(
    (r, i) =>
      `{ name: ${JSON.stringify(r.name)}, Comp: Page${i}, props: ${JSON.stringify(r.props)} }`,
  ).join(",\n  ");
  return `
import * as React from "react";
import { renderToString } from "react-dom/server";
${imports}

const pages = [
  ${list}
];

const opts =
  ${JSON.stringify(label)} === "engine"
    ? {
        securityPolicy: {
          allowedUrlSchemes: new Set(["http", "https", "mailto", "tel"]),
          allowUnsafeDataUrls: false,
          strictThrowOnViolation: true,
          trustedHtmlSanitizer: (raw) => raw,
        },
      }
    : undefined;

const out = {};
for (const p of pages) {
  try {
    // Warm up once
    const first = renderToString(React.createElement(p.Comp, p.props), opts);
    const iters = 20;
    const t0 = performance.now();
    for (let i = 0; i < iters; i += 1) {
      renderToString(React.createElement(p.Comp, p.props), opts);
    }
    const ms = (performance.now() - t0) / iters;
    out[p.name] = { ok: true, html: first, bytes: first.length, ms };
  } catch (err) {
    out[p.name] = { ok: false, error: String(err?.stack || err) };
  }
}
process.stdout.write(JSON.stringify({ label: ${JSON.stringify(label)}, out }));
`;
}

function runBundle(label, aliasMap) {
  const tmpFile = join(ROOT, `.nifra-site-${label}-${process.pid}.tmp.mjs`);
  return build({
    stdin: { contents: makeRunnerSource(label), resolveDir: SITE_ROOT, loader: "tsx" },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    jsx: "automatic",
    jsxImportSource: "react",
    define: { "process.env.NODE_ENV": '"production"' },
    banner: {
      js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);',
    },
    outfile: tmpFile,
    logLevel: "silent",
    plugins: [makePlugin(`site-${label}`, aliasMap)],
  })
    .then(() => {
      const res = spawnSync(process.execPath, [tmpFile], {
        cwd: ROOT,
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
      if (res.status !== 0) {
        throw new Error(`${label} failed (exit ${res.status}): ${res.stderr}`);
      }
      return JSON.parse(res.stdout);
    })
    .finally(() => {
      rmSync(tmpFile, { force: true });
    });
}

function firstDiff(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) {
      return {
        index: i,
        react: a.slice(Math.max(0, i - 25), i + 55),
        engine: b.slice(Math.max(0, i - 25), i + 55),
      };
    }
  }
  if (a.length !== b.length) {
    return {
      index: len,
      react: a.slice(len, len + 55),
      engine: b.slice(len, len + 55),
    };
  }
  return null;
}

const [reactRes, engineRes] = await Promise.all([
  runBundle("react19", REACT_ALIAS),
  runBundle("engine", ENGINE_ALIAS),
]);

const rows = [];
let diffs = 0;
let errors = 0;

for (const r of ROUTES) {
  const rr = reactRes.out[r.name];
  const er = engineRes.out[r.name];
  if (!rr?.ok || !er?.ok) {
    errors += 1;
    rows.push({
      Route: r.name,
      "React bytes": rr?.bytes ?? "ERR",
      "@graftdom bytes": er?.bytes ?? "ERR",
      "React ms": rr?.ms?.toFixed(3) ?? "ERR",
      "@graftdom ms": er?.ms?.toFixed(3) ?? "ERR",
      Parity: "ERROR",
    });
    if (!rr?.ok) console.error(`\n[REACT ERROR] ${r.name}:`, rr?.error);
    if (!er?.ok) console.error(`\n[ENGINE ERROR] ${r.name}:`, er?.error);
    continue;
  }
  const diff = firstDiff(rr.html, er.html);
  if (diff !== null) {
    diffs += 1;
    console.error(`\n[HTML DIFF] ${r.name} at char ${diff.index}:`);
    console.error("  react19:", JSON.stringify(diff.react));
    console.error("  @graftdom:", JSON.stringify(diff.engine));
  }
  rows.push({
    Route: r.name,
    "React bytes": rr.bytes,
    "@graftdom bytes": er.bytes,
    "React ms": rr.ms.toFixed(3),
    "@graftdom ms": er.ms.toFixed(3),
    Parity: diff === null ? "EXACT" : `DIFF@${diff.index}`,
  });
}

console.log("\n=== Nifra Website SSR Parity & Speed: Stock React 19 vs @graftdom ===");
console.table(rows);
console.log(
  `${ROUTES.length - diffs - errors}/${ROUTES.length} routes rendered byte-for-byte identical (${diffs} diffs, ${errors} errors).`,
);
process.exit(diffs > 0 || errors > 0 ? 1 : 0);
