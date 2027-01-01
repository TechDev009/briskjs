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
  console.error(
    `Stock React 19 baseline not found at ${REACT_BASELINE_DIR}. Set REACT_BASELINE_DIR.`,
  );
  process.exit(1);
}

const engineBundle = await build({
  stdin: {
    contents: `
      import * as React from "./packages/compat/src/index.ts";
      import { createPortal } from "./packages/compat/src/index.ts";
      import { createRoot, flushSync, hydrateRoot } from "./packages/dom/src/client.ts";
      import { renderToString } from "./packages/dom/src/server.ts";
      window.__ENGINE__ = { React, createPortal, createRoot, flushSync, hydrateRoot, renderToString };
    `,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  alias: {
    "@briskjs/shared": join(ROOT, "packages/shared/src/index.ts"),
    "@briskjs/security": join(ROOT, "packages/security/src/index.ts"),
    "@briskjs/core": join(ROOT, "packages/core/src/index.ts"),
    "@briskjs/dom": join(ROOT, "packages/dom/src/index.ts"),
    "@briskjs/compat": join(ROOT, "packages/compat/src/index.ts"),
  },
});

const reactBundle = await build({
  stdin: {
    contents: `
      import * as React from "react";
      import { createRoot, hydrateRoot } from "react-dom/client";
      import { createPortal, flushSync } from "react-dom";
      import { renderToString } from "react-dom/server";
      window.__REACT19__ = { React, createPortal, createRoot, flushSync, hydrateRoot, renderToString };
    `,
    resolveDir: REACT_BASELINE_DIR,
    loader: "js",
  },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
});

const engineJs = engineBundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const reactJs = reactBundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const TEST_RUNNER_JS = `
(async () => {
  const pageErrors = [];
  window.addEventListener("error", (ev) => pageErrors.push(ev.message || "error"));
  window.addEventListener("unhandledrejection", (ev) => pageErrors.push(String(ev.reason)));

  const SHARED_CASES = [
    {
      name: "hydration adopts SSR HTML + attaches click handler",
      async run(R) {
        const { React, hydrateRoot, renderToString, flushSync } = R;
        const h = React.createElement;
        const clicks = [];
        function App() {
          const [n, setN] = React.useState(0);
          return h("button", {
            id: "hyd-btn",
            onClick: () => {
              clicks.push("click");
              setN((x) => x + 1);
            },
          }, "count:" + n);
        }
        const host = document.createElement("div");
        host.innerHTML = renderToString(h(App, null));
        const initialBtn = host.firstElementChild;
        document.body.appendChild(host);
        let root;
        flushSync(() => {
          root = hydrateRoot(host, h(App, null));
        });
        const sameNode = host.firstElementChild === initialBtn;
        flushSync(() => initialBtn.click());
        const out = { text: host.textContent, sameNode, clicks };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "computed CSS styles + custom property (--accent)",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            h("div", {
              id: "styled-box",
              style: { paddingTop: "12px", width: "120px", "--accent": "rgb(255, 0, 0)" },
            }, "box"),
          ),
        );
        const el = host.querySelector("#styled-box");
        const cs = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        const out = {
          paddingTop: cs.paddingTop,
          accent: cs.getPropertyValue("--accent").trim(),
          width: Math.round(rect.width),
        };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "focus management + activeElement tracking",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const events = [];
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            h("input", {
              id: "focus-inp",
              onFocus: () => events.push("focus"),
              onBlur: () => events.push("blur"),
            }),
          ),
        );
        const inp = host.querySelector("#focus-inp");
        inp.focus();
        const activeId = document.activeElement ? document.activeElement.id : null;
        inp.blur();
        const afterBlur = document.activeElement ? document.activeElement.tagName : null;
        flushSync(() => root.unmount());
        host.remove();
        return { activeId, afterBlur, events };
      },
    },
    {
      name: "createPortal capture/bubble across real DOM trees",
      async run(R) {
        const { React, createPortal, createRoot, flushSync } = R;
        const h = React.createElement;
        const log = [];
        const appHost = document.createElement("div");
        const portalHost = document.createElement("div");
        document.body.append(appHost, portalHost);
        const root = createRoot(appHost);
        flushSync(() =>
          root.render(
            h("div", {
              onClickCapture: () => log.push("parent:capture"),
              onClick: () => log.push("parent:bubble"),
            },
              createPortal(
                h("button", {
                  id: "real-pb",
                  onClick: () => log.push("portal:click"),
                }, "go"),
                portalHost,
              ),
            ),
          ),
        );
        portalHost.querySelector("#real-pb").dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
        flushSync(() => root.unmount());
        appHost.remove();
        portalHost.remove();
        return { log };
      },
    },
    {
      name: "keyed reorder preserves actual DOM node identity",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const list = (items) =>
          h("ul", null, items.map((x) => h("li", { key: x.id, "data-id": x.id }, x.label)));
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(list([
            { id: "a", label: "A" },
            { id: "b", label: "B" },
            { id: "c", label: "C" },
          ])),
        );
        const beforeA = host.querySelector('[data-id="a"]');
        const beforeC = host.querySelector('[data-id="c"]');
        flushSync(() =>
          root.render(list([
            { id: "c", label: "C" },
            { id: "b", label: "B" },
            { id: "a", label: "A" },
          ])),
        );
        const afterA = host.querySelector('[data-id="a"]');
        const afterC = host.querySelector('[data-id="c"]');
        const order = Array.from(host.querySelectorAll("li")).map((el) => el.textContent).join("");
        const out = { order, sameA: beforeA === afterA, sameC: beforeC === afterC };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "useLayoutEffect runs synchronously before requestAnimationFrame",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const order = [];
        function Demo() {
          React.useLayoutEffect(() => {
            order.push("layoutEffect");
          }, []);
          return h("div", null, "ok");
        }
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        const rafDone = new Promise((res) =>
          requestAnimationFrame(() => {
            order.push("raf");
            res();
          }),
        );
        flushSync(() => root.render(h(Demo, null)));
        order.push("afterFlushSync");
        await rafDone;
        flushSync(() => root.unmount());
        host.remove();
        return { order };
      },
    },
    {
      name: "controlled <input> and <select multiple> in real DOM",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            h("form", null,
              h("input", { id: "real-txt", type: "text", value: "chromium", onChange: () => {} }),
              h("select", { id: "real-sel", multiple: true, value: ["a", "c"], onChange: () => {} },
                h("option", { value: "a" }, "A"),
                h("option", { value: "b" }, "B"),
                h("option", { value: "c" }, "C"),
              ),
            ),
          ),
        );
        const inp = host.querySelector("#real-txt");
        const sel = host.querySelector("#real-sel");
        const selected = Array.from(sel.selectedOptions).map((o) => o.value).join(",");
        const out = { value: inp.value, selected };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "SVG namespace URI + viewBox + geometry",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            h("svg", { id: "real-svg", viewBox: "0 0 100 50", width: "100", height: "50" },
              h("rect", { id: "real-rect", x: "10", y: "5", width: "40", height: "20" }),
            ),
          ),
        );
        const svg = host.querySelector("#real-svg");
        const rect = host.querySelector("#real-rect");
        const bbox = rect.getBBox();
        const out = {
          svgNs: svg.namespaceURI,
          rectNs: rect.namespaceURI,
          viewBox: svg.getAttribute("viewBox"),
          bbox: { x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height },
        };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "Suspense fallback -> resolved content transition",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        let ready = false;
        let resolvePromise;
        const pending = new Promise((res) => {
          resolvePromise = res;
        });
        function AsyncChild() {
          if (!ready) throw pending;
          return h("span", { id: "susp-done" }, "loaded!");
        }
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            h(React.Suspense, { fallback: h("span", { id: "susp-fb" }, "loading...") }, h(AsyncChild, null)),
          ),
        );
        const during = host.textContent;
        ready = true;
        resolvePromise();
        await new Promise((res) => setTimeout(res, 400));
        const after = host.textContent;
        flushSync(() => root.unmount());
        host.remove();
        return { during, after };
      },
    },
    {
      name: "useEffect mount ordering (child before parent) & cleanup",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const log = [];
        function Child() {
          React.useEffect(() => {
            log.push("child:mount");
            return () => log.push("child:cleanup");
          }, []);
          return h("i", null, "c");
        }
        function Parent() {
          React.useEffect(() => {
            log.push("parent:mount");
            return () => log.push("parent:cleanup");
          }, []);
          return h("div", null, h(Child, null));
        }
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() => root.render(h(Parent, null)));
        await new Promise((res) => setTimeout(res, 20));
        flushSync(() => root.unmount());
        await new Promise((res) => setTimeout(res, 20));
        host.remove();
        return { log };
      },
    },
    {
      name: "useId produces unique nonempty IDs across siblings",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        function Pair() {
          const a = React.useId();
          const b = React.useId();
          return h("div", {
            "data-same": String(a === b),
            "data-nonempty": String(a.length > 0 && b.length > 0),
          });
        }
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() => root.render(h("section", null, h(Pair, null), h(Pair, null))));
        const res = Array.from(host.querySelectorAll("[data-same]"))
          .map((n) => n.getAttribute("data-same") + ":" + n.getAttribute("data-nonempty"))
          .join("|");
        flushSync(() => root.unmount());
        host.remove();
        return { res };
      },
    },
    {
      name: "Context updates pierce through memo() bailout",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const Ctx = React.createContext("v1");
        let shellRenders = 0;
        function Consumer() {
          return h("span", null, React.useContext(Ctx));
        }
        const MemoShell = React.memo(function MemoShell() {
          shellRenders += 1;
          return h("div", null, h(Consumer, null));
        });
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() => root.render(h(Ctx.Provider, { value: "v1" }, h(MemoShell, null))));
        flushSync(() => root.render(h(Ctx.Provider, { value: "v2" }, h(MemoShell, null))));
        const out = { text: host.textContent, shellRenders };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "stopPropagation blocks bubble while capture runs",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const log = [];
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            h("div", {
              onClickCapture: () => log.push("outer:capture"),
              onClick: () => log.push("outer:bubble"),
            },
              h("button", {
                id: "real-stop-btn",
                onClick: (e) => {
                  log.push("inner:click");
                  e.stopPropagation();
                },
              }, "tap"),
            ),
          ),
        );
        host.querySelector("#real-stop-btn").dispatchEvent(
          new MouseEvent("click", { bubbles: true, cancelable: true }),
        );
        flushSync(() => root.unmount());
        host.remove();
        return { log };
      },
    },
    {
      name: "nested ErrorBoundary isolates inner throw from outer",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        class Boundary extends React.Component {
          static getDerivedStateFromError() {
            return { err: true };
          }
          constructor(props) {
            super(props);
            this.state = { err: false };
          }
          render() {
            return this.state.err ? h("em", null, this.props.label) : this.props.children;
          }
        }
        function Boom() {
          throw new Error("inner");
        }
        const origErr = console.error;
        console.error = () => {};
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        try {
          flushSync(() =>
            root.render(
              h(Boundary, { label: "OUTER" },
                h("div", null, h("b", null, "ok"), h(Boundary, { label: "INNER" }, h(Boom, null))),
              ),
            ),
          );
        } finally {
          console.error = origErr;
        }
        const text = host.textContent;
        flushSync(() => root.unmount());
        host.remove();
        return { text };
      },
    },
    {
      name: "controlled <textarea> and checkbox checked sync",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(
            h("form", null,
              h("textarea", { id: "real-ta", value: "line1\\nline2", onChange: () => {} }),
              h("input", { id: "real-chk", type: "checkbox", checked: true, onChange: () => {} }),
            ),
          ),
        );
        const ta = host.querySelector("#real-ta");
        const chk = host.querySelector("#real-chk");
        const out = { value: ta.value, checked: chk.checked };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "className & style property removal on update",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() =>
          root.render(h("div", { className: "on", style: { color: "red", marginTop: "4px" } }, "x")),
        );
        flushSync(() =>
          root.render(h("div", { className: undefined, style: { marginTop: "8px" } }, "x")),
        );
        const el = host.firstElementChild;
        const out = {
          cls: el.getAttribute("class") ?? "",
          color: el.style.color,
          marginTop: el.style.marginTop,
        };
        flushSync(() => root.unmount());
        host.remove();
        return out;
      },
    },
    {
      name: "callback ref attach and detach on unmount",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        const log = [];
        function Demo() {
          const cbRef = React.useCallback((el) => {
            log.push(el ? "attach:" + el.tagName : "detach:null");
          }, []);
          return h("p", { ref: cbRef }, "hi");
        }
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() => root.render(h(Demo, null)));
        flushSync(() => root.unmount());
        host.remove();
        return { log };
      },
    },
    {
      name: "2D <canvas> context, draw, pixel readback & resize",
      async run(R) {
        const { React, createRoot, flushSync } = R;
        const h = React.createElement;
        let canvasNode = null;
        function CanvasBox({ w, h: height }) {
          return h("canvas", {
            id: "real-canvas",
            width: w,
            height,
            ref: (el) => {
              canvasNode = el;
            },
          });
        }
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        flushSync(() => root.render(h(CanvasBox, { w: 40, h: 30 })));
        const ctx = canvasNode && canvasNode.getContext("2d");
        const hasCtx = Boolean(ctx);
        let pixel = null;
        if (ctx) {
          ctx.fillStyle = "rgb(255, 0, 0)";
          ctx.fillRect(0, 0, 10, 10);
          pixel = Array.from(ctx.getImageData(2, 2, 1, 1).data);
        }
        const initialSize = canvasNode ? [canvasNode.width, canvasNode.height] : null;
        flushSync(() => root.render(h(CanvasBox, { w: 80, h: 60 })));
        const resized = canvasNode ? [canvasNode.width, canvasNode.height] : null;
        flushSync(() => root.unmount());
        const detached = canvasNode === null;
        host.remove();
        return { hasCtx, pixel, initialSize, resized, detached };
      },
    },
  ];

  const results = [];
  for (const c of SHARED_CASES) {
    try {
      const reactRes = await c.run(window.__REACT19__);
      const engineRes = await c.run(window.__ENGINE__);
      const matched = JSON.stringify(reactRes) === JSON.stringify(engineRes);
      results.push({ name: c.name, matched, react: reactRes, engine: engineRes });
    } catch (err) {
      results.push({ name: c.name, matched: false, react: null, engine: String(err && err.stack || err) });
    }
  }

  let activityResult = { passed: false, reason: "missing" };
  try {
    if (typeof window.__ENGINE__.React.Activity === "function") {
      const { React, createRoot, flushSync } = window.__ENGINE__;
      const h = React.createElement;
      let inc;
      function Counter() {
        const [n, setN] = React.useState(0);
        inc = () => setN((x) => x + 1);
        return h("span", { id: "act-cnt" }, String(n));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(React.Activity, { mode: "visible" }, h(Counter, null))));
      flushSync(() => inc());
      const visibleText = host.textContent;
      flushSync(() => root.render(h(React.Activity, { mode: "hidden" }, h(Counter, null))));
      const hiddenEl = host.querySelector("#act-cnt");
      const hiddenWrapper = hiddenEl ? hiddenEl.parentElement : null;
      const hiddenDisplay = hiddenWrapper ? getComputedStyle(hiddenWrapper).display : null;
      const hiddenRects = hiddenEl ? hiddenEl.getClientRects().length : -1;
      flushSync(() => root.render(h(React.Activity, { mode: "visible" }, h(Counter, null))));
      const restoredText = host.textContent;
      const restoredEl = host.querySelector("#act-cnt");
      const restoredWrapper = restoredEl ? restoredEl.parentElement : null;
      const restoredDisplay = restoredWrapper ? getComputedStyle(restoredWrapper).display : null;
      const restoredRects = restoredEl ? restoredEl.getClientRects().length : -1;
      flushSync(() => root.unmount());
      host.remove();
      activityResult = {
        passed:
          visibleText === "1" &&
          hiddenDisplay === "none" &&
          hiddenRects === 0 &&
          restoredText === "1" &&
          restoredDisplay !== "none" &&
          restoredRects > 0,
        visibleText,
        hiddenDisplay,
        hiddenRects,
        restoredText,
        restoredDisplay,
        restoredRects,
      };
    }
  } catch (err) {
    activityResult = { passed: false, error: String(err) };
  }

  const pre = document.createElement("pre");
  pre.id = "__E2E_RESULT__";
  pre.textContent = JSON.stringify({ results, activityResult, pageErrors });
  document.body.appendChild(pre);
})();
`;

const htmlFile = join(TEMP_DIR, `react-new-e2e-${process.pid}.html`);
const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>react-new Chromium E2E</title></head>
<body>
<script>${reactJs}</script>
<script>${engineJs}</script>
<script>${TEST_RUNNER_JS}</script>
</body>
</html>`;
writeFileSync(htmlFile, html, "utf8");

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
        "--virtual-time-budget=5000",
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

  if (exit !== 0 && !stdout.includes("__E2E_RESULT__")) {
    throw new Error(`Chromium exited with code ${exit}: ${stderr}`);
  }
} finally {
  rmSync(htmlFile, { force: true });
}

const match = stdout.match(/<pre id="__E2E_RESULT__">([\s\S]*?)<\/pre>/);
if (!match) {
  console.error("Failed to extract __E2E_RESULT__ from Chromium DOM output.");
  if (stderr) console.error(stderr);
  process.exit(1);
}

const decoded = match[1]
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&amp;/g, "&");

const { results, activityResult, pageErrors } = JSON.parse(decoded);

let failed = 0;
const tableRows = [];
for (const r of results) {
  if (!r.matched) {
    failed += 1;
    console.error(`\n[MISMATCH] ${r.name}`);
    console.error(`  react : ${JSON.stringify(r.react)}`);
    console.error(`  engine: ${JSON.stringify(r.engine)}`);
  }
  tableRows.push({
    Case: r.name,
    Status: r.matched ? "MATCH" : "MISMATCH",
  });
}

tableRows.push({
  Case: "<Activity mode='hidden'> state & display (engine)",
  Status: activityResult.passed ? "PASS" : "FAIL",
});
if (!activityResult.passed) {
  failed += 1;
  console.error(`\n[FAIL] <Activity>: ${JSON.stringify(activityResult)}`);
}

if (pageErrors.length > 0) {
  failed += pageErrors.length;
  console.error("\n[PAGE ERRORS]", pageErrors);
}

console.log("\n=== Real-Chromium E2E Parity Report: Stock React 19 vs @briskjs ===");
console.table(tableRows);
const total = results.length + 1;
console.log(
  `${total - failed}/${total} Chromium E2E cases passed (${pageErrors.length} page errors).`,
);
process.exit(failed > 0 ? 1 : 0);
