import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REACT_BASELINE_DIR = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";

if (!existsSync(join(REACT_BASELINE_DIR, "node_modules/react"))) {
  console.error(`Stock React 19 baseline not found at ${REACT_BASELINE_DIR}.`);
  process.exit(1);
}

const REACTANT_ALIAS = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["scheduler", join(ROOT, "harness/dual-run/src/shims/scheduler.ts")],
  ["@reactant/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@reactant/security", join(ROOT, "packages/security/src/index.ts")],
  ["@reactant/core", join(ROOT, "packages/core/src/index.ts")],
  ["@reactant/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@reactant/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const REACT_ALIAS = new Map([
  ["react/jsx-runtime", join(REACT_BASELINE_DIR, "node_modules/react/jsx-runtime.js")],
  ["react/jsx-dev-runtime", join(REACT_BASELINE_DIR, "node_modules/react/jsx-dev-runtime.js")],
  ["react", join(REACT_BASELINE_DIR, "node_modules/react/index.js")],
  ["react-dom/client", join(REACT_BASELINE_DIR, "node_modules/react-dom/client.js")],
  ["react-dom/server", join(REACT_BASELINE_DIR, "node_modules/react-dom/server.browser.js")],
  ["react-dom", join(REACT_BASELINE_DIR, "node_modules/react-dom/index.js")],
  ["scheduler", join(REACT_BASELINE_DIR, "node_modules/scheduler/index.js")],
]);

function makeAliasPlugin(name, map) {
  return {
    name,
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        const target = map.get(args.path);
        return target ? { path: target } : null;
      });
    },
  };
}

function makeSuiteSource(globalName) {
  return `
    import * as React from "react";
    import { createRoot } from "react-dom/client";
    import { flushSync, createPortal } from "react-dom";
    import { renderToString, renderToStaticMarkup } from "react-dom/server";
    globalThis.${globalName} = { React, createRoot, flushSync, createPortal, renderToString, renderToStaticMarkup };
  `;
}

// Setup happy-dom globals before executing client bundles
const { Window } = await import("happy-dom");
const win = new Window({ url: "http://localhost/" });
for (const key of [
  "window",
  "document",
  "navigator",
  "Element",
  "HTMLElement",
  "SVGElement",
  "Node",
  "Text",
  "Comment",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "FocusEvent",
  "InputEvent",
  "CustomEvent",
  "DocumentFragment",
  "HTMLInputElement",
  "HTMLSelectElement",
  "HTMLTextAreaElement",
  "HTMLFormElement",
  "MutationObserver",
  "getComputedStyle",
  "performance",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "AbortController",
  "AbortSignal",
]) {
  if (key in win && !(key in globalThis)) {
    Object.defineProperty(globalThis, key, {
      value: win[key],
      configurable: true,
      writable: true,
    });
  }
}
globalThis.window = win;
globalThis.document = win.document;

const [reactBundle, reactantBundle] = await Promise.all([
  build({
    stdin: { contents: makeSuiteSource("__ORACLE_REACT__"), resolveDir: ROOT, loader: "js" },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
    plugins: [makeAliasPlugin("react-oracle-alias", REACT_ALIAS)],
  }),
  build({
    stdin: { contents: makeSuiteSource("__ORACLE_REACTANT__"), resolveDir: ROOT, loader: "js" },
    bundle: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
    plugins: [makeAliasPlugin("reactant-oracle-alias", REACTANT_ALIAS)],
  }),
]);

await import(
  `data:text/javascript;base64,${Buffer.from(reactBundle.outputFiles[0].text).toString("base64")}`
);
await import(
  `data:text/javascript;base64,${Buffer.from(reactantBundle.outputFiles[0].text).toString("base64")}`
);

const stockReact = globalThis.__ORACLE_REACT__;
const reactant = globalThis.__ORACLE_REACTANT__;

function mountAndRun(lib, fn) {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = lib.createRoot(host);
  try {
    return fn(lib, host, root);
  } finally {
    lib.flushSync(() => root.unmount());
    host.remove();
  }
}

const CASES = [
  {
    name: "hooks: useState batching, functional updaters & Object.is bailout",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        let renders = 0;
        let api;
        function C() {
          renders += 1;
          const [n, setN] = React.useState(0);
          api = {
            triple: () => {
              setN((x) => x + 1);
              setN((x) => x + 2);
              setN((x) => x + 3);
            },
            noop: () => setN((x) => x),
          };
          return h("span", null, String(n));
        }
        flushSync(() => root.render(h(C)));
        const r1 = renders;
        flushSync(() => api.triple());
        const afterTriple = host.textContent;
        const r2 = renders;
        flushSync(() => api.noop());
        const r3 = renders;
        return { afterTriple, r1, r2, r3 };
      });
    },
  },
  {
    name: "hooks: useReducer lazy init & useMemo/useCallback deps",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        let memoRuns = 0;
        let dispatch;
        function C({ mult }) {
          const [state, d] = React.useReducer(
            (s, a) => s + a,
            5,
            (init) => init * 2,
          );
          dispatch = d;
          const val = React.useMemo(() => {
            memoRuns += 1;
            return state * mult;
          }, [state, mult]);
          return h("span", null, String(val));
        }
        flushSync(() => root.render(h(C, { mult: 3 })));
        const v1 = host.textContent;
        flushSync(() => root.render(h(C, { mult: 3 })));
        const mAfterSame = memoRuns;
        flushSync(() => dispatch(5));
        const v2 = host.textContent;
        return { v1, mAfterSame, v2, memoRuns };
      });
    },
  },
  {
    name: "effects: insertion -> layout -> passive ordering & cleanup symmetry",
    async run(lib) {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const root = lib.createRoot(host);
      const h = lib.React.createElement;
      const log = [];
      function C({ id }) {
        lib.React.useInsertionEffect(() => {
          log.push(`ins:${id}`);
          return () => log.push(`ins-clean:${id}`);
        }, [id]);
        lib.React.useLayoutEffect(() => {
          log.push(`lay:${id}`);
          return () => log.push(`lay-clean:${id}`);
        }, [id]);
        lib.React.useEffect(() => {
          log.push(`eff:${id}`);
          return () => log.push(`eff-clean:${id}`);
        }, [id]);
        return h("div", null, String(id));
      }
      lib.flushSync(() => root.render(h(C, { id: 1 })));
      await new Promise((r) => setTimeout(r, 15));
      lib.flushSync(() => root.render(h(C, { id: 2 })));
      await new Promise((r) => setTimeout(r, 15));
      lib.flushSync(() => root.unmount());
      host.remove();
      return { log };
    },
  },
  {
    name: "events: capture -> target -> bubble & stopPropagation",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        const log = [];
        flushSync(() =>
          root.render(
            h(
              "div",
              {
                onClickCapture: () => log.push("outer:cap"),
                onClick: () => log.push("outer:bub"),
              },
              h(
                "button",
                {
                  id: "btn",
                  onClickCapture: () => log.push("inner:cap"),
                  onClick: () => log.push("inner:bub"),
                },
                "Go",
              ),
              h(
                "button",
                {
                  id: "stop",
                  onClick: (e) => {
                    log.push("stop:bub");
                    e.stopPropagation();
                  },
                },
                "Stop",
              ),
            ),
          ),
        );
        host.querySelector("#btn").dispatchEvent(new MouseEvent("click", { bubbles: true }));
        host.querySelector("#stop").dispatchEvent(new MouseEvent("click", { bubbles: true }));
        return { log };
      });
    },
  },
  {
    name: "events: focus/blur bubbling via focusin/focusout",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        const log = [];
        flushSync(() =>
          root.render(
            h(
              "div",
              {
                onFocus: () => log.push("p:focus"),
                onBlur: () => log.push("p:blur"),
              },
              h("input", {
                id: "inp",
                onFocus: () => log.push("c:focus"),
                onBlur: () => log.push("c:blur"),
              }),
            ),
          ),
        );
        const inp = host.querySelector("#inp");
        inp.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
        inp.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
        return { log };
      });
    },
  },
  {
    name: "events: portal bubbling through React ancestor tree",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync, createPortal }, _host, root) => {
        const h = React.createElement;
        const portalHost = document.createElement("div");
        document.body.appendChild(portalHost);
        const log = [];
        try {
          flushSync(() =>
            root.render(
              h(
                "div",
                {
                  onClickCapture: () => log.push("parent:cap"),
                  onClick: () => log.push("parent:bub"),
                },
                createPortal(
                  h("button", { id: "pb", onClick: () => log.push("portal:bub") }, "P"),
                  portalHost,
                ),
              ),
            ),
          );
          portalHost.querySelector("#pb").dispatchEvent(new MouseEvent("click", { bubbles: true }));
          return { log };
        } finally {
          portalHost.remove();
        }
      });
    },
  },
  {
    name: "context: nested Provider, React 19 direct <Context value>, Consumer & memo bypass",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        const Ctx = React.createContext("default");
        const Reader = React.memo(() => {
          const val = React.useContext(Ctx);
          return h("em", null, val);
        });
        function App({ v }) {
          return h(
            Ctx.Provider,
            { value: v },
            h(Reader),
            h(Ctx.Consumer, null, (c) => h("b", null, c)),
            h(
              Ctx,
              { value: `${v}!` },
              h(
                "i",
                null,
                React.createElement(() => h("u", null, React.useContext(Ctx))),
              ),
            ),
          );
        }
        flushSync(() => root.render(h(App, { v: "one" })));
        const t1 = host.innerHTML;
        flushSync(() => root.render(h(App, { v: "two" })));
        const t2 = host.innerHTML;
        return { t1, t2 };
      });
    },
  },
  {
    name: "class: getDerivedStateFromProps, getSnapshotBeforeUpdate, componentDidUpdate, SCU",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        const snaps = [];
        class Derived extends React.Component {
          constructor(props) {
            super(props);
            this.state = { doubled: 0 };
          }
          static getDerivedStateFromProps(props) {
            return { doubled: props.n * 2 };
          }
          shouldComponentUpdate(nextProps) {
            return nextProps.n !== 99;
          }
          getSnapshotBeforeUpdate(prevProps) {
            return `prev:${prevProps.n}`;
          }
          componentDidUpdate(_p, _s, snap) {
            snaps.push(snap);
          }
          render() {
            return h("span", null, String(this.state.doubled));
          }
        }
        flushSync(() => root.render(h(Derived, { n: 2 })));
        const v1 = host.textContent;
        flushSync(() => root.render(h(Derived, { n: 99 })));
        const vSkip = host.textContent;
        flushSync(() => root.render(h(Derived, { n: 5 })));
        const v2 = host.textContent;
        return { v1, vSkip, v2, snaps };
      });
    },
  },
  {
    name: "class: UNSAFE_componentWillMount/ReceiveProps/Update ordering",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        const log = [];
        class Legacy extends React.Component {
          UNSAFE_componentWillMount() {
            log.push("mount");
          }
          UNSAFE_componentWillReceiveProps(next) {
            log.push(`recv:${next.v}`);
          }
          UNSAFE_componentWillUpdate(next) {
            log.push(`upd:${next.v}`);
          }
          render() {
            return h("span", null, String(this.props.v));
          }
        }
        flushSync(() => root.render(h(Legacy, { v: 1 })));
        flushSync(() => root.render(h(Legacy, { v: 2 })));
        return { log, text: host.textContent };
      });
    },
  },
  {
    name: "SSR renderToString: byte-for-byte HTML parity (escaping, fragments, data-*, arrays)",
    run(lib) {
      const h = lib.React.createElement;
      const el = h(
        "div",
        {
          className: "card",
          "data-active": true,
          "data-off": false,
          suppressHydrationWarning: true,
        },
        h("h1", null, "<script>alert('xss')</script> & \"quote\""),
        h(lib.React.Fragment, null, "a", ["b", "c"], h("span", null, 42)),
        false,
        null,
        undefined,
        h("input", { type: "checkbox", defaultChecked: true, readOnly: true }),
      );
      return { html: lib.renderToString(el) };
    },
  },
  {
    name: "SSR renderToStaticMarkup: clean HTML with zero comment markers",
    run(lib) {
      const h = lib.React.createElement;
      const el = h("p", null, "a", "b", h(lib.React.Fragment, null, "c", "d"));
      return { html: lib.renderToStaticMarkup(el) };
    },
  },
  {
    name: "Children: map flattening, toArray deterministic keys, count",
    run(lib) {
      const h = lib.React.createElement;
      const C = lib.React.Children;
      const mapped = C.map(["x", "y"], (c, i) => [c, i]);
      const arr = C.toArray([h("span", null, "one"), h("span", { key: "k2" }, "two")]);
      const keys = arr.map((el) => (lib.React.isValidElement(el) ? el.key : null));
      const count = C.count([h("div"), null, false, ["a", "b"]]);
      return { mapped, keys, count };
    },
  },
  {
    name: "forms: <select multiple> array values",
    run(lib) {
      return mountAndRun(lib, ({ React, flushSync }, host, root) => {
        const h = React.createElement;
        flushSync(() =>
          root.render(
            h(
              "select",
              { multiple: true, value: ["a", "c"], onChange: () => {} },
              h("option", { value: "a" }, "A"),
              h("option", { value: "b" }, "B"),
              h("option", { value: "c" }, "C"),
            ),
          ),
        );
        const sel = host.querySelector("select");
        return {
          selected: Array.from(sel.options).map((o) => o.selected),
        };
      });
    },
  },
];

let passed = 0;
let failed = 0;
const rows = [];

for (const c of CASES) {
  try {
    const reactOut = await c.run(stockReact);
    const reactantOut = await c.run(reactant);
    const rStr = JSON.stringify(reactOut);
    const eStr = JSON.stringify(reactantOut);
    const ok = rStr === eStr;
    if (ok) {
      passed += 1;
    } else {
      failed += 1;
      console.error(`\n[DIFF] ${c.name}`);
      console.error(`  React 19: ${rStr}`);
      console.error(`  Reactant: ${eStr}`);
    }
    rows.push({ ConformanceCase: c.name, Status: ok ? "EXACT" : "DIFF" });
  } catch (err) {
    failed += 1;
    console.error(`\n[ERROR] ${c.name}`, err);
    rows.push({ ConformanceCase: c.name, Status: "ERROR" });
  }
}

console.log("\n=== Tier 3: Differential Oracle (Stock React 19 vs @reactant) ===");
console.table(rows);
console.log(`${passed}/${CASES.length} conformance cases match stock React 19 byte-for-byte.`);
process.exit(failed > 0 ? 1 : 0);
