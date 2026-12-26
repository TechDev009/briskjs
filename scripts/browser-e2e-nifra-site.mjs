import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { TEMP_DIR } from "./lib/temp.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NIFRA_ROOT = process.env["NIFRA_ROOT"];
if (!NIFRA_ROOT) {
  console.error("Set NIFRA_ROOT to a nifra checkout.");
  process.exit(1);
}
const SITE_ROOT = join(NIFRA_ROOT, "site");
const ROUTES_DIR = join(SITE_ROOT, "routes");

if (!existsSync(ROUTES_DIR)) {
  console.error(`nifra site routes not found at ${ROUTES_DIR}`);
  process.exit(1);
}

function findChromiumBinary() {
  const envPath = process.env["CHROME_PATH"];
  if (envPath && existsSync(envPath)) return envPath;

  const cacheDir = join(homedir(), "Library/Caches/ms-playwright");
  if (existsSync(cacheDir)) {
    const entries = readdirSync(cacheDir)
      .filter((name) => name.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();
    for (const entry of entries) {
      const candidate = join(
        cacheDir,
        entry,
        "chrome-headless-shell-mac-arm64/chrome-headless-shell",
      );
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

const chromePath = findChromiumBinary();
if (!chromePath) {
  console.error("Chromium binary not found. Set CHROME_PATH or install Playwright Chromium.");
  process.exit(1);
}

const ENGINE_ALIAS = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.edge", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.browser", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@briskjs/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@briskjs/security", join(ROOT, "packages/security/src/index.ts")],
  ["@briskjs/core", join(ROOT, "packages/core/src/index.ts")],
  ["@briskjs/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@briskjs/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const engineAliasPlugin = {
  name: "engine-react-alias",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      const target = ENGINE_ALIAS.get(args.path);
      if (target) return { path: target };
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
      if (args.path.startsWith("node:")) {
        return { path: args.path, namespace: "node-browser-stub" };
      }
      return null;
    });
    b.onLoad({ filter: /.*/, namespace: "node-browser-stub" }, (args) => {
      if (args.path === "node:fs") {
        return { contents: "export const constants = {}; export default {};", loader: "js" };
      }
      if (args.path === "node:fs/promises") {
        return {
          contents:
            "export const open = undefined; export const readlink = undefined; export const realpath = undefined; export const stat = undefined; export default {};",
          loader: "js",
        };
      }
      if (args.path === "node:path") {
        return {
          contents:
            'export const normalize = (p) => p; export const relative = (a, b) => b; export const resolve = (...p) => p.join("/"); export const sep = "/"; export default {};',
          loader: "js",
        };
      }
      return { contents: "export default {};", loader: "js" };
    });
  },
};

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

const imports = ROUTES.map((r, i) => `import Page${i} from ${JSON.stringify(r.file)};`).join("\n");
const list = ROUTES.map(
  (r, i) =>
    `{ name: ${JSON.stringify(r.name)}, Comp: Page${i}, props: ${JSON.stringify(r.props)} }`,
).join(",\n  ");

const ENTRY_CODE = `
import * as React from "react";
import { hydrateRoot, flushSync } from "react-dom/client";
import { renderToString } from "react-dom/server";
${imports}

const SECURITY_POLICY = {
  allowedUrlSchemes: new Set(["http", "https", "mailto", "tel"]),
  allowUnsafeDataUrls: false,
  strictThrowOnViolation: true,
  trustedHtmlSanitizer: (raw) => raw,
};

const pages = [
  ${list}
];

const pageErrors = [];
window.addEventListener("error", (ev) => pageErrors.push(ev.message || "error"));
window.addEventListener("unhandledrejection", (ev) => pageErrors.push(String(ev.reason)));

const results = [];

for (const p of pages) {
  const recoverableErrors = [];
  try {
    const el = React.createElement(p.Comp, p.props);
    const ssrHtml = renderToString(el, { securityPolicy: SECURITY_POLICY });

    const host = document.createElement("div");
    host.innerHTML = ssrHtml;
    document.body.appendChild(host);

    const preH1 = host.querySelector("h1");
    const preLink = host.querySelector("a");
    const preSvg = host.querySelector("svg");
    const preNodeCount = host.querySelectorAll("*").length;

    const root = hydrateRoot(host, el, {
      securityPolicy: SECURITY_POLICY,
      onRecoverableError: (err) => recoverableErrors.push(String(err)),
    });
    flushSync(() => {});

    const postH1 = host.querySelector("h1");
    const postLink = host.querySelector("a");
    const postSvg = host.querySelector("svg");
    const postNodeCount = host.querySelectorAll("*").length;

    const h1Reused = preH1 === null ? postH1 === null : preH1 === postH1;
    const linkReused = preLink === null ? postLink === null : preLink === postLink;
    const svgReused = preSvg === null ? postSvg === null : preSvg === postSvg;

    let extraCheckOk = true;
    let extraNote = "";
    if (p.name === "index.tsx") {
      const radioAuto = host.querySelector("#demo-auto");
      const radio2 = host.querySelector("#demo-2");
      const svgEl = host.querySelector("svg");
      const hasStrokeWidth = svgEl ? svgEl.getAttribute("stroke-width") === "2" : false;
      const defaultCheckedOk = radioAuto ? radioAuto.checked === true : false;
      if (radio2) radio2.click();
      const switchedOk = radio2 ? radio2.checked === true && !radioAuto?.checked : false;
      extraCheckOk = hasStrokeWidth && defaultCheckedOk && switchedOk;
      extraNote = \`strokeW=\${hasStrokeWidth} defChk=\${defaultCheckedOk} sw=\${switchedOk}\`;
    }

    flushSync(() => root.unmount());
    host.remove();

    const passed =
      recoverableErrors.length === 0 &&
      h1Reused &&
      linkReused &&
      svgReused &&
      preNodeCount === postNodeCount &&
      extraCheckOk;

    results.push({
      Route: p.name,
      Nodes: postNodeCount,
      Reused: h1Reused && linkReused && svgReused,
      Recoverable: recoverableErrors.length,
      Extra: extraNote || "-",
      Status: passed ? "PASS" : "FAIL",
      ...(recoverableErrors.length > 0 ? { Errors: recoverableErrors.slice(0, 3) } : {}),
    });
  } catch (err) {
    results.push({
      Route: p.name,
      Nodes: 0,
      Reused: false,
      Recoverable: 1,
      Extra: String(err?.message || err),
      Status: "FAIL",
    });
  }
}

const pre = document.createElement("pre");
pre.id = "__NIFRA_HYDRATE_RESULT__";
pre.textContent = JSON.stringify({ results, pageErrors });
document.body.appendChild(pre);
`;

const bundle = await build({
  stdin: { contents: ENTRY_CODE, resolveDir: SITE_ROOT, loader: "tsx" },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  jsxImportSource: "react",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  plugins: [engineAliasPlugin],
});

const js = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const htmlFile = join(TEMP_DIR, `nifra-site-hydrate-${process.pid}.html`);
writeFileSync(
  htmlFile,
  `<!doctype html><html><head><meta charset="utf-8"><title>Nifra Site Live Hydrate E2E</title></head><body><script>${js}</script></body></html>`,
  "utf8",
);

let stdout = "";
let stderr = "";
try {
  const exit = await new Promise((res, rej) => {
    const child = spawn(
      chromePath,
      [
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--virtual-time-budget=10000",
        "--dump-dom",
        pathToFileURL(htmlFile).href,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (c) => {
      stdout += c.toString();
    });
    child.stderr.on("data", (c) => {
      stderr += c.toString();
    });
    child.once("error", rej);
    child.once("close", res);
  });
  if (exit !== 0 && !stdout.includes("__NIFRA_HYDRATE_RESULT__")) {
    throw new Error(`Chromium exited with code ${exit}: ${stderr}`);
  }
} finally {
  rmSync(htmlFile, { force: true });
}

const match = stdout.match(/<pre id="__NIFRA_HYDRATE_RESULT__">([\s\S]*?)<\/pre>/);
if (!match) {
  console.error("Failed to extract __NIFRA_HYDRATE_RESULT__ from Chromium DOM output.");
  if (stderr) console.error(stderr);
  process.exit(1);
}

const decoded = match[1]
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&amp;/g, "&");

const { results, pageErrors } = JSON.parse(decoded);

console.log("\n=== Live Chromium hydrateRoot E2E: Unmodified nifra/site on @briskjs ===");
console.table(results);
const passed = results.filter((r) => r.Status === "PASS").length;
console.log(
  `${passed}/${results.length} routes hydrated cleanly with DOM node reuse (${pageErrors.length} page errors).`,
);
if (pageErrors.length > 0) {
  console.error("\n[PAGE ERRORS]", pageErrors);
}
process.exit(passed === results.length && pageErrors.length === 0 ? 0 : 1);
