import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compileJsxFastPath } from "@briskjs/compiler";
import { build } from "esbuild";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const ALIAS = {
  "@briskjs/shared": join(ROOT, "packages/shared/src/index.ts"),
  "@briskjs/security": join(ROOT, "packages/security/src/index.ts"),
  "@briskjs/core": join(ROOT, "packages/core/src/index.ts"),
  "@briskjs/core/jsx-runtime": join(ROOT, "packages/core/src/jsx-runtime.ts"),
  "@briskjs/core/jsx-dev-runtime": join(ROOT, "packages/core/src/jsx-runtime.ts"),
  "@briskjs/dom": join(ROOT, "packages/dom/src/index.ts"),
  "@briskjs/dom/client": join(ROOT, "packages/dom/src/client.ts"),
  "@briskjs/dom/server": join(ROOT, "packages/dom/src/server.ts"),
};

interface CompiledModule {
  readonly [key: string]: unknown;
}

const activeWindows: Window[] = [];

type DomDocument = Window["document"];
type DomElement = ReturnType<DomDocument["createElement"]>;
type DomButton = DomElement & { disabled: boolean; click(): void };

function createEnv(): { window: Window; document: DomDocument; host: DomElement } {
  const window = new Window({ url: "http://localhost:3000/" });
  activeWindows.push(window);
  const document = window.document;
  const host = document.createElement("div");
  document.body.appendChild(host);
  return { window, document, host };
}

type Env = ReturnType<typeof createEnv>;

function setGlobals(win: Window): () => void {
  const keys = [
    "window",
    "document",
    "Node",
    "Element",
    "HTMLElement",
    "Event",
    "MouseEvent",
  ] as const;
  const prev = new Map<string, PropertyDescriptor | undefined>();
  for (const k of keys) {
    prev.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
    Object.defineProperty(globalThis, k, {
      value: Reflect.get(win, k),
      configurable: true,
      writable: true,
    });
  }
  return () => {
    for (const [k, desc] of prev) {
      if (desc === undefined) Reflect.deleteProperty(globalThis, k);
      else Object.defineProperty(globalThis, k, desc);
    }
  };
}

async function bundleTsx(source: string, compile: boolean): Promise<CompiledModule> {
  const code = compile
    ? compileJsxFastPath(source, {
        filename: "src/App.tsx",
        dev: false,
        optimizeNodeModules: false,
      }).code
    : source;

  if (compile) {
    expect(code).toContain("createCompiledBlockVNode");
  }

  const out = await build({
    stdin: { contents: code, resolveDir: ROOT, loader: "tsx" },
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2023",
    jsx: "automatic",
    jsxImportSource: "@briskjs/core",
    write: false,
    alias: ALIAS,
  });

  const js = out.outputFiles[0]?.text ?? "";
  const url = `data:text/javascript;base64,${Buffer.from(js, "utf8").toString("base64")}`;
  return (await import(/* @vite-ignore */ url)) as CompiledModule;
}

afterEach(async () => {
  while (activeWindows.length > 0) {
    const win = activeWindows.pop();
    await win?.happyDOM.close();
  }
});

describe("@briskjs/compiler differential runtime parity (default mode)", () => {
  it("matches VDOM DOM output, single evaluation, and falls back seamlessly for non-primitive children", async () => {
    const source = `
      import { createElement, useState } from "@briskjs/core";
      import { createRoot, flushSync } from "@briskjs/dom";

      export function mount(host: Element) {
        let calls = 0;
        const readLabel = (row: { label: string }) => {
          calls += 1;
          return row.label;
        };

        function Row({ row, selected, onSelect }: { row: { id: number; label: string }; selected: boolean; onSelect: (id: number) => void }) {
          return (
            <tr className={selected ? "danger" : ""}>
              <td>{String(row.id)}</td>
              <td><a onClick={() => onSelect(row.id)}>{String(readLabel(row))}</a></td>
            </tr>
          );
        }

        function Wrap({ children }: { children: unknown }) {
          return <div className="wrap">{children}</div>;
        }

        let setSelected!: (n: number) => void;
        let setChild!: (c: unknown) => void;
        function App() {
          const [selected, _setSelected] = useState(1);
          const [child, _setChild] = useState<unknown>("plain");
          setSelected = _setSelected;
          setChild = _setChild;
          const rows = [
            { id: 1, label: "one" },
            { id: 2, label: "two" },
          ];
          return (
            <div>
              <table>
                <tbody>
                  {rows.map((r) => (
                    <Row key={r.id} row={r} selected={selected === r.id} onSelect={setSelected} />
                  ))}
                </tbody>
              </table>
              <ul>
                {rows.map((r) => (
                  <li key={r.id}>{String(r.label)}</li>
                ))}
              </ul>
              <Wrap>{child}</Wrap>
            </div>
          );
        }

        const root = createRoot(host);
        flushSync(() => root.render(createElement(App)));
        return {
          getCalls: () => calls,
          select: (id: number) => flushSync(() => setSelected(id)),
          setChildVNode: () => flushSync(() => setChild(createElement("strong", null, "vnode"))),
          setChildArray: () => flushSync(() => setChild(["a", createElement("em", null, "b")])),
          setChildText: () => flushSync(() => setChild("back")),
          unmount: () => flushSync(() => root.unmount()),
        };
      }
    `;

    const [compiledMod, vdomMod] = await Promise.all([
      bundleTsx(source, true),
      bundleTsx(source, false),
    ]);

    const envC = createEnv();
    const envV = createEnv();
    const restoreC = setGlobals(envC.window);
    const apiC = (compiledMod["mount"] as (h: DomElement) => Record<string, () => unknown>)(
      envC.host,
    );
    restoreC();
    const restoreV = setGlobals(envV.window);
    const apiV = (vdomMod["mount"] as (h: DomElement) => Record<string, () => unknown>)(envV.host);
    restoreV();

    expect(envC.host.innerHTML).toBe(envV.host.innerHTML);
    expect(apiC["getCalls"]?.()).toBe(apiV["getCalls"]?.());

    const rC1 = setGlobals(envC.window);
    (apiC["select"] as (id: number) => void)(2);
    rC1();
    const rV1 = setGlobals(envV.window);
    (apiV["select"] as (id: number) => void)(2);
    rV1();
    expect(envC.host.innerHTML).toBe(envV.host.innerHTML);

    // Non-primitive VNode child & array fallback
    for (const step of ["setChildVNode", "setChildArray", "setChildText"] as const) {
      const rc = setGlobals(envC.window);
      apiC[step]?.();
      rc();
      const rv = setGlobals(envV.window);
      apiV[step]?.();
      rv();
      expect(envC.host.innerHTML).toBe(envV.host.innerHTML);
    }

    const rcU = setGlobals(envC.window);
    apiC["unmount"]?.();
    rcU();
    const rvU = setGlobals(envV.window);
    apiV["unmount"]?.();
    rvU();
    expect(envC.host.innerHTML).toBe("");
  });

  it("routes compiled block events through the delegated bridge (Portal bubbling, stopPropagation, unmount cleanup)", async () => {
    const source = `
      import { createElement, createPortal, useState } from "@briskjs/core";
      import { createRoot, flushSync } from "@briskjs/dom";

      export function mount(host: Element, portalTarget: Element) {
        const log: string[] = [];
        let setShow!: (v: boolean) => void;
        let setCount!: (v: number) => void;

        function PortalButton({ n, onClick }: { n: number; onClick: () => void }) {
          return (
            <button
              className="pbtn"
              onClick={(e: Event & { isPropagationStopped?: () => boolean }) => {
                onClick();
                log.push("button:" + n + ":stopped=" + String(typeof e.isPropagationStopped === "function"));
                if (n === 2) e.stopPropagation();
              }}
            >
              {Number(n)}
            </button>
          );
        }

        function App() {
          const [show, _setShow] = useState(true);
          const [count, _setCount] = useState(1);
          setShow = _setShow;
          setCount = _setCount;
          return (
            <div onClick={() => log.push("parent:" + count)}>
              {show ? createPortal(createElement(PortalButton, { n: count, onClick: () => log.push("prop:" + count) }), portalTarget) : null}
            </div>
          );
        }

        const root = createRoot(host);
        flushSync(() => root.render(createElement(App)));
        return {
          log,
          setCount: (n: number) => flushSync(() => setCount(n)),
          hide: () => flushSync(() => setShow(false)),
          unmount: () => flushSync(() => root.unmount()),
        };
      }
    `;

    const [compiledMod, vdomMod] = await Promise.all([
      bundleTsx(source, true),
      bundleTsx(source, false),
    ]);

    const runScenario = (mod: CompiledModule) => {
      const env = createEnv();
      const portalTarget = env.document.createElement("div");
      env.document.body.appendChild(portalTarget);
      const restore = setGlobals(env.window);
      try {
        const api = (
          mod["mount"] as (
            h: DomElement,
            p: DomElement,
          ) => {
            log: string[];
            setCount: (n: number) => void;
            hide: () => void;
            unmount: () => void;
          }
        )(env.host, portalTarget);

        const btn = portalTarget.querySelector("button") as DomButton;
        btn.click();
        api.setCount(2);
        btn.click();
        api.hide();
        // Clicking the detached button after unmount must not invoke the old listener.
        btn.click();
        api.unmount();
        return api.log;
      } finally {
        restore();
      }
    };

    const compiledLog = runScenario(compiledMod);
    const vdomLog = runScenario(vdomMod);
    expect(compiledLog).toEqual(vdomLog);
    expect(compiledLog).toEqual([
      "prop:1",
      "button:1:stopped=true",
      "parent:1",
      "prop:2",
      "button:2:stopped=true",
    ]);
  });

  it("propagates custom root SecurityPolicy into lowered blocks and static URL attributes", async () => {
    const source = `
      import { createElement } from "@briskjs/core";
      import { createRoot, flushSync } from "@briskjs/dom";

      function Links({ dynamicUrl }: { dynamicUrl: string }) {
        return (
          <div>
            <a className="static-https" href="https://example.com">ok</a>
            <a className="static-js" href="javascript:alert(1)">js</a>
            <a className="dynamic-data" href={dynamicUrl}>data</a>
          </div>
        );
      }

      export function mount(host: Element, urlPolicy: "default" | "strict") {
        const root = createRoot(host, {
          securityPolicy:
            urlPolicy === "strict"
              ? {
                  allowedUrlSchemes: new Set(["http", "https", "mailto", "tel"]),
                  allowUnsafeDataUrls: false,
                  strictThrowOnViolation: false,
                }
              : undefined,
        });
        flushSync(() => root.render(createElement(Links, { dynamicUrl: "data:text/html,<script>alert(1)</script>" })));
        return { unmount: () => flushSync(() => root.unmount()) };
      }
    `;

    const [compiledMod, vdomMod] = await Promise.all([
      bundleTsx(source, true),
      bundleTsx(source, false),
    ]);

    for (const mode of ["default", "strict"] as const) {
      const envC = createEnv();
      const envV = createEnv();
      const rC = setGlobals(envC.window);
      (compiledMod["mount"] as (h: DomElement, m: string) => { unmount: () => void })(
        envC.host,
        mode,
      );
      rC();
      const rV = setGlobals(envV.window);
      (vdomMod["mount"] as (h: DomElement, m: string) => { unmount: () => void })(envV.host, mode);
      rV();

      expect(envC.host.innerHTML).toBe(envV.host.innerHTML);
      expect(envC.host.querySelector(".static-https")?.getAttribute("href")).toBe(
        "https://example.com",
      );
      expect(envC.host.querySelector(".static-js")?.getAttribute("href")).toBe(
        mode === "strict"
          ? "about:blank"
          : "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')",
      );
      if (mode === "strict") {
        expect(envC.host.querySelector(".dynamic-data")?.getAttribute("href")).toBe("about:blank");
      }
    }
  });

  it("hydrates SSR output using compiled blocks without remounting and recovers cleanly on mismatch", async () => {
    const source = `
      import { createElement, useState } from "@briskjs/core";
      import { flushSync, hydrateRoot } from "@briskjs/dom";
      import { renderToString } from "@briskjs/dom/server";

      function Greeting({ name }: { name: string }) {
        const [clicks, setClicks] = useState(0);
        return (
          <section className="greet">
            <h1>Hello {String(name)}!</h1>
            <button onClick={() => setClicks((c) => c + 1)}>clicks: {Number(clicks)}</button>
          </section>
        );
      }

      export function renderSsr(name: string): string {
        return renderToString(createElement(Greeting, { name }));
      }

      export function hydrate(host: Element, name: string, onRecoverableError: (e: unknown) => void) {
        const root = hydrateRoot(host, createElement(Greeting, { name }), { onRecoverableError });
        return { unmount: () => flushSync(() => root.unmount()) };
      }
    `;

    const [compiledMod, vdomMod] = await Promise.all([
      bundleTsx(source, true),
      bundleTsx(source, false),
    ]);

    const ssrHtml = (vdomMod["renderSsr"] as (n: string) => string)("Ada");

    // 1. Clean hydration adopts exact server nodes and binds interactive events
    const envOk = createEnv();
    envOk.host.innerHTML = ssrHtml;
    const serverSection = envOk.host.querySelector("section");
    const serverButton = envOk.host.querySelector("button") as DomButton;
    const errorsOk: unknown[] = [];
    const rOk = setGlobals(envOk.window);
    const apiOk = (
      compiledMod["hydrate"] as (
        h: DomElement,
        n: string,
        cb: (e: unknown) => void,
      ) => { unmount: () => void }
    )(envOk.host, "Ada", (e) => errorsOk.push(e));
    // Default hydrateRoot runs in a microtask; let it finish before asserting adopted nodes.
    await new Promise((r) => setTimeout(r, 0));
    expect(errorsOk).toHaveLength(0);
    expect(envOk.host.querySelector("section")).toBe(serverSection);
    expect(envOk.host.querySelector("button")).toBe(serverButton);
    serverButton.click();
    rOk();
    await new Promise((r) => setTimeout(r, 0));
    expect(serverButton.textContent).toBe("clicks: 1");
    const rOkU = setGlobals(envOk.window);
    apiOk.unmount();
    rOkU();

    // 2. Mismatched server markup reports recoverable error and recovers with valid client DOM
    const envBad = createEnv();
    envBad.host.innerHTML = `<div class="wrong">stale</div>`;
    const errorsBad: unknown[] = [];
    const rBad = setGlobals(envBad.window);
    const apiBad = (
      compiledMod["hydrate"] as (
        h: DomElement,
        n: string,
        cb: (e: unknown) => void,
      ) => { unmount: () => void }
    )(envBad.host, "Ada", (e) => errorsBad.push(e));
    await new Promise((r) => setTimeout(r, 0));
    expect(errorsBad.length).toBeGreaterThan(0);
    expect(envBad.host.querySelector("section.greet h1")?.textContent).toBe("Hello Ada!");
    apiBad.unmount();
    rBad();
  });

  it("handles SVG attrs, disabled button props, and shadowed imports cleanly at runtime", async () => {
    const source = `
      import { createElement } from "@briskjs/core";
      import { createRoot, flushSync } from "@briskjs/dom";
      import { createDomCompiledBlockFactory } from "./shadow-helper.ts";

      function Icon({ d, off }: { d: string; off: boolean }) {
        return (
          <div>
            <svg viewBox="0 0 24 24"><path d={d} /></svg>
            <button disabled={off}>go</button>
          </div>
        );
      }

      export function mount(host: Element, off: boolean) {
        const helper = createDomCompiledBlockFactory;
        const root = createRoot(host);
        flushSync(() => root.render(createElement(Icon, { d: "M0 0L10 10", off })));
        return { helperVal: helper(), unmount: () => flushSync(() => root.unmount()) };
      }
    `;

    // Use a virtual esbuild resolve plugin for ./shadow-helper.ts
    const code = compileJsxFastPath(source, {
      filename: "src/Icon.tsx",
      dev: false,
      optimizeNodeModules: false,
    }).code;
    expect(code).toContain("createDomCompiledBlockFactory as __gd_createDomCompiledBlockFactory");

    const out = await build({
      stdin: { contents: code, resolveDir: ROOT, loader: "tsx" },
      bundle: true,
      format: "esm",
      platform: "neutral",
      target: "es2023",
      jsx: "automatic",
      jsxImportSource: "@briskjs/core",
      write: false,
      alias: ALIAS,
      plugins: [
        {
          name: "shadow-stub",
          setup(b) {
            b.onResolve({ filter: /^\.\/shadow-helper\.ts$/ }, () => ({
              path: "shadow-helper",
              namespace: "stub",
            }));
            b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
              contents: `export const createDomCompiledBlockFactory = () => "shadow-ok";`,
              loader: "js",
            }));
          },
        },
      ],
    });
    const js = out.outputFiles[0]?.text ?? "";
    const mod = (await import(
      /* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
    )) as CompiledModule;

    const env = createEnv();
    const restore = setGlobals(env.window);
    const api = (
      mod["mount"] as (h: DomElement, off: boolean) => { helperVal: string; unmount: () => void }
    )(env.host, true);
    expect(api.helperVal).toBe("shadow-ok");
    expect(env.host.querySelector("path")?.getAttribute("d")).toBe("M0 0L10 10");
    expect((env.host.querySelector("button") as DomButton).disabled).toBe(true);
    api.unmount();
    restore();
  });

  const runBoth = async <T>(source: string, run: (mod: CompiledModule, env: Env) => T) => {
    const results: T[] = [];
    for (const compile of [false, true]) {
      const mod = await bundleTsx(source, compile);
      const env = createEnv();
      const restore = setGlobals(env.window);
      try {
        results.push(run(mod, env));
      } finally {
        restore();
      }
    }
    return { vdom: results[0] as T, compiled: results[1] as T };
  };

  const MOUNT = `
    import { createElement } from "@briskjs/core";
    import { createRoot, flushSync } from "@briskjs/dom";
    export function mount(host: Element, el: unknown) {
      const root = createRoot(host);
      flushSync(() => root.render(el));
      return (next: unknown) => flushSync(() => root.render(next));
    }
  `;
  type Mount = (host: DomElement, el: unknown) => (next: unknown) => void;
  const element = (mod: CompiledModule, name: string, props: Record<string, unknown>) =>
    (mod["make"] as (n: string, p: Record<string, unknown>) => unknown)(name, props);
  const createElementIn = (mod: CompiledModule) => (mod["rich"] as () => unknown)();
  const fixture = (components: string, names: string) => `${MOUNT}
    ${components}
    export const rich = () => createElement("strong", null, "rich");
    export const make = (name: string, props: any) => createElement(({ ${names} } as any)[name], props);
  `;

  it("keeps a false && guard from rendering its element", async () => {
    const source = fixture(
      `function And({ show, name }: any) {
        return <div>{show && <span>{name}</span>}{show && <b>{String(name)}</b>}</div>;
      }`,
      "And",
    );
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      (mod["mount"] as Mount)(env.host, element(mod, "And", { show: false, name: "X" }));
      return env.host.innerHTML;
    });
    expect(compiled).toBe(vdom);
    expect(compiled).toBe("<div></div>");
  });

  it("leaves children of user components inspectable", async () => {
    const source = fixture(
      `function Count({ children }: any) { return <ul>{String(children.type)}</ul>; }
      function Wrap() { return <Count><li>a</li></Count>; }
      function Own() { return <p>own</p>; }`,
      "Wrap, Own",
    );
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      (mod["mount"] as Mount)(env.host, element(mod, "Wrap", {}));
      return env.host.innerHTML;
    });
    expect(compiled).toBe(vdom);
    expect(compiled).toBe("<ul>li</ul>");
  });

  it("keeps input state when a child changes from text to an element", async () => {
    const source = fixture(
      `function Box({ v }: any) { return <section><div><input />{v}</div></section>; }
      function Own() { return <p>own</p>; }`,
      "Box, Own",
    );
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      const render = (mod["mount"] as Mount)(env.host, element(mod, "Box", { v: "a" }));
      const input = env.host.querySelector("input");
      render(
        element(mod, "Box", { v: (mod["make"] as (n: string, p: object) => unknown)("Own", {}) }),
      );
      return { kept: env.host.querySelector("input") === input, html: env.host.innerHTML };
    });
    expect(compiled).toEqual(vdom);
    expect(compiled.kept).toBe(true);
  });

  it("emits valid code for await inside a lowered or skipped element", async () => {
    const source = `
      export async function A({ p }: any) { return <div onClick={await p}>{p.x}</div>; }
      export async function B({ p }: any) { return <div title={await p}>{String(p)}</div>; }
    `;
    await expect(bundleTsx(source, true)).resolves.toBeDefined();
  });

  it.each(["Bo", "", null])("hydrates server text around a %j slot", async (name) => {
    const source = `
      import { createElement } from "@briskjs/core";
      import { flushSync, hydrateRoot } from "@briskjs/dom";
      import { renderToString } from "@briskjs/dom/server";
      function Hi({ name }: any) {
        return <p>Hi {name ? String(name) : null}!<b>{name ? String(name) : ""}</b></p>;
      }
      export const ssr = (name: unknown) => renderToString(createElement(Hi, { name }));
      export function hydrate(host: Element, name: unknown, onRecoverableError: (e: unknown) => void) {
        let root!: { render: (el: unknown) => void };
        flushSync(() => {
          root = hydrateRoot(host, createElement(Hi, { name }), { onRecoverableError });
        });
        return (next: unknown) => flushSync(() => root.render(createElement(Hi, { name: next })));
      }
    `;
    type Hydrate = (h: DomElement, n: unknown, cb: (e: unknown) => void) => (n: unknown) => void;
    const vdomMod = await bundleTsx(source, false);
    const server = (vdomMod["ssr"] as (n: unknown) => string)(name);
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      env.host.innerHTML = server;
      const first = env.host.firstElementChild;
      const errors: unknown[] = [];
      const render = (mod["hydrate"] as Hydrate)(env.host, name, (e) => errors.push(e));
      const hydrated = env.host.textContent;
      render("Al");
      return {
        adopted: env.host.firstElementChild === first,
        errors: errors.length,
        hydrated,
        updated: env.host.textContent,
      };
    });
    expect(compiled).toEqual(vdom);
    expect(compiled).toEqual({
      adopted: true,
      errors: 0,
      hydrated: name ? "Hi Bo!Bo" : "Hi !",
      updated: "Hi Al!Al",
    });
  });

  it("reports and replaces server text that differs from the client", async () => {
    const source = `
      import { createElement } from "@briskjs/core";
      import { flushSync, hydrateRoot } from "@briskjs/dom";
      function Hi({ name }: any) { return <p>Hi {String(name)}!</p>; }
      export function hydrate(host: Element, onRecoverableError: (e: unknown) => void) {
        flushSync(() => { hydrateRoot(host, createElement(Hi, { name: "Bo" }), { onRecoverableError }); });
      }
    `;
    for (const stale of ["Hi <!-- -->Al<!-- -->!", "Yo <!-- -->Bo<!-- -->!"]) {
      const { compiled } = await runBoth(source, (mod, env) => {
        env.host.innerHTML = `<p>${stale}</p>`;
        const errors: unknown[] = [];
        (mod["hydrate"] as (h: DomElement, cb: (e: unknown) => void) => void)(env.host, (e) =>
          errors.push(e),
        );
        return { errors: errors.length, text: env.host.textContent };
      });
      expect(compiled.errors).toBeGreaterThan(0);
      expect(compiled.text).toBe("Hi Bo!");
    }
  });

  const HOST = `
    import { createContext, useContext, useEffect, useState, memo } from "@briskjs/core";
  `;

  it("shows element children in a compiled slot without remounting", async () => {
    const source = fixture(
      `${HOST}
      const log: string[] = [];
      const Theme = createContext("light");
      function Live() {
        const [n, setN] = useState(0);
        const theme = useContext(Theme);
        useEffect(() => { log.push("mount"); return () => { log.push("cleanup"); }; }, []);
        return <button onClick={() => setN(n + 1)}>{theme + n}</button>;
      }
      function Box({ v, t }: any) {
        return <section title={t}><div><input />{v}<i>end</i></div></section>;
      }
      function App({ v, t, theme }: any) {
        return <Theme.Provider value={theme}><Box v={v === "live" ? <Live /> : v} t={t} /></Theme.Provider>;
      }
      export const read = () => log.slice();`,
      "App",
    );
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      const app = (v: unknown, theme: string, t = "t") => element(mod, "App", { v, t, theme });
      const render = (mod["mount"] as Mount)(env.host, app("a", "light"));
      const input = env.host.querySelector("input");
      const seen: unknown[] = [];
      const snap = () => seen.push([env.host.innerHTML, env.host.querySelector("input") === input]);
      snap();
      render(app("live", "light"));
      (env.host.querySelector("button") as DomButton).click();
      render(app("live", "dark", "u"));
      snap();
      for (const v of [["x", "y"], null, 7, "", "b"]) {
        render(app(v, "dark"));
        snap();
      }
      render(null);
      return { seen, log: (mod["read"] as () => string[])() };
    });
    expect(compiled).toEqual(vdom);
    expect(compiled.log).toEqual(["mount", "cleanup"]);
    expect(compiled.seen.every((entry) => (entry as unknown[])[1] === true)).toBe(true);
  });

  it("keeps the node when a block gives way to another with the same tag", async () => {
    const source = fixture(
      `function Edit({ on, label }: any) {
        return on ? <div><input /><b>{label}</b></div> : <div className="v"><input />{label}</div>;
      }`,
      "Edit",
    );
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      const render = (mod["mount"] as Mount)(
        env.host,
        element(mod, "Edit", { on: false, label: "a" }),
      );
      const input = env.host.querySelector("input");
      render(element(mod, "Edit", { on: true, label: "b" }));
      render(element(mod, "Edit", { on: false, label: "c" }));
      return { kept: env.host.querySelector("input") === input, html: env.host.innerHTML };
    });
    expect(compiled).toEqual(vdom);
    expect(compiled.kept).toBe(true);
  });

  it("lowers {row.label} in memo rows and keeps keyed order when one becomes an element", async () => {
    const source = fixture(
      `${HOST}
      const Row = memo(({ row }: any) => <li><input />{row.label}</li>);
      function List({ rows }: any) { return <ul>{rows.map((row: any) => <Row key={row.id} row={row} />)}</ul>; }`,
      "List",
    );
    const options = { filename: "src/App.tsx", dev: false, optimizeNodeModules: false };
    expect(compileJsxFastPath(source, options).code).toContain("{__s[0]}</li>");
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      const a = { id: 1, label: "one" };
      const b = { id: 2, label: "two" };
      const render = (mod["mount"] as Mount)(env.host, element(mod, "List", { rows: [a, b] }));
      const inputs = Array.from(env.host.querySelectorAll("input"));
      const rich = { id: 1, label: createElementIn(mod) };
      render(element(mod, "List", { rows: [b, rich] }));
      render(element(mod, "List", { rows: [{ ...a, label: "back" }, b] }));
      const now = Array.from(env.host.querySelectorAll("input"));
      return { kept: now[0] === inputs[0] && now[1] === inputs[1], html: env.host.innerHTML };
    });
    expect(compiled).toEqual(vdom);
    expect(compiled.kept).toBe(true);
  });

  it("delivers multi-word events and function form actions from compiled blocks", async () => {
    const source = fixture(
      `const log: string[] = [];
      function Events({ submit }: any) {
        const on = (name: string) => () => log.push(name);
        return (
          <form action={submit}>
            <input onKeyDown={on("keydown")} onDoubleClick={on("dblclick")} onPointerDown={on("pointerdown")} />
          </form>
        );
      }
      export const read = () => log.slice();`,
      "Events",
    );
    const { vdom, compiled } = await runBoth(source, (mod, env) => {
      const submit = () => {};
      (mod["mount"] as Mount)(env.host, element(mod, "Events", { submit }));
      const input = env.host.querySelector("input") as DomElement;
      for (const type of ["keydown", "dblclick", "pointerdown"]) {
        input.dispatchEvent(new env.window.Event(type, { bubbles: true }));
      }
      return { log: (mod["read"] as () => string[])(), html: env.host.innerHTML };
    });
    expect(compiled).toEqual(vdom);
    expect(compiled.log).toEqual(["keydown", "dblclick", "pointerdown"]);
  });

  it("hydrates an element child in a compiled slot", async () => {
    const source = `
      import { createElement } from "@briskjs/core";
      import { flushSync, hydrateRoot } from "@briskjs/dom";
      import { renderToString } from "@briskjs/dom/server";
      function Hi({ v }: any) { return <p>Hi {v}!</p>; }
      const app = () => createElement(Hi, { v: createElement("b", null, "Bo") });
      export const ssr = () => renderToString(app());
      export function hydrate(host: Element, onRecoverableError: (e: unknown) => void) {
        flushSync(() => { hydrateRoot(host, app(), { onRecoverableError }); });
      }
    `;
    const server = ((await bundleTsx(source, false))["ssr"] as () => string)();
    const { compiled } = await runBoth(source, (mod, env) => {
      env.host.innerHTML = server;
      const bold = env.host.querySelector("b");
      const errors: unknown[] = [];
      (mod["hydrate"] as (h: DomElement, cb: (e: unknown) => void) => void)(env.host, (e) =>
        errors.push(e),
      );
      return { errors: errors.length, adopted: env.host.querySelector("b") === bold };
    });
    expect(compiled).toEqual({ errors: 0, adopted: true });
  });
});
