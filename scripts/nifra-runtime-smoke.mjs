import { spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NIFRA_ROOT = process.env["NIFRA_ROOT"];
if (!NIFRA_ROOT) {
  console.error("Set NIFRA_ROOT to a nifra checkout.");
  process.exit(1);
}
const WEB_REACT_SRC = join(NIFRA_ROOT, "packages/web-react/src");

if (!existsSync(WEB_REACT_SRC)) {
  console.error(`nifra web-react source not found at ${WEB_REACT_SRC}`);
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
  ["@graftdom/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@graftdom/security", join(ROOT, "packages/security/src/index.ts")],
  ["@graftdom/core", join(ROOT, "packages/core/src/index.ts")],
  ["@graftdom/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@graftdom/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const engineAliasPlugin = {
  name: "engine-react-alias",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      const target = ENGINE_ALIAS.get(args.path);
      if (target) return { path: target };
      // Read-only resolution to nifra's own workspace source packages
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

const ENTRY_CODE = `
import { Window } from "happy-dom";
import * as React from "react";
import { createRoot, hydrateRoot, flushSync } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { errorBoundary } from ${JSON.stringify(join(WEB_REACT_SRC, "error.ts"))};
import { Await } from ${JSON.stringify(join(WEB_REACT_SRC, "await.ts"))};
import { compose } from ${JSON.stringify(join(WEB_REACT_SRC, "compose.ts"))};
import { pageVisibilityContext, usePageVisibility } from ${JSON.stringify(join(WEB_REACT_SRC, "page-visibility.ts"))};
import { Island } from ${JSON.stringify(join(WEB_REACT_SRC, "island.ts"))};

const h = React.createElement;

const win = new Window({ url: "https://nifra.test/" });
for (const key of [
  "window", "document", "navigator", "Element", "HTMLElement", "SVGElement",
  "Text", "Node", "Event", "MouseEvent", "KeyboardEvent", "MutationObserver",
  "DocumentFragment", "ShadowRoot", "customElements", "getComputedStyle",
  "requestAnimationFrame", "cancelAnimationFrame", "FormData",
]) {
  if (!(key in globalThis) && key in win) {
    Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
  }
}

const results = [];

function check(name, fn) {
  try {
    const res = fn();
    results.push({ Test: name, Status: res.passed ? "PASS" : "FAIL", Detail: res.detail ?? "" });
    if (!res.passed) console.error("[FAIL]", name, res);
  } catch (err) {
    results.push({ Test: name, Status: "FAIL", Detail: String(err && err.message || err) });
    console.error("[FAIL]", name, err);
  }
}

// 1. errorBoundary SSR + client catch
check("errorBoundary (SSR normal + client catch)", () => {
  const Fallback = ({ data }) => h("div", { id: "err-fb" }, data.name + ":" + data.message);
  const Boundary = errorBoundary(Fallback);
  const okHtml = renderToString(h(Boundary, null, h("p", null, "healthy")));
  const Boom = () => { throw new TypeError("bad loader"); };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(h(Boundary, null, h(Boom, null))));
  const fbText = host.querySelector("#err-fb")?.textContent ?? "";
  root.unmount();
  host.remove();
  return {
    passed: okHtml === "<p>healthy</p>" && fbText === "TypeError:bad loader",
    detail: "ssr=" + okHtml + " fb=" + fbText,
  };
});

// 2. <Await> direct resolved value
check("Await (direct resolved value SSR)", () => {
  const el = h(Await, { resolve: { title: "Dashboard" } }, (data) => h("h1", null, data.title));
  const html = renderToString(el);
  return { passed: html === "<h1>Dashboard</h1>", detail: html };
});

// 3. <Await> rejected Deferred caught by errorFallback
check("Await (rejected Deferred -> errorFallback)", () => {
  const rejected = Promise.reject(new Error("boom"));
  rejected.catch(() => {});
  Object.assign(rejected, { status: "rejected", reason: new Error("boom") });
  const marker = { __nifra_deferred: true, promise: rejected };
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(
    h(Await, {
      resolve: marker,
      fallback: h("span", null, "loading"),
      errorFallback: (e) => h("div", { id: "aw-err" }, e instanceof Error ? e.message : String(e)),
    }, (v) => h("p", null, String(v))),
  ));
  const txt = host.querySelector("#aw-err")?.textContent ?? "";
  root.unmount();
  host.remove();
  return { passed: txt === "boom", detail: txt };
});

// 4. <Await> fulfilled Deferred SSR + hydrateRoot
check("Await (fulfilled Deferred SSR + hydrateRoot)", () => {
  const resolved = Promise.resolve({ user: "Ada" });
  Object.assign(resolved, { status: "fulfilled", value: { user: "Ada" } });
  const marker = { __nifra_deferred: true, promise: resolved };
  const tree = h(Await, {
    resolve: marker,
    fallback: h("span", null, "loading"),
  }, (v) => h("section", { id: "aw-ok" }, "Hi " + v.user));
  const ssrHtml = renderToString(tree);
  const host = document.createElement("div");
  host.innerHTML = ssrHtml;
  document.body.appendChild(host);
  const root = hydrateRoot(host, tree);
  const txt = host.querySelector("#aw-ok")?.textContent ?? "";
  root.unmount();
  host.remove();
  return {
    passed: ssrHtml.includes("Hi Ada") && txt === "Hi Ada",
    detail: "ssr=" + ssrHtml,
  };
});

// 5. compose() nested layout chain + layoutData + RouterContext + SSR + hydrateRoot
check("compose (nested layout + layoutData + hydrateRoot)", () => {
  const Shell = ({ data, children }) => h("div", { className: "shell" }, h("nav", null, data.nav), children);
  const Page = ({ data }) => h("main", null, "Page:" + data.id);
  const tree = compose([Shell, Page], { data: { id: 42 }, layoutData: [{ nav: "Top" }], params: { id: "42" }, path: "/42" });
  const html = renderToString(tree);
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.appendChild(host);
  const root = hydrateRoot(host, tree);
  const txt = host.querySelector("main")?.textContent ?? "";
  const nav = host.querySelector("nav")?.textContent ?? "";
  root.unmount();
  host.remove();
  return {
    passed: html === '<div class="shell"><nav>Top</nav><main>Page:42</main></div>' && txt === "Page:42" && nav === "Top",
    detail: html,
  };
});

// 6. Interactive client state inside hydrated compose() chain
check("compose (SSR -> hydrateRoot -> click update)", () => {
  const Shell = ({ children }) => h("div", { className: "app" }, children);
  function Counter({ data }) {
    const [n, setN] = React.useState(data.start);
    return h("button", { id: "cnt", onClick: () => setN((c) => c + 1) }, "n=" + n);
  }
  const tree = compose([Shell, Counter], { data: { start: 5 }, path: "/counter" });
  const ssr = renderToString(tree);
  const host = document.createElement("div");
  host.innerHTML = ssr;
  document.body.appendChild(host);
  const root = hydrateRoot(host, tree);
  const btn = host.querySelector("#cnt");
  const before = btn?.textContent ?? "";
  flushSync(() => btn.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const after = host.querySelector("#cnt")?.textContent ?? "";
  root.unmount();
  host.remove();
  return {
    passed: ssr === '<div class="app"><button id="cnt">n=5</button></div>' && before === "n=5" && after === "n=6",
    detail: before + " -> " + after,
  };
});

// 7. pageVisibilityContext + usePageVisibility
check("pageVisibilityContext + usePageVisibility", () => {
  const Ctx = pageVisibilityContext();
  function Consumer() {
    const visible = usePageVisibility();
    return h("span", { id: "vis" }, visible ? "visible" : "hidden");
  }
  const html = renderToString(h(Ctx.Provider, { value: false }, h(Consumer, null)));
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(h(Ctx.Provider, { value: true }, h(Consumer, null))));
  const live = host.querySelector("#vis")?.textContent ?? "";
  root.unmount();
  host.remove();
  return {
    passed: html === '<span id="vis">hidden</span>' && live === "visible",
    detail: "ssr=" + html + " live=" + live,
  };
});

// 8. <Island> SSR marker with JSON-encoded props & strategy
check("Island (SSR nifra-island marker + JSON props)", () => {
  const el = h(Island, { id: "chart", props: { x: 1 }, strategy: "visible" }, h("div", null, "placeholder"));
  const html = renderToString(el);
  const ok =
    html.includes("<nifra-island") &&
    html.includes('data-island="chart"') &&
    html.includes('data-island-strategy="visible"') &&
    html.includes("data-island-props=") &&
    html.includes("placeholder");
  return { passed: ok, detail: html };
});

console.log("\\n=== Runtime Smoke Test: Unmodified @nifrajs/web-react on @graftdom (happy-dom) ===");
console.table(results);
const passed = results.filter((r) => r.Status === "PASS").length;
console.log(passed + "/" + results.length + " runtime smoke checks passed.");
process.exit(passed === results.length ? 0 : 1);
`;

const tmpOut = join(ROOT, `.nifra-engine-smoke-${process.pid}.tmp.mjs`);
try {
  await build({
    stdin: { contents: ENTRY_CODE, resolveDir: ROOT, loader: "js" },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    external: ["happy-dom"],
    outfile: tmpOut,
    plugins: [engineAliasPlugin],
  });

  const run = spawnSync(process.execPath, [tmpOut], {
    stdio: "inherit",
    cwd: ROOT,
  });
  process.exit(run.status ?? 1);
} finally {
  rmSync(tmpOut, { force: true });
}
