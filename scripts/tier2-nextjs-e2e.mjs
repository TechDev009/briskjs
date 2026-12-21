import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NEXT_DIR = process.env["REACTANT_NEXT_DIR"] ?? "/tmp/reactant-next-e2e";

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

const nextConfig = `import { join } from "node:path";

const ROOT = ${JSON.stringify(ROOT)};

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  webpack(config, { isServer }) {
    // Alias client runtime directly to @reactant/* so Next.js 16 App Router runs on Reactant.
    if (!isServer) {
      config.resolve.alias = {
        ...config.resolve.alias,
        "react/jsx-runtime$": join(ROOT, "packages/core/dist/jsx-runtime.js"),
        "react/jsx-dev-runtime$": join(ROOT, "packages/core/dist/jsx-runtime.js"),
        "react$": join(ROOT, "packages/compat/dist/index.js"),
        "react-dom/client$": join(ROOT, "packages/dom/dist/client.js"),
        "react-dom/server$": join(ROOT, "packages/dom/dist/server.js"),
        "react-dom$": join(ROOT, "packages/dom/dist/index.js"),
        "@reactant/shared": join(ROOT, "packages/shared/dist/index.js"),
        "@reactant/security": join(ROOT, "packages/security/dist/index.js"),
        "@reactant/core": join(ROOT, "packages/core/dist/index.js"),
        "@reactant/dom": join(ROOT, "packages/dom/dist/index.js"),
        "@reactant/compat": join(ROOT, "packages/compat/dist/index.js"),
      };
    }
    return config;
  },
};

export default nextConfig;
`;

const layoutJsx = `export const metadata = {
  title: "Reactant Next.js 16 App Router E2E",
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
      <h1>Reactant + Next.js App Router</h1>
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

process.exit(buildRes.status ?? 1);
