import { existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { TEMP_DIR } from "./lib/temp.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REACT_BASELINE_DIR = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";

if (!existsSync(join(REACT_BASELINE_DIR, "node_modules/react"))) {
  console.error(
    `Stock React 19 baseline not found at ${REACT_BASELINE_DIR}. Set REACT_BASELINE_DIR to a directory with react and react-dom installed.`,
  );
  process.exit(1);
}

// 1. Bundle @briskjs runtime (compat + dom/client + dom/server)
const engineBuild = await build({
  stdin: {
    contents: `
      export * as React from "./packages/compat/src/index.ts";
      export { createPortal } from "./packages/compat/src/index.ts";
      export { createRoot, flushSync, hydrateRoot } from "./packages/dom/src/client.ts";
      export { renderToString } from "./packages/dom/src/server.ts";
    `,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  target: "es2023",
  write: false,
  alias: {
    "@briskjs/shared": join(ROOT, "packages/shared/src/index.ts"),
    "@briskjs/security": join(ROOT, "packages/security/src/index.ts"),
    "@briskjs/core": join(ROOT, "packages/core/src/index.ts"),
    "@briskjs/dom": join(ROOT, "packages/dom/src/index.ts"),
    "@briskjs/compat": join(ROOT, "packages/compat/src/index.ts"),
  },
});
const engineFile = join(TEMP_DIR, `react-new-dual-engine-${process.pid}.mjs`);
writeFileSync(engineFile, engineBuild.outputFiles[0].contents);
const engineRuntime = await import(pathToFileURL(engineFile).href);

// 2. Bundle stock React 19 runtime
const reactBuild = await build({
  stdin: {
    contents: `
      export * as React from "react";
      export { createRoot, hydrateRoot } from "react-dom/client";
      export { createPortal, flushSync } from "react-dom";
      export { renderToString } from "react-dom/server";
    `,
    resolveDir: REACT_BASELINE_DIR,
    loader: "js",
  },
  bundle: true,
  format: "cjs",
  platform: "node",
  target: "es2023",
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
});
const reactFile = join(TEMP_DIR, `react-new-dual-react19-${process.pid}.cjs`);
writeFileSync(reactFile, reactBuild.outputFiles[0].contents);
const require = createRequire(import.meta.url);
const reactRuntime = require(reactFile);

// 3. Shared happy-dom environment
const win = new Window();
globalThis.window = win;
globalThis.document = win.document;
globalThis.Element = win.Element;
globalThis.HTMLElement = win.HTMLElement;
globalThis.Node = win.Node;
globalThis.Text = win.Text;
globalThis.Event = win.Event;
globalThis.MouseEvent = win.MouseEvent;

function collectAria(el) {
  const out = {};
  for (const attr of el.getAttributeNames()) {
    if (attr.startsWith("aria-")) out[attr] = el.getAttribute(attr) ?? "";
  }
  return out;
}

function normalizeHtmlAttrCase(html) {
  return html.replace(/<([a-zA-Z][\w:-]*)(\s[^>]*?)(\/?>)/g, (_m, tag, attrs, close) => {
    const normalized = attrs.replace(
      /(\s+)([a-zA-Z_:][\w:.-]*)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g,
      (_a, sp, name, val = "") => `${sp}${name.toLowerCase()}${val}`,
    );
    return `<${tag}${normalized}${close}`;
  });
}

function makeSnapshot(container, eventLog) {
  const first = container.firstElementChild;
  return {
    html: container.innerHTML,
    activeElementId: document.activeElement?.id || null,
    ariaAttributes: first ? collectAria(first) : {},
    eventLog,
  };
}

function diffSnapshots(name, reactSnap, engineSnap) {
  const diffs = [];
  if (reactSnap.html !== engineSnap.html) {
    diffs.push({ field: "html", react: reactSnap.html, engine: engineSnap.html });
  }
  if (reactSnap.activeElementId !== engineSnap.activeElementId) {
    diffs.push({
      field: "activeElementId",
      react: reactSnap.activeElementId,
      engine: engineSnap.activeElementId,
    });
  }
  if (JSON.stringify(reactSnap.ariaAttributes) !== JSON.stringify(engineSnap.ariaAttributes)) {
    diffs.push({
      field: "ariaAttributes",
      react: reactSnap.ariaAttributes,
      engine: engineSnap.ariaAttributes,
    });
  }
  if (JSON.stringify(reactSnap.eventLog) !== JSON.stringify(engineSnap.eventLog)) {
    diffs.push({ field: "eventLog", react: reactSnap.eventLog, engine: engineSnap.eventLog });
  }
  return { name, matched: diffs.length === 0, diffs };
}

const CASES = [
  {
    name: "useState lazy init + batched functional updaters",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const log = [];
      let setN;
      function Counter() {
        const [n, setter] = React.useState(() => {
          log.push("init");
          return 10;
        });
        setN = setter;
        return h("button", { id: "cnt", "aria-label": `count-${n}` }, String(n));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Counter, null)));
      flushSync(() => {
        setN((x) => x + 1);
        setN((x) => x * 2);
      });
      const snap = makeSnapshot(host, log);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "useReducer lazy init + dispatch updates",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      let dispatch;
      function App() {
        const [s, d] = React.useReducer(
          (state, a) => (a.type === "inc" ? { n: state.n + a.by } : { n: 0 }),
          5,
          (v) => ({ n: v * 2 }),
        );
        dispatch = d;
        return h("div", { id: "red", "aria-valuenow": String(s.n) }, String(s.n));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(App, null)));
      flushSync(() => dispatch({ type: "inc", by: 3 }));
      const snap = makeSnapshot(host, []);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "useContext nested provider shadowing",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const Ctx = React.createContext("default");
      function Read() {
        return h("em", null, React.useContext(Ctx));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() =>
        root.render(
          h(
            "div",
            null,
            h(Read, null),
            h(
              Ctx.Provider,
              { value: "outer" },
              h(Read, null),
              h(Ctx.Provider, { value: "inner" }, h(Read, null)),
            ),
          ),
        ),
      );
      const snap = makeSnapshot(host, []);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "useLayoutEffect ordering & cleanup symmetry",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const log = [];
      function Demo({ v }) {
        React.useLayoutEffect(() => {
          log.push(`mount:${v}`);
          return () => log.push(`cleanup:${v}`);
        }, [v]);
        return h("span", null, String(v));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Demo, { v: 1 })));
      flushSync(() => root.render(h(Demo, { v: 2 })));
      flushSync(() => root.unmount());
      host.remove();
      return { html: "", activeElementId: null, ariaAttributes: {}, eventLog: log };
    },
  },
  {
    name: "useSyncExternalStore subscribe + update + unsubscribe",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      let val = 1;
      const subs = new Set();
      const log = [];
      const store = {
        subscribe(cb) {
          subs.add(cb);
          log.push(`sub:${subs.size}`);
          return () => {
            subs.delete(cb);
            log.push(`unsub:${subs.size}`);
          };
        },
        getSnapshot: () => val,
        set(next) {
          val = next;
          for (const cb of subs) cb();
        },
      };
      function Reader() {
        const snap = React.useSyncExternalStore(
          store.subscribe,
          store.getSnapshot,
          store.getSnapshot,
        );
        return h("b", null, String(snap));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Reader, null)));
      flushSync(() => store.set(42));
      const snap = makeSnapshot(host, [...log]);
      flushSync(() => root.unmount());
      return { ...snap, eventLog: log };
    },
  },
  {
    name: "forwardRef + useImperativeHandle",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const log = [];
      const Fancy = React.forwardRef(function Fancy(props, ref) {
        React.useImperativeHandle(ref, () => ({ ping: () => `ok:${props.label}` }), [props.label]);
        return h("button", null, props.label);
      });
      const r = { current: null };
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Fancy, { label: "go", ref: r })));
      log.push(r.current ? r.current.ping() : "null");
      const snap = makeSnapshot(host, log);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "ErrorBoundary isolates child throw from siblings",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      class Boundary extends React.Component {
        static getDerivedStateFromError() {
          return { hasError: true };
        }
        constructor(props) {
          super(props);
          this.state = { hasError: false };
        }
        render() {
          return this.state.hasError ? h("div", { id: "fb" }, "recovered") : this.props.children;
        }
      }
      function Boom() {
        throw new Error("boom");
      }
      const origErr = console.error;
      console.error = () => {};
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      try {
        flushSync(() =>
          root.render(
            h("div", null, h(Boundary, null, h(Boom, null)), h("span", { id: "sib" }, "alive")),
          ),
        );
      } finally {
        console.error = origErr;
      }
      const snap = makeSnapshot(host, []);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "keyed list swap preserves order & classes",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const renderRows = (rows) =>
        h(
          "ul",
          null,
          rows.map((r) => h("li", { key: r.id, className: r.cls }, r.label)),
        );
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() =>
        root.render(
          renderRows([
            { id: 1, cls: "a", label: "One" },
            { id: 2, cls: "b", label: "Two" },
            { id: 3, cls: "c", label: "Three" },
          ]),
        ),
      );
      flushSync(() =>
        root.render(
          renderRows([
            { id: 3, cls: "c", label: "Three" },
            { id: 2, cls: "b", label: "Two" },
            { id: 1, cls: "a", label: "One" },
          ]),
        ),
      );
      const snap = makeSnapshot(host, []);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "SSR renderToString (styles, boolean attrs, escaping, void tags)",
    async run(R) {
      const { React, renderToString } = R;
      const h = React.createElement;
      const html = renderToString(
        h(
          "div",
          { className: "card", style: { paddingTop: "8px", "--accent": "red" } },
          h("input", { type: "checkbox", disabled: true, readOnly: true }),
          h("br", null),
          h("p", null, 'a < b & c "d"'),
        ),
      );
      return {
        html: normalizeHtmlAttrCase(html),
        activeElementId: null,
        ariaAttributes: {},
        eventLog: [],
      };
    },
  },
  {
    name: "createPortal event capture/bubble routing",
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
          h(
            "div",
            {
              onClickCapture: () => log.push("parent:capture"),
              onClick: () => log.push("parent:bubble"),
            },
            createPortal(
              h("button", { id: "pb", onClick: () => log.push("portal:click") }, "go"),
              portalHost,
            ),
          ),
        ),
      );
      portalHost.querySelector("#pb").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      flushSync(() => root.unmount());
      appHost.remove();
      portalHost.remove();
      return { html: "", activeElementId: null, ariaAttributes: {}, eventLog: log };
    },
  },
  {
    name: "memo() shallow bailout and custom comparator",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      let defCalls = 0;
      let customCalls = 0;
      const Def = React.memo(function Def({ a }) {
        defCalls += 1;
        return h("i", null, String(a));
      });
      const Custom = React.memo(
        function Custom({ id }) {
          customCalls += 1;
          return h("u", null, String(id));
        },
        (prev, next) => prev.id === next.id,
      );
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h("div", null, h(Def, { a: 1 }), h(Custom, { id: 5, x: 1 }))));
      flushSync(() => root.render(h("div", null, h(Def, { a: 1 }), h(Custom, { id: 5, x: 9 }))));
      flushSync(() => root.render(h("div", null, h(Def, { a: 2 }), h(Custom, { id: 6, x: 9 }))));
      const snap = makeSnapshot(host, [`def:${defCalls}`, `custom:${customCalls}`]);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "useMemo + useCallback reference stability",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      let memoRuns = 0;
      let cb1;
      let cb2;
      function Comp({ x }) {
        const val = React.useMemo(() => {
          memoRuns += 1;
          return x * 10;
        }, [x]);
        const fn = React.useCallback(() => x + 1, [x]);
        if (!cb1) cb1 = fn;
        else cb2 = fn;
        return h("span", null, String(val));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Comp, { x: 3 })));
      flushSync(() => root.render(h(Comp, { x: 3 })));
      const snap = makeSnapshot(host, [`memo:${memoRuns}`, `sameCb:${cb1 === cb2}`]);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "Children.toArray + cloneElement + Fragment",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const items = React.Children.toArray([
        h("span", { key: "a", className: "old" }, "A"),
        null,
        false,
        [h("span", { key: "b", className: "keep" }, "B")],
      ]);
      const cloned = React.cloneElement(items[0], { className: "new" });
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(React.Fragment, null, cloned, items[1])));
      const snap = makeSnapshot(host, [`len:${items.length}`]);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "controlled <input> and <select multiple> sync",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() =>
        root.render(
          h(
            "form",
            null,
            h("input", { id: "txt", type: "text", value: "hello", onChange: () => {} }),
            h(
              "select",
              { id: "sel", multiple: true, value: ["a", "c"], onChange: () => {} },
              h("option", { value: "a" }, "A"),
              h("option", { value: "b" }, "B"),
              h("option", { value: "c" }, "C"),
            ),
          ),
        ),
      );
      const inp = host.querySelector("#txt");
      const sel = host.querySelector("#sel");
      const selected = Array.from(sel.options)
        .filter((o) => o.selected)
        .map((o) => o.value);
      const snap = {
        html: `${inp.value}|${selected.join(",")}`,
        activeElementId: null,
        ariaAttributes: {},
        eventLog: [],
      };
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "SSR Suspense fallback markers",
    async run(R) {
      const { React, renderToString } = R;
      const h = React.createElement;
      const never = new Promise(() => {});
      function Suspend() {
        throw never;
      }
      const html = renderToString(
        h(React.Suspense, { fallback: h("span", null, "loading") }, h(Suspend, null)),
      );
      return { html, activeElementId: null, ariaAttributes: {}, eventLog: [] };
    },
  },
  {
    name: "SVG viewBox and path attributes",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() =>
        root.render(
          h(
            "svg",
            { viewBox: "0 0 24 24", width: "24", height: "24" },
            h("path", { d: "M0 0h24v24H0z", fill: "none" }),
          ),
        ),
      );
      const snap = makeSnapshot(host, []);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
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
      await new Promise((r) => setTimeout(r, 10));
      flushSync(() => root.unmount());
      await new Promise((r) => setTimeout(r, 10));
      host.remove();
      return { html: "", activeElementId: null, ariaAttributes: {}, eventLog: log };
    },
  },
  {
    name: "useId produces unique stable IDs across siblings",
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
      const nodes = Array.from(host.querySelectorAll("[data-same]"));
      const snap = {
        html: nodes
          .map((n) => `${n.getAttribute("data-same")}:${n.getAttribute("data-nonempty")}`)
          .join("|"),
        activeElementId: null,
        ariaAttributes: {},
        eventLog: [],
      };
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "useRef persistence + callback ref attach/detach",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const log = [];
      let rerender;
      function Demo() {
        const refObj = React.useRef({ count: 0 });
        refObj.current.count += 1;
        const [, setTick] = React.useState(0);
        rerender = () => setTick((t) => t + 1);
        const cbRef = React.useCallback((el) => {
          log.push(el ? `attach:${el.tagName}` : "detach:null");
        }, []);
        return h("p", { ref: cbRef }, String(refObj.current.count));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Demo, null)));
      flushSync(() => rerender());
      const snap = makeSnapshot(host, [...log]);
      flushSync(() => root.unmount());
      return { ...snap, eventLog: log };
    },
  },
  {
    name: "useState Object.is bailout (NaN & same primitive)",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      let renders = 0;
      let setVal;
      function Box() {
        renders += 1;
        const [v, setV] = React.useState(Number.NaN);
        setVal = setV;
        return h("span", null, String(v));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Box, null)));
      flushSync(() => setVal(Number.NaN));
      flushSync(() => setVal(5));
      flushSync(() => setVal(5));
      const snap = makeSnapshot(host, [`renders:${renders}`]);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "useReducer bailout on identical state reference",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      let renders = 0;
      let dispatch;
      function Box() {
        renders += 1;
        const [s, d] = React.useReducer(
          (state, action) => (action === "noop" ? state : { n: state.n + 1 }),
          { n: 1 },
        );
        dispatch = d;
        return h("span", null, String(s.n));
      }
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() => root.render(h(Box, null)));
      flushSync(() => dispatch("noop"));
      flushSync(() => dispatch("inc"));
      const snap = makeSnapshot(host, [`renders:${renders}`]);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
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
      const snap = {
        html: `${el.getAttribute("class") ?? ""}|${el.style.color}|${el.style.marginTop}`,
        activeElementId: null,
        ariaAttributes: {},
        eventLog: [],
      };
      flushSync(() => root.unmount());
      host.remove();
      return snap;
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
          h(
            "div",
            {
              onClickCapture: () => log.push("outer:capture"),
              onClick: () => log.push("outer:bubble"),
            },
            h(
              "button",
              {
                id: "stop-btn",
                onClick: (e) => {
                  log.push("inner:click");
                  e.stopPropagation();
                },
              },
              "tap",
            ),
          ),
        ),
      );
      host.querySelector("#stop-btn").dispatchEvent(new MouseEvent("click", { bubbles: true }));
      const snap = makeSnapshot(host, log);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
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
            h(
              Boundary,
              { label: "OUTER" },
              h("div", null, h("b", null, "ok"), h(Boundary, { label: "INNER" }, h(Boom, null))),
            ),
          ),
        );
      } finally {
        console.error = origErr;
      }
      const snap = makeSnapshot(host, []);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "keyed Fragment + nested arrays filter falsy values",
    async run(R) {
      const { React, createRoot, flushSync } = R;
      const h = React.createElement;
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = createRoot(host);
      flushSync(() =>
        root.render(
          h("div", null, [
            h(React.Fragment, { key: "f1" }, h("span", null, "A"), null, false, undefined),
            h(React.Fragment, { key: "f2" }, [
              h("span", { key: "b" }, "B"),
              h("span", { key: "c" }, "C"),
            ]),
          ]),
        ),
      );
      const snap = makeSnapshot(host, []);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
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
      const snap = makeSnapshot(host, [`shell:${shellRenders}`]);
      flushSync(() => root.unmount());
      host.remove();
      return snap;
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
          h(
            "form",
            null,
            h("textarea", { id: "ta", value: "line1\nline2", onChange: () => {} }),
            h("input", { id: "chk", type: "checkbox", checked: true, onChange: () => {} }),
          ),
        ),
      );
      const ta = host.querySelector("#ta");
      const chk = host.querySelector("#chk");
      const snap = {
        html: `${ta.value}|${chk.checked}`,
        activeElementId: null,
        ariaAttributes: {},
        eventLog: [],
      };
      flushSync(() => root.unmount());
      host.remove();
      return snap;
    },
  },
  {
    name: "SSR renderToString (unitless styles, data-*, aria-*)",
    async run(R) {
      const { React, renderToString } = R;
      const h = React.createElement;
      const html = renderToString(
        h(
          "div",
          {
            "data-testid": "ssr-x",
            "aria-expanded": true,
            style: { lineHeight: 1.5, zIndex: 10 },
          },
          "ok",
        ),
      );
      return {
        html: normalizeHtmlAttrCase(html),
        activeElementId: null,
        ariaAttributes: {},
        eventLog: [],
      };
    },
  },
];

let failed = 0;
const rows = [];
for (const c of CASES) {
  const reactSnap = await c.run(reactRuntime);
  const engineSnap = await c.run(engineRuntime);
  const result = diffSnapshots(c.name, reactSnap, engineSnap);
  if (!result.matched) {
    failed += 1;
    console.error(`\n[MISMATCH] ${result.name}`);
    for (const d of result.diffs) {
      console.error(`  field=${d.field}`);
      console.error(`    react : ${JSON.stringify(d.react)}`);
      console.error(`    engine: ${JSON.stringify(d.engine)}`);
    }
  }
  rows.push({
    Case: c.name,
    Status: result.matched ? "MATCH" : `MISMATCH (${result.diffs.length})`,
  });
}

console.log("\n=== Dual-Run Parity Report: Stock React 19 vs @briskjs ===");
console.table(rows);
console.log(`${CASES.length - failed}/${CASES.length} cases matched stock React 19 identically.`);
if (failed > 0) process.exit(1);
