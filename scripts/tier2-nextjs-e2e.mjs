import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NEXT_DIR = process.env["BRISKJS_NEXT_DIR"] ?? join(homedir(), ".cache/briskjs-next-e2e");

if (!existsSync(join(NEXT_DIR, "node_modules/next"))) {
  console.error(
    `Next.js not found at ${NEXT_DIR}. Install it first:\n` +
      `  mkdir -p ${NEXT_DIR} && cd ${NEXT_DIR} && npm init -y && npm install next react react-dom`,
  );
  process.exit(1);
}

const appDir = join(NEXT_DIR, "app");
const dashDir = join(appDir, "dashboard");
mkdirSync(dashDir, { recursive: true });

const nextConfig = `import { dirname, join } from "node:path";

const ROOT = ${JSON.stringify(ROOT)};

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack(config, { isServer }) {
    // Alias both user imports AND Next.js's internal compiled react/react-dom runtime to @briskjs/*.
    if (!isServer) {
      const reactJsx = join(ROOT, "packages/core/dist/jsx-runtime.js");
      const reactCompat = join(ROOT, "packages/compat/dist/index.js");
      const reactDomClient = join(ROOT, "packages/dom/dist/client.js");
      const reactDomServer = join(ROOT, "packages/dom/dist/server.js");
      const reactDom = join(ROOT, "packages/dom/dist/index.js");

      config.resolve.alias = {
        ...config.resolve.alias,
        "react/jsx-runtime$": reactJsx,
        "react/jsx-dev-runtime$": reactJsx,
        "react$": reactCompat,
        "react-dom/client$": reactDomClient,
        "react-dom/server$": reactDomServer,
        "react-dom$": reactDom,
        "@briskjs/shared": join(ROOT, "packages/shared/dist/index.js"),
        "@briskjs/security": join(ROOT, "packages/security/dist/index.js"),
        "@briskjs/core": join(ROOT, "packages/core/dist/index.js"),
        "@briskjs/dom": join(ROOT, "packages/dom/dist/index.js"),
        "@briskjs/compat": join(ROOT, "packages/compat/dist/index.js"),
      };

      const replacements = [
        [/next[\\/]dist[\\/]compiled[\\/]react(?:-experimental)?[\\/]jsx-(?:dev-)?runtime\\.js$/, reactJsx],
        [/next[\\/]dist[\\/]compiled[\\/]react(?:-experimental)?[\\/]index\\.js$/, reactCompat],
        [/next[\\/]dist[\\/]compiled[\\/]react-dom(?:-experimental)?[\\/]client\\.js$/, reactDomClient],
        [/next[\\/]dist[\\/]compiled[\\/]react-dom(?:-experimental)?[\\/]index\\.js$/, reactDom],
      ];

      config.plugins.push({
        apply(compiler) {
          compiler.hooks.normalModuleFactory.tap("ReplaceNextCompiledReact", (nmf) => {
            nmf.hooks.afterResolve.tap("ReplaceNextCompiledReact", (data) => {
              const res = data.createData?.resource || "";
              for (const [re, target] of replacements) {
                if (re.test(res)) {
                  data.createData.resource = target;
                  data.createData.userRequest = target;
                  data.createData.context = dirname(target);
                  return;
                }
              }
            });
          });
        },
      });
    }
    return config;
  },
};

export default nextConfig;
`;

const layoutJsx = `export const metadata = {
  title: "BriskJS Next.js 16 App Router E2E",
  description: "Tier 2 compatibility harness",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
`;

const interactiveJsx = `"use client";

import React, {
  Activity,
  ViewTransition,
  addTransitionType,
  startTransition,
  useActionState,
  useEffect,
  useId,
  useOptimistic,
  useState,
} from "react";

export default function InteractiveDemo() {
  const id = useId();
  const [count, setCount] = useState(0);
  const [tab, setTab] = useState("a");
  const [effectRuns, setEffectRuns] = useState(0);
  const [optCount, addOpt] = useOptimistic(count);
  const [actionState, dispatch, pending] = useActionState(
    async (prev) => prev + 1,
    0,
  );

  useEffect(() => {
    setEffectRuns((n) => n + 1);
  }, [tab]);

  function switchTab() {
    startTransition(() => {
      addTransitionType("tab-switch");
      setTab((t) => (t === "a" ? "b" : "a"));
    });
  }

  return (
    <section id={id}>
      <p id="counts">
        count={count} opt={optCount} action={actionState} pending={String(pending)} effects={effectRuns}
      </p>
      <button
        id="inc-btn"
        type="button"
        onClick={() => {
          startTransition(() => {
            addOpt(count + 1);
            setCount((c) => c + 1);
          });
        }}
      >
        Increment
      </button>
      <button id="act-btn" type="button" onClick={() => dispatch()}>
        Run Action
      </button>
      <button id="tab-btn" type="button" onClick={switchTab}>
        Switch Tab
      </button>
      <ViewTransition name="demo-panel">
        <Activity mode={tab === "a" ? "visible" : "hidden"}>
          <div id="panel-a">Panel A</div>
        </Activity>
        <Activity mode={tab === "b" ? "visible" : "hidden"}>
          <div id="panel-b">Panel B</div>
        </Activity>
      </ViewTransition>
    </section>
  );
}
`;

const pageJsx = `import Link from "next/link";
import InteractiveDemo from "./interactive";

export default function HomePage() {
  return (
    <div>
      <h1>BriskJS + Next.js App Router</h1>
      <Link href="/dashboard">Go to Dashboard</Link>
      <InteractiveDemo />
    </div>
  );
}
`;

const loadingJsx = `export default function Loading() {
  return <p id="route-loading">Loading route...</p>;
}
`;

const errorJsx = `"use client";

export default function ErrorPage({ error, reset }) {
  return (
    <div id="route-error">
      <p>{error?.message ?? "Unexpected error"}</p>
      <button type="button" onClick={() => reset()}>
        Retry
      </button>
    </div>
  );
}
`;

const dashboardJsx = `import Link from "next/link";
import { cache } from "react";

const loadGreeting = cache(() => "Dashboard loaded via Next.js App Router");

export default function DashboardPage() {
  return (
    <div>
      <h2>{loadGreeting()}</h2>
      <Link href="/">Back Home</Link>
    </div>
  );
}
`;

writeFileSync(join(NEXT_DIR, "next.config.mjs"), nextConfig, "utf8");
writeFileSync(join(appDir, "layout.jsx"), layoutJsx, "utf8");
writeFileSync(join(appDir, "interactive.jsx"), interactiveJsx, "utf8");
writeFileSync(join(appDir, "page.jsx"), pageJsx, "utf8");
writeFileSync(join(appDir, "loading.jsx"), loadingJsx, "utf8");
writeFileSync(join(appDir, "error.jsx"), errorJsx, "utf8");
writeFileSync(join(dashDir, "page.jsx"), dashboardJsx, "utf8");

console.log(`\nScaffolding complete in ${NEXT_DIR}. Running next build --webpack...`);
const buildRes = spawnSync(join(NEXT_DIR, "node_modules/.bin/next"), ["build", "--webpack"], {
  cwd: NEXT_DIR,
  stdio: "inherit",
  env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
});

if ((buildRes.status ?? 1) !== 0) {
  process.exit(buildRes.status ?? 1);
}

const chunksDir = join(NEXT_DIR, ".next/static/chunks");
let mainAppHasBriskJS = false;
let mainHasBriskJS = false;
let foundStockReactDom = false;
const summary = [];
for (const entry of readdirSync(chunksDir, { withFileTypes: true })) {
  const file = entry.name;
  if (!entry.isFile() || !file.endsWith(".js")) continue;
  const fullPath = join(chunksDir, file);
  const text = readFileSync(fullPath, "utf8");
  const stockReactDom = text.includes("react-dom.production");
  const briskjs =
    text.includes("Invalid hook call:") ||
    text.includes("@briskjs/dom") ||
    text.includes("setStrictModeDoubleInvoke");
  if (stockReactDom) foundStockReactDom = true;
  if (file.startsWith("main-app-") && briskjs) mainAppHasBriskJS = true;
  if (file.startsWith("main-") && !file.startsWith("main-app-") && briskjs) mainHasBriskJS = true;
  summary.push({
    Chunk: file,
    Size: `${Math.round(text.length / 1024)}K`,
    StockReactDOM: stockReactDom,
    BriskJS: briskjs,
  });
}

console.log("\n=== Tier 2.5 Next.js 16.5.3 Client Chunk Audit ===");
console.table(summary);

if (foundStockReactDom || !mainAppHasBriskJS || !mainHasBriskJS) {
  console.error(
    `Chunk audit failed: foundStockReactDom=${foundStockReactDom} mainAppHasBriskJS=${mainAppHasBriskJS} mainHasBriskJS=${mainHasBriskJS}`,
  );
  process.exit(1);
}

console.log(
  "PASS: Zero stock react-dom runtime chunks; both main-app-*.js and main-*.js run on @briskjs.",
);
process.exit(0);
