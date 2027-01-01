import { spawn } from "node:child_process";
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { TEMP_DIR } from "./lib/temp.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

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

const ALIAS_MAP = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@briskjs/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@briskjs/security", join(ROOT, "packages/security/src/index.ts")],
  ["@briskjs/core", join(ROOT, "packages/core/src/index.ts")],
  ["@briskjs/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@briskjs/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const engineAliasPlugin = {
  name: "engine-gap-alias",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      const target = ALIAS_MAP.get(args.path);
      if (target) return { path: target };
      return null;
    });
  },
};

const ENTRY_CODE = `
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as ReactDOMServer from "react-dom/server";
import {
  DEFAULT_SECURITY_POLICY,
  STRICT_SECURITY_POLICY,
  SecurityViolationError,
} from "@briskjs/security";

const h = React.createElement;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function mount(node, options) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = ReactDOMClient.createRoot(host, options);
  ReactDOM.flushSync(() => root.render(node));
  return {
    host,
    root,
    cleanup() {
      ReactDOM.flushSync(() => root.unmount());
      host.remove();
    },
  };
}

const CASES = [
  {
    name: "Security strict policy blocks data: outside <img> and blob: URLs",
    async run() {
      const dataUrl = "data:text/html,hi";
      const blobUrl = "blob:https://example.test/12345";
      let dataBlocked = false;
      let blobBlocked = false;

      const h1 = document.createElement("div");
      document.body.appendChild(h1);
      const r1 = ReactDOMClient.createRoot(h1, { securityPolicy: STRICT_SECURITY_POLICY });
      try {
        ReactDOM.flushSync(() => r1.render(h("a", { href: dataUrl })));
      } catch (err) {
        dataBlocked = err instanceof SecurityViolationError || String(err).includes("data:");
      } finally {
        ReactDOM.flushSync(() => r1.unmount());
        h1.remove();
      }

      const h2 = document.createElement("div");
      document.body.appendChild(h2);
      const r2 = ReactDOMClient.createRoot(h2, { securityPolicy: STRICT_SECURITY_POLICY });
      try {
        ReactDOM.flushSync(() => r2.render(h("img", { src: blobUrl })));
      } catch (err) {
        blobBlocked = err instanceof SecurityViolationError || String(err).includes("blob:");
      } finally {
        ReactDOM.flushSync(() => r2.unmount());
        h2.remove();
      }

      return { passed: dataBlocked && blobBlocked, dataBlocked, blobBlocked };
    },
  },
  {
    name: "Security opt-in allows data: and blob: while still blocking javascript:",
    async run() {
      const policy = {
        ...DEFAULT_SECURITY_POLICY,
        allowedUrlSchemes: new Set(["http", "https", "mailto", "tel", "blob"]),
        allowUnsafeDataUrls: true,
      };
      const dataUrl = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
      const blobUrl = "blob:https://example.test/abc";

      const m = mount(
        h("div", null,
          h("img", { id: "g-data", src: dataUrl }),
          h("img", { id: "g-blob", src: blobUrl }),
        ),
        { securityPolicy: policy },
      );
      const dataOk = m.host.querySelector("#g-data")?.getAttribute("src") === dataUrl;
      const blobOk = m.host.querySelector("#g-blob")?.getAttribute("src") === blobUrl;
      m.cleanup();

      let jsBlocked = false;
      const h3 = document.createElement("div");
      document.body.appendChild(h3);
      const r3 = ReactDOMClient.createRoot(h3, { securityPolicy: policy });
      try {
        ReactDOM.flushSync(() => r3.render(h("a", { href: "  ja\\tvAscript:alert(1)" }, "x")));
      } catch (err) {
        jsBlocked = err instanceof SecurityViolationError || String(err).includes("javascript:");
      } finally {
        ReactDOM.flushSync(() => r3.unmount());
        h3.remove();
      }

      return { passed: dataOk && blobOk && jsBlocked, dataOk, blobOk, jsBlocked };
    },
  },
  {
    name: "Form action + requestFormReset resets DOM input cleanly",
    async run() {
      let submittedName = null;
      function Form() {
        return h("form", {
          id: "gap-form",
          onSubmit: (e) => {
            e.preventDefault();
            const inp = e.currentTarget.querySelector("#gap-name");
            submittedName = inp.value;
            ReactDOM.requestFormReset(e.currentTarget);
          },
        },
          h("input", { id: "gap-name", name: "name", defaultValue: "Ada" }),
          h("button", { id: "gap-sub", type: "submit" }, "Save"),
        );
      }
      const m = mount(h(Form, null));
      const inp = m.host.querySelector("#gap-name");
      inp.value = "Grace";
      ReactDOM.flushSync(() => m.host.querySelector("#gap-sub").click());
      await wait(10);
      const afterReset = inp.value;
      m.cleanup();
      return { passed: submittedName === "Grace" && afterReset === "Ada", submittedName, afterReset };
    },
  },
  {
    name: "Deep nested Suspense resolves while sibling ErrorBoundary isolates throw",
    async run() {
      let ready = false;
      let resolveFn;
      const pending = new Promise((res) => { resolveFn = res; });

      function AsyncPanel() {
        if (!ready) throw pending;
        return h("span", { id: "nested-ok" }, "resolved-panel");
      }
      function Boom() {
        throw new Error("boom");
      }
      class Boundary extends React.Component {
        static getDerivedStateFromError() { return { err: true }; }
        constructor(props) { super(props); this.state = { err: false }; }
        render() { return this.state.err ? h("em", { id: "err-fb" }, "isolated") : this.props.children; }
      }

      const origErr = console.error;
      console.error = () => {};
      let m;
      try {
        m = mount(
          h("div", null,
            h(Boundary, null, h(Boom, null)),
            h(React.Suspense, { fallback: h("span", { id: "s-fb" }, "outer-wait") },
              h("section", null,
                h(React.Suspense, { fallback: h("span", null, "inner-wait") }, h(AsyncPanel, null)),
              ),
            ),
          ),
        );
      } finally {
        console.error = origErr;
      }

      const errOk = m.host.querySelector("#err-fb")?.textContent === "isolated";
      ready = true;
      resolveFn();
      await wait(250);
      const suspOk = m.host.querySelector("#nested-ok")?.textContent === "resolved-panel";
      m.cleanup();
      return { passed: errOk && suspOk, errOk, suspOk };
    },
  },
  {
    name: "Streaming SSR (renderToReadableStream + hoistHead) flushes out-of-order Suspense",
    async run() {
      let ready = false;
      let resolveFn;
      const pending = new Promise((res) => { resolveFn = res; });
      function AsyncLeaf() {
        if (!ready) throw pending;
        return h("p", null, "streamed-ok");
      }
      const stream = await ReactDOMServer.renderToReadableStream(
        h("main", null,
          h("title", null, "SaaS App"),
          h("meta", { name: "description", content: "engine" }),
          h(React.Suspense, { fallback: h("span", null, "shell-fb") }, h(AsyncLeaf, null)),
        ),
        { hoistHead: true },
      );

      setTimeout(() => {
        ready = true;
        resolveFn();
      }, 20);

      const reader = stream.getReader();
      const decoder = new TextDecoder();
      let html = "";
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        html += decoder.decode(step.value, { stream: true });
      }
      html += decoder.decode();
      await stream.allReady;

      const headFirst = html.startsWith("<title>SaaS App</title>");
      const hasShellFb = html.includes("shell-fb");
      const hasSwapScript = html.includes("$RC(");
      const hasStreamed = html.includes("streamed-ok");
      return {
        passed: headFirst && hasShellFb && hasSwapScript && hasStreamed,
        headFirst, hasShellFb, hasSwapScript, hasStreamed,
      };
    },
  },
  {
    name: "contentEditable + IME composition events preserve user text",
    async run() {
      const log = [];
      const m = mount(
        h("div", {
          id: "gap-ce",
          contentEditable: true,
          suppressContentEditableWarning: true,
          onCompositionStart: () => log.push("start"),
          onCompositionEnd: (e) => log.push("end:" + (e.data ?? "")),
          onInput: () => log.push("input"),
        }, "init"),
      );
      const el = m.host.querySelector("#gap-ce");
      el.textContent = "こんにちは";
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "こんにちは" }));
      const textOk = el.textContent === "こんにちは";
      const logOk = log.includes("start") && log.includes("input") && log.includes("end:こんにちは");
      m.cleanup();
      return { passed: textOk && logOk, textOk, log };
    },
  },
  {
    name: "Pointer drag sequence fires down -> move -> up with pointerId",
    async run() {
      const events = [];
      const m = mount(
        h("div", {
          id: "gap-drag",
          onPointerDown: (e) => events.push("down:" + e.pointerId),
          onPointerMove: (e) => events.push("move:" + e.pointerId),
          onPointerUp: (e) => events.push("up:" + e.pointerId),
        }, "Drag"),
      );
      const el = m.host.querySelector("#gap-drag");
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 7, clientX: 10 }));
      el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 40 }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientX: 40 }));
      m.cleanup();
      const seq = events.join(",");
      return { passed: seq === "down:7,move:7,up:7", seq };
    },
  },
  {
    name: "Modern React 19 exports parity (version, batchedUpdates, transition/cache/owner)",
    async run() {
      const vOk =
        React.version === "19.0.0" &&
        ReactDOM.version === "19.0.0" &&
        ReactDOMClient.version === "19.0.0" &&
        ReactDOMServer.version === "19.0.0";
      const batchRes = ReactDOM.unstable_batchedUpdates((a, b) => a + b, 3, 4);
      React.addTransitionType("nav");
      const sig = React.cacheSignal();
      const stack = React.captureOwnerStack();
      const ok =
        vOk &&
        batchRes === 7 &&
        sig === null &&
        stack === null &&
        typeof ReactDOM.requestFormReset === "function";
      return { passed: ok, vOk, batchRes, sig, stack };
    },
  },
];

(async () => {
  const pageErrors = [];
  window.addEventListener("error", (ev) => pageErrors.push(ev.message || "error"));
  window.addEventListener("unhandledrejection", (ev) => pageErrors.push(String(ev.reason)));

  const results = [];
  for (const c of CASES) {
    try {
      const outcome = await c.run();
      results.push({ name: c.name, ...outcome });
    } catch (err) {
      results.push({ name: c.name, passed: false, error: String(err && err.stack || err) });
    }
  }

  const pre = document.createElement("pre");
  pre.id = "__E2E_GAPS_RESULT__";
  pre.textContent = JSON.stringify({ results, pageErrors });
  document.body.appendChild(pre);
})();
`;

const bundle = await build({
  stdin: { contents: ENTRY_CODE, resolveDir: ROOT, loader: "js" },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: false,
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  plugins: [engineAliasPlugin],
});

const js = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const htmlFile = join(TEMP_DIR, `react-new-e2e-gaps-${process.pid}.html`);
writeFileSync(
  htmlFile,
  `<!doctype html><html><head><meta charset="utf-8"><title>react-new SaaS Gaps E2E</title></head><body><script>${js}</script></body></html>`,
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
        "--virtual-time-budget=8000",
        "--dump-dom",
        pathToFileURL(htmlFile).href,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", rej);
    child.once("close", res);
  });
  if (exit !== 0 && !stdout.includes("__E2E_GAPS_RESULT__")) {
    throw new Error(`Chromium exited with code ${exit}: ${stderr}`);
  }
} finally {
  rmSync(htmlFile, { force: true });
}

const match = stdout.match(/<pre id="__E2E_GAPS_RESULT__">([\s\S]*?)<\/pre>/);
if (!match) {
  console.error("Failed to extract __E2E_GAPS_RESULT__ from Chromium DOM output.");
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

let failed = 0;
const rows = [];
for (const r of results) {
  if (!r.passed) {
    failed += 1;
    console.error(`\n[FAIL] ${r.name}`);
    console.error("  details:", JSON.stringify(r));
  }
  rows.push({
    Case: r.name,
    Status: r.passed ? "PASS" : "FAIL",
  });
}

if (pageErrors.length > 0) {
  failed += pageErrors.length;
  console.error("\n[PAGE ERRORS]", pageErrors);
}

console.log("\n=== Real-Chromium SaaS Testing Gaps E2E Report ===");
console.table(rows);
console.log(
  `${results.filter((r) => r.passed).length}/${results.length} gap checks passed (${pageErrors.length} page errors).`,
);
process.exit(failed > 0 ? 1 : 0);
