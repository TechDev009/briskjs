import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { TEMP_DIR } from "./lib/temp.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REACT_BASELINE_DIR = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";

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

if (!existsSync(join(REACT_BASELINE_DIR, "node_modules/react"))) {
  console.error(`Stock React 19 baseline not found at ${REACT_BASELINE_DIR}.`);
  process.exit(1);
}

const ENGINE_ALIAS = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["scheduler", join(ROOT, "harness/dual-run/src/shims/scheduler.ts")],
  ["@briskjs/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@briskjs/security", join(ROOT, "packages/security/src/index.ts")],
  ["@briskjs/core", join(ROOT, "packages/core/src/index.ts")],
  ["@briskjs/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@briskjs/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const REACT_ALIAS = new Map([
  ["react/jsx-runtime", join(REACT_BASELINE_DIR, "node_modules/react/jsx-runtime.js")],
  ["react/jsx-dev-runtime", join(REACT_BASELINE_DIR, "node_modules/react/jsx-dev-runtime.js")],
  ["react", join(REACT_BASELINE_DIR, "node_modules/react/index.js")],
  ["react-dom/client", join(REACT_BASELINE_DIR, "node_modules/react-dom/client.js")],
  ["react-dom", join(REACT_BASELINE_DIR, "node_modules/react-dom/index.js")],
  ["scheduler", join(REACT_BASELINE_DIR, "node_modules/scheduler/index.js")],
]);

function makeAliasPlugin(name, map) {
  return {
    name,
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        const target = map.get(args.path);
        if (target) return { path: target };
        return null;
      });
    },
  };
}

function makeBundleSource(globalName) {
  return `
    import * as React from "react";
    import { createRoot } from "react-dom/client";
    import { flushSync } from "react-dom";
    import { motion, MotionConfig } from "framer-motion";
    window.${globalName} = { React, createRoot, flushSync, motion, MotionConfig };
  `;
}

const [engineBundle, reactBundle] = await Promise.all([
  build({
    stdin: { contents: makeBundleSource("__FM_ENGINE__"), resolveDir: ROOT, loader: "js" },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
    plugins: [makeAliasPlugin("engine-alias", ENGINE_ALIAS)],
  }),
  build({
    stdin: { contents: makeBundleSource("__FM_REACT__"), resolveDir: ROOT, loader: "js" },
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
    plugins: [makeAliasPlugin("react-alias", REACT_ALIAS)],
  }),
]);

const engineJs = engineBundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const reactJs = reactBundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const RUNNER_JS = `
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFrames = (n = 6) => new Promise((res) => {
    let done = false;
    const finish = () => { if (!done) { done = true; res(); } };
    const t = setTimeout(finish, 400);
    let left = n;
    const step = () => {
      if (done) return;
      if ((left -= 1) <= 0) { clearTimeout(t); finish(); }
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });

  async function runCase(lib, { useMotionConfig = false } = {}) {
    const { React, createRoot, flushSync, motion, MotionConfig } = lib;
    const h = React.createElement;
    const renders = [];
    function Box() {
      const [active, setActive] = React.useState(false);
      renders.push(active);
      const inner = h("div", null,
        h("button", { id: "btn", onClick: () => setActive(true) }, "Go"),
        h(motion.div, {
          id: "box",
          initial: { opacity: 0.4, x: 0 },
          animate: { opacity: active ? 1 : 0.4, x: active ? 40 : 0 },
          transition: { duration: 0 },
        }, "Anim"),
      );
      return useMotionConfig ? h(MotionConfig, { reducedMotion: "always" }, inner) : inner;
    }
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    flushSync(() => root.render(h(Box, null)));
    await wait(60);
    await waitFrames(4);
    const initStyle = host.querySelector("#box")?.getAttribute("style") || "";
    host.querySelector("#btn").click();
    flushSync(() => {});
    await wait(200);
    await waitFrames(6);
    const el = host.querySelector("#box");
    const finalStyle = el ? (el.getAttribute("style") || "") : "";
    const finalOpacity = el ? getComputedStyle(el).opacity : null;
    const finalTransform = el ? el.style.transform : "";
    flushSync(() => root.unmount());
    host.remove();
    return {
      passed: Number(finalOpacity) >= 0.99 && finalTransform.includes("40px"),
      renders,
      initStyle,
      finalStyle,
      finalOpacity,
      finalTransform,
    };
  }

  const out = {
    reactDefault: await runCase(window.__FM_REACT__),
    engineDefault: await runCase(window.__FM_ENGINE__),
    reactMotionConfig: await runCase(window.__FM_REACT__, { useMotionConfig: true }),
    engineMotionConfig: await runCase(window.__FM_ENGINE__, { useMotionConfig: true }),
  };

  const pre = document.createElement("pre");
  pre.id = "__FM_COMPARE_RESULT__";
  pre.textContent = JSON.stringify(out, null, 2);
  document.body.appendChild(pre);
})();
`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>framer-motion React 19 vs @briskjs</title><style>body{font-family:monospace;padding:16px;background:#111;color:#eee}</style></head><body><h2>framer-motion: React 19 vs @briskjs</h2><script>${reactJs}</script><script>${engineJs}</script><script>${RUNNER_JS}</script></body></html>`;

const realClockFile = join(ROOT, "fm-compare.html");
writeFileSync(realClockFile, html, "utf8");

const htmlFile = join(TEMP_DIR, `react-new-fm-compare-${process.pid}.html`);
writeFileSync(htmlFile, html, "utf8");

try {
  let stdout = "";
  let stderr = "";
  const exit = await new Promise((res, rej) => {
    const child = spawn(
      chromePath,
      [
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--virtual-time-budget=8000",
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

  const match = stdout.match(/<pre id="__FM_COMPARE_RESULT__">([\s\S]*?)<\/pre>/);
  if (!match) {
    throw new Error(`Virtual-time run failed (exit ${exit}): ${stderr}`);
  }
  const decoded = match[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
  const vt = JSON.parse(decoded);

  console.log("\n=== Headless Chromium Virtual-Time Control: Stock React 19 vs @briskjs ===");
  console.table([
    {
      Runtime: "React 19 (default)",
      Renders: vt.reactDefault.renders.join(","),
      Opacity: vt.reactDefault.finalOpacity,
      Transform: vt.reactDefault.finalTransform,
      Pass: vt.reactDefault.passed,
    },
    {
      Runtime: "@briskjs (default)",
      Renders: vt.engineDefault.renders.join(","),
      Opacity: vt.engineDefault.finalOpacity,
      Transform: vt.engineDefault.finalTransform,
      Pass: vt.engineDefault.passed,
    },
    {
      Runtime: "React 19 (MotionConfig)",
      Renders: vt.reactMotionConfig.renders.join(","),
      Opacity: vt.reactMotionConfig.finalOpacity,
      Transform: vt.reactMotionConfig.finalTransform,
      Pass: vt.reactMotionConfig.passed,
    },
    {
      Runtime: "@briskjs (MotionConfig)",
      Renders: vt.engineMotionConfig.renders.join(","),
      Opacity: vt.engineMotionConfig.finalOpacity,
      Transform: vt.engineMotionConfig.finalTransform,
      Pass: vt.engineMotionConfig.passed,
    },
  ]);

  const parity =
    vt.reactDefault.finalOpacity === vt.engineDefault.finalOpacity &&
    vt.reactDefault.finalTransform === vt.engineDefault.finalTransform &&
    vt.reactMotionConfig.finalOpacity === vt.engineMotionConfig.finalOpacity &&
    vt.reactMotionConfig.finalTransform === vt.engineMotionConfig.finalTransform;

  console.log(`\nReact 19 vs @briskjs virtual-time parity: ${parity ? "IDENTICAL" : "DIFF"}`);
  console.log(
    `Real-clock browser page saved to: ${realClockFile} (open it in Brave/Firefox/Chrome to verify live rAF).`,
  );
  process.exit(parity ? 0 : 1);
} finally {
  rmSync(htmlFile, { force: true });
}
