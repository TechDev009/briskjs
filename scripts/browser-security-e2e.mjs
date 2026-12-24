/**
 * Checks that only a real browser can make:
 *  1. an XSS corpus through every sink: SSR, client, hydration, compiled blocks and RSC;
 *  2. hydration against a spec-compliant HTML parser;
 *  3. compiled output against VDOM output, with real `<template>` parsing.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { withPage } from "./lib/chromium.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
execFileSync(join(ROOT, "node_modules/.bin/tsc"), ["-b", "tsconfig.json"], {
  cwd: ROOT,
  stdio: "inherit",
});
const { createVitePlugin } = await import("../packages/compiler/dist/index.js");
const { buildCompilerFuzzApp } = await import("./lib/compiler-fuzz.mjs");

const HARNESS = `
import { createElement as h, createCompiledBlockVNode, Suspense, useId, useState } from "./packages/core/src/index.ts";
import { createRoot, flushSync, hydrateRoot } from "./packages/dom/src/client.ts";
import { renderToString } from "./packages/dom/src/server.ts";
import { createDomCompiledBlockFactory } from "./packages/dom/src/block.ts";
import { createSecuritySink, DEFAULT_SECURITY_POLICY } from "./packages/security/src/index.ts";
import { renderToReadableStream, createFromReadableStream } from "./packages/compat/src/rsc.ts";

const PAYLOADS = [
  "<img src=x onerror=__xss()>",
  "<script>__xss()</script>",
  '"><img src=x onerror=__xss()>',
  "'><svg onload=__xss()>",
  '" autofocus onfocus="__xss()" x="',
  "</script><script>__xss()</script>",
  "</style><img src=x onerror=__xss()>",
  "</textarea><img src=x onerror=__xss()>",
  "</title><img src=x onerror=__xss()>",
  "</noscript><img src=x onerror=__xss()>",
  "--><img src=x onerror=__xss()>",
  "<iframe srcdoc='<script>parent.__xss()</script>'></iframe>",
  "javascript:__xss()",
  " JaVaScRiPt:__xss()",
  "java\\tscript:__xss()",
  "java\\nscript:__xss()",
  "\\u0001javascript:__xss()",
  "data:text/html,<script>__xss()</script>",
  "vbscript:__xss()",
  "x onerror=__xss()",
  "img src=x onerror=__xss()",
  "__xss()",
];

const forged = (p) => JSON.parse(JSON.stringify({
  $$typeof: "react.element", type: "img", key: null, ref: null, flags: 1,
  props: { src: "x", onerror: p, dangerouslySetInnerHTML: { __html: p } },
}));

const SINKS = {
  text: (p) => h("div", null, p),
  attributes: (p) => h("div", { title: p, "data-x": p, className: p, id: p, "aria-label": p }),
  anchor: (p) => h("a", { href: p }, "go"),
  iframe: (p) => h("iframe", { src: p }),
  form: (p) => h("form", { action: p }, h("button", { formAction: p }, "b"), h("input", { type: "submit", formaction: p })),
  object: (p) => h("object", { data: p }),
  svg: (p) => h("svg", null, h("a", { xlinkHref: p }, h("text", null, "t")), h("a", { href: p }), h("use", { "xlink:href": p })),
  image: (p) => h("img", { src: p, alt: p }),
  attributeName: (p) => h("div", { [p]: "x" }),
  attributeValueForHandlerName: (p) => h("img", { src: "x", onerror: p, onError: p, ONERROR: p, onload: p }),
  tagName: (p) => h(p, null, "t"),
  styleObject: (p) => h("div", { style: { color: p, backgroundImage: p, [p]: "x" } }),
  styleElement: (p) => h("style", null, p),
  scriptData: (p) => h("script", { type: "application/json" }, p),
  textarea: (p) => h("form", null, h("textarea", { defaultValue: p }), h("textarea", null, p)),
  title: (p) => h("title", null, p),
  noscript: (p) => h("noscript", null, p),
  forgedChild: (p) => h("div", null, forged(p)),
  forgedInList: (p) => h("ul", null, [forged(p)]),
  suspense: (p) => h(Suspense, { fallback: p }, h("b", { title: p }, p)),
  // The attribute must stay an attribute when a component re-renders it.
  update: (p) => {
    const View = () => {
      const [value] = useState(p);
      return h("a", { href: value, title: value, id: useId() }, value);
    };
    return h(View, null);
  },
};

const ran = [];
let current = "";
window.__xss = () => ran.push(current);
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const URL_ATTRS = new Set(["href", "src", "action", "formaction", "xlink:href", "data"]);

// The one script URL allowed to reach the DOM: React's replacement, which only throws.
const BLOCKED = "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')";

/** Script URLs and handler attributes are failures even before anyone clicks them. */
function inspect(root, label, problems) {
  for (const el of root.querySelectorAll("*")) {
    for (const { name, value } of el.attributes) {
      const compact = value.replace(/[\\u0000-\\u0020]/g, "").toLowerCase();
      if (name.startsWith("on")) problems.push(label + ": handler attribute " + name);
      // data: and vbscript: pass through, as in React; whether one runs is what ran records.
      const scripted = compact.startsWith("javascript:") && value !== BLOCKED;
      // <object data> and <img src> cannot run a javascript: URL, but must not carry one either.
      if (URL_ATTRS.has(name) && scripted) problems.push(label + ": " + name + "=" + value);
    }
  }
}

/** Parses server HTML as a document would, so parser-inserted scripts really run. */
async function loadDocument(html, label, problems) {
  const frame = document.createElement("iframe");
  const loaded = new Promise((resolve) => (frame.onload = resolve));
  frame.srcdoc = "<!doctype html><script>window.__xss=()=>parent.__xss()</scr" + "ipt><body>" + html;
  document.body.appendChild(frame);
  await loaded;
  await settle();
  inspect(frame.contentDocument, label, problems);
  frame.remove();
}

async function mount(element, label, problems, hydrateFrom) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  let root;
  try {
    if (hydrateFrom === undefined) {
      root = createRoot(host);
      flushSync(() => root.render(element));
    } else {
      host.innerHTML = hydrateFrom;
      root = hydrateRoot(host, element, { onRecoverableError: () => {} });
    }
    await settle();
    for (const el of host.querySelectorAll("*")) {
      el.addEventListener("click", (event) => event.preventDefault());
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      el.dispatchEvent(new Event("error"));
      el.focus?.();
    }
    await settle();
    inspect(host, label, problems);
  } finally {
    root?.unmount();
    host.remove();
  }
}

const lockedHtmlSink = createSecuritySink({ ...DEFAULT_SECURITY_POLICY, allowRawHtml: false });
const block = (html, bindings, values, sink) =>
  createCompiledBlockVNode(createDomCompiledBlockFactory(html, bindings, sink), values);

const BLOCKS = {
  text: (p) => block("<div> </div>", [{ kind: "text", path: [0] }], [p]),
  attrs: (p) => block("<a>x</a>", ["href", "title", "srcdoc", "onclick"].map((attrName) => ({ kind: "attr", path: [], attrName })), [p, p, p, p]),
  event: (p) => block("<button>x</button>", [{ kind: "event", path: [], eventName: "click" }], [p]),
  spread: (p) => block("<a>x</a>", [{ kind: "spread", path: [] }], [{ [p]: p, href: p, onclick: p, onClick: p }]),
  html: (p) => block("<div></div>", [{ kind: "html", path: [] }], [{ __html: p }], lockedHtmlSink),
};

async function attempt(counts, problems, label, run) {
  current = label;
  counts.cases += 1;
  try {
    await run();
  } catch (error) {
    // A sink that throws has refused the value, which is safe. A harness bug is not.
    if (error instanceof ReferenceError) problems.push(label + ": " + error.message);
    counts.refused += 1;
  }
}

window.__security = async () => {
  const problems = [];
  const counts = { cases: 0, refused: 0 };
  for (const [sink, make] of Object.entries(SINKS)) {
    for (const [i, payload] of PAYLOADS.entries()) {
      const at = (mode) => mode + "/" + sink + "/" + i;
      await attempt(counts, problems, at("ssr"), () => loadDocument(renderToString(make(payload)), at("ssr"), problems));
      await attempt(counts, problems, at("client"), () => mount(make(payload), at("client"), problems));
      await attempt(counts, problems, at("hydrate"), () => mount(make(payload), at("hydrate"), problems, renderToString(make(payload))));
      await attempt(counts, problems, at("rsc"), async () => {
        const tree = await createFromReadableStream(renderToReadableStream(make(payload)));
        await mount(tree, at("rsc"), problems);
      });
    }
  }
  // \`html\` blocks go through the sanitizer's trust check, so a plain string must be refused.
  for (const [sink, make] of Object.entries(BLOCKS)) {
    for (const [i, payload] of PAYLOADS.entries()) {
      const label = "block/" + sink + "/" + i;
      await attempt(counts, problems, label, () => mount(make(payload), label, problems));
    }
  }
  // React never runs a script it renders on the client; a server-rendered one runs with the page.
  const scripts = h("div", null,
    h("script", null, "__xss()"),
    h("script", { dangerouslySetInnerHTML: { __html: "__xss()" } }),
    h("script", { src: "data:text/javascript,__xss()" }),
  );
  await attempt(counts, problems, "client/script-element", () => mount(scripts, "client/script-element", problems));
  await settle();
  return { ...counts, executed: [...new Set(ran)], problems: [...new Set(problems)] };
};

window.__hydration = async () => {
  const items = [1, 2, 3];
  const Field = ({ label }) => {
    const id = useId();
    return h("p", null, h("label", { htmlFor: id }, label), h("input", { id, defaultValue: label }));
  };
  const element = h("form", null,
    items.map((n) => h(Field, { key: n, label: "f" + n })),
    h("textarea", { defaultValue: "\\nnotes" }),
    h("pre", null, "text"),
    h("table", null, h("tbody", null, h("tr", null, h("td", null, "cell")))),
    h("p", null, "", "a", "b", 0),
    h(Suspense, { fallback: "…" }, h("i", null, "in")),
  );
  const host = document.createElement("div");
  document.body.appendChild(host);
  host.innerHTML = renderToString(element);
  const before = [...host.querySelectorAll("*")];
  const errors = [];
  hydrateRoot(host, element, { onRecoverableError: (error) => errors.push(String(error)) });
  await settle();
  const after = [...host.querySelectorAll("*")];
  const result = {
    errors,
    adopted: before.length === after.length && before.every((node, i) => node === after[i]),
    textarea: host.querySelector("textarea").value,
  };
  host.remove();
  return result;
};
`;

const harness = await build({
  stdin: { contents: HARNESS, resolveDir: ROOT, loader: "ts" },
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  write: false,
  define: { "process.env.NODE_ENV": '"production"' },
  alias: Object.fromEntries(
    ["shared", "security", "core", "dom", "compat"].map((name) => [
      `@graftdom/${name}`,
      join(ROOT, `packages/${name}/src/index.ts`),
    ]),
  ),
});

const FUZZ_COUNT = Number(process.env["COMPILER_FUZZ_COUNT"] ?? 3000);
const dir = mkdtempSync(join(tmpdir(), "graftdom-browser-"));
const failures = [];
try {
  const apps = [];
  for (const optimize of [false, true]) {
    apps.push(
      await buildCompilerFuzzApp({
        createPlugin: createVitePlugin,
        dir,
        count: FUZZ_COUNT,
        optimize,
      }),
    );
  }

  await withPage(async (page) => {
    await page.evaluate(harness.outputFiles[0].text);

    const security = await page.evaluate("window.__security()");
    console.log(
      `XSS corpus: ${security.cases} cases, ${security.refused} refused, ` +
        `${security.executed.length} executed, ${security.problems.length} unsafe DOM`,
    );
    for (const label of security.executed) failures.push(`script ran: ${label}`);
    failures.push(...security.problems);

    const hydration = await page.evaluate("window.__hydration()");
    console.log(`Hydration: ${JSON.stringify(hydration)}`);
    if (hydration.errors.length > 0 || !hydration.adopted || hydration.textarea !== "\nnotes") {
      failures.push(`hydration: ${JSON.stringify(hydration)}`);
    }

    const results = [];
    for (const [i, code] of apps.entries()) {
      results[i] = await page.evaluate(
        `document.body.innerHTML = "";\n(() => {\n${code}\nreturn App.run();\n})()`,
      );
    }
    const differing = results[0].snapshots.flatMap((states, i) =>
      JSON.stringify(states) === JSON.stringify(results[1].snapshots[i]) ? [] : [i],
    );
    console.log(`Compiler: ${results[0].snapshots.length} components, ${differing.length} differ`);
    for (const i of differing.slice(0, 5)) {
      failures.push(
        `compiled component ${i}: ${results[0].snapshots[i][0]} != ${results[1].snapshots[i][0]}`,
      );
    }
    if (JSON.stringify(results[0].hits) !== JSON.stringify(results[1].hits)) {
      failures.push("compiled event handlers fired differently");
    }
  });
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`FAILED (${failures.length}):\n${failures.slice(0, 40).join("\n")}`);
  process.exit(1);
}
console.log("Browser security, hydration and compiler checks passed.");
