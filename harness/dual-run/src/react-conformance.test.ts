// @vitest-environment happy-dom
import {
  Children,
  Component,
  StrictMode,
  cloneElement,
  createContext,
  createElement,
  createPortal,
  forwardRef,
  isValidElement,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "@graftdom/compat";
import { Activity, Suspense, ViewTransition } from "@graftdom/core";
import { createRoot, flushSync, hydrateRoot } from "@graftdom/dom/client";
import { renderToString } from "@graftdom/dom/server";
import { afterEach, describe, expect, it } from "vitest";

describe("React 19 public-API conformance suite (@graftdom/*)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("handles useState lazy initializer, functional updater batching, and Object.is bailout", () => {
    let initCalls = 0;
    let renderCalls = 0;
    let setter!: (v: number | ((n: number) => number)) => void;

    function Counter(): unknown {
      renderCalls += 1;
      const [n, setN] = useState(() => {
        initCalls += 1;
        return 10;
      });
      setter = setN;
      return createElement("span", { id: "v" }, String(n));
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(Counter, null));
    expect(initCalls).toBe(1);
    expect(renderCalls).toBe(1);
    expect(host.querySelector("#v")?.textContent).toBe("10");

    // Batch multiple functional updaters
    setter((x) => x + 1);
    setter((x) => x * 2);
    flushSync();
    expect(host.querySelector("#v")?.textContent).toBe("22");
    expect(initCalls).toBe(1);
    const rendersAfterUpdate = renderCalls;

    // Identical value must bail out
    setter(22);
    flushSync();
    expect(renderCalls).toBe(rendersAfterUpdate);

    root.unmount();
  });

  it("runs useReducer with lazy init function and preserves stable dispatch identity", () => {
    const dispatches: Array<(action: { type: "inc" | "reset"; by?: number }) => void> = [];
    type State = { readonly count: number };
    type Action = { readonly type: "inc" | "reset"; readonly by?: number };

    function init(initial: number): State {
      return { count: initial * 2 };
    }
    function reducer(state: State, action: Action): State {
      if (action.type === "inc") return { count: state.count + (action.by ?? 1) };
      return { count: 0 };
    }

    function App(): unknown {
      const [state, dispatch] = useReducer(reducer, 5, init);
      dispatches.push(dispatch);
      return createElement("p", { id: "r" }, String(state.count));
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(App, null));
    expect(host.querySelector("#r")?.textContent).toBe("10");

    dispatches[0]?.({ type: "inc", by: 3 });
    flushSync();
    expect(host.querySelector("#r")?.textContent).toBe("13");
    expect(dispatches[1]).toBe(dispatches[0]);

    dispatches[0]?.({ type: "reset" });
    flushSync();
    expect(host.querySelector("#r")?.textContent).toBe("0");
    root.unmount();
  });

  it("orders useLayoutEffect before useEffect and cleans up previous effects before re-running", async () => {
    const log: string[] = [];

    function Demo(props: { readonly v: number }): unknown {
      useEffect(() => {
        log.push(`effect:${props.v}`);
        return () => {
          log.push(`effect-cleanup:${props.v}`);
        };
      }, [props.v]);

      useLayoutEffect(() => {
        log.push(`layout:${props.v}`);
        return () => {
          log.push(`layout-cleanup:${props.v}`);
        };
      }, [props.v]);

      return createElement("span", null, String(props.v));
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(Demo, { v: 1 }));
    await Promise.resolve();
    expect(log).toEqual(["layout:1", "effect:1"]);

    log.length = 0;
    root.render(createElement(Demo, { v: 2 }));
    await Promise.resolve();
    expect(log).toEqual(["layout-cleanup:1", "layout:2", "effect-cleanup:1", "effect:2"]);

    log.length = 0;
    root.unmount();
    expect(log).toContain("layout-cleanup:2");
    expect(log).toContain("effect-cleanup:2");
  });

  it("keeps useRef identity stable and invokes callback refs with null on unmount", () => {
    const refEvents: Array<string | null> = [];
    const seenRefs: Array<{ current: number | null }> = [];

    function Target(props: { readonly n: number }): unknown {
      const box = useRef(0);
      seenRefs.push(box);
      return createElement(
        "div",
        {
          id: "t",
          ref: (el: Element | null) => {
            refEvents.push(el ? el.tagName : null);
          },
        },
        String(props.n),
      );
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(Target, { n: 1 }));
    root.render(createElement(Target, { n: 2 }));
    expect(seenRefs[1]).toBe(seenRefs[0]);
    expect(refEvents[0]).toBe("DIV");

    root.unmount();
    expect(refEvents[refEvents.length - 1]).toBeNull();
  });

  it("propagates nested useContext providers and falls back to default outside providers", () => {
    const Theme = createContext("default");

    function Read(): unknown {
      return createElement("em", null, useContext(Theme));
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(
      createElement(
        "div",
        null,
        createElement(Read, null),
        createElement(
          Theme.Provider,
          { value: "outer" },
          createElement(Read, null),
          createElement(Theme.Provider, { value: "inner" }, createElement(Read, null)),
        ),
      ),
    );
    const values = Array.from(host.querySelectorAll("em")).map((el) => el.textContent);
    expect(values).toEqual(["default", "outer", "inner"]);
    root.unmount();
  });

  it("subscribes to external stores via useSyncExternalStore and unsubscribes on unmount", () => {
    let value = 1;
    const listeners = new Set<() => void>();
    const store = {
      subscribe(cb: () => void): () => void {
        listeners.add(cb);
        return () => {
          listeners.delete(cb);
        };
      },
      getSnapshot: () => value,
      set(next: number): void {
        value = next;
        for (const cb of listeners) cb();
      },
    };

    function Reader(): unknown {
      const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
      return createElement("b", null, String(snap));
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(Reader, null));
    expect(host.querySelector("b")?.textContent).toBe("1");
    expect(listeners.size).toBe(1);

    store.set(42);
    flushSync();
    expect(host.querySelector("b")?.textContent).toBe("42");

    root.unmount();
    expect(listeners.size).toBe(0);
  });

  it("memoizes components with memo() default shallow compare and custom comparator", () => {
    let defaultRenders = 0;
    const DefaultMemo = memo(function DefaultMemo(props: { readonly a: number }) {
      defaultRenders += 1;
      return createElement("i", null, String(props.a));
    });

    let customRenders = 0;
    const CustomMemo = memo(
      function CustomMemo(props: { readonly id: number; readonly ignored: number }) {
        customRenders += 1;
        return createElement("u", null, String(props.id));
      },
      (prev, next) => prev["id"] === next["id"],
    );

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(
      createElement(
        "div",
        null,
        createElement(DefaultMemo, { a: 1 }),
        createElement(CustomMemo, { id: 10, ignored: 1 }),
      ),
    );
    root.render(
      createElement(
        "div",
        null,
        createElement(DefaultMemo, { a: 1 }),
        createElement(CustomMemo, { id: 10, ignored: 99 }),
      ),
    );
    expect(defaultRenders).toBe(1);
    expect(customRenders).toBe(1);

    root.render(
      createElement(
        "div",
        null,
        createElement(DefaultMemo, { a: 2 }),
        createElement(CustomMemo, { id: 11, ignored: 99 }),
      ),
    );
    expect(defaultRenders).toBe(2);
    expect(customRenders).toBe(2);
    root.unmount();
  });

  it("forwards refs via forwardRef and exposes custom handles via useImperativeHandle", () => {
    interface Handle {
      readonly focusAndRead: () => string;
    }

    const Fancy = forwardRef<Handle, { readonly label: string }>(function Fancy(props, ref) {
      useImperativeHandle(ref, () => ({ focusAndRead: () => `ok:${props.label}` }), [props.label]);
      return createElement("button", null, props.label);
    });

    const handleRef: { current: Handle | null } = { current: null };
    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(Fancy, { label: "go", ref: handleRef }));
    expect(handleRef.current?.focusAndRead()).toBe("ok:go");
    root.unmount();
  });

  it("catches child render errors inside class ErrorBoundary without crashing siblings", () => {
    class Boundary extends Component<
      { readonly children?: unknown },
      { readonly hasError: boolean }
    > {
      public static getDerivedStateFromError(): { readonly hasError: boolean } {
        return { hasError: true };
      }
      public constructor(props: { readonly children?: unknown }) {
        super(props);
        this.state = { hasError: false };
      }
      public override render(): unknown {
        if (this.state.hasError) {
          return createElement("div", { id: "fb" }, "recovered");
        }
        return this.props.children ?? null;
      }
    }

    function Boom(): unknown {
      throw new Error("boom");
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(
      createElement(
        "div",
        null,
        createElement(Boundary, null, createElement(Boom, null)),
        createElement("span", { id: "sib" }, "alive"),
      ),
    );
    expect(host.querySelector("#fb")?.textContent).toBe("recovered");
    expect(host.querySelector("#sib")?.textContent).toBe("alive");
    root.unmount();
  });

  it("handles useMemo, useCallback, useId, Children, cloneElement, and isValidElement", () => {
    const ids = new Set<string>();
    let cb1: (() => number) | undefined;
    let cb2: (() => number) | undefined;
    let memoRuns = 0;

    function HookCheck(props: { readonly x: number }): unknown {
      const id = useId();
      ids.add(id);
      const val = useMemo(() => {
        memoRuns += 1;
        return props.x * 10;
      }, [props.x]);
      const fn = useCallback(() => props.x + 1, [props.x]);
      if (cb1 === undefined) cb1 = fn;
      else cb2 = fn;
      return createElement("span", { id: "hc" }, `${id}:${val}`);
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(HookCheck, { x: 2 }));
    root.render(createElement(HookCheck, { x: 2 }));
    expect(memoRuns).toBe(1);
    expect(cb2).toBe(cb1);
    expect(ids.size).toBe(1);
    root.unmount();

    const orig = createElement("a", { key: "k", className: "old" }, "text");
    const copy = cloneElement(orig, { className: "new" });
    expect(isValidElement(copy)).toBe(true);
    expect(copy.key).toBe("k");
    expect(copy.props["className"]).toBe("new");
    expect(Children.toArray([1, [null, false, 2], 3])).toEqual([1, 2, 3]);
  });

  it("bubbles createPortal events through the logical React parent tree", () => {
    const appHost = document.createElement("div");
    const portalHost = document.createElement("div");
    document.body.append(appHost, portalHost);
    const order: string[] = [];

    const root = createRoot(appHost);
    root.render(
      createElement(
        "div",
        {
          onClickCapture: () => order.push("parent:capture"),
          onClick: () => order.push("parent:bubble"),
        },
        createPortal(
          createElement("button", { id: "pb", onClick: () => order.push("portal:click") }, "click"),
          portalHost,
        ),
      ),
    );
    (portalHost.querySelector("#pb") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(order).toEqual(["parent:capture", "portal:click", "parent:bubble"]);
    root.unmount();
  });

  it("serializes void tags, CSS custom properties, escaping, and Suspense markers in renderToString", () => {
    const html = renderToString(
      createElement(
        "div",
        { style: { paddingTop: "8px", "--accent": "red" } },
        createElement("br", null),
        createElement("img", { src: "/a.png", alt: 'a "b" <c>' }),
        createElement(
          Suspense,
          { fallback: createElement("span", null, "...") },
          (() => {
            function S(): unknown {
              throw new Promise<never>(() => {});
            }
            return createElement(S, null);
          })(),
        ),
      ),
    );
    expect(html).toContain('style="padding-top:8px;--accent:red"');
    expect(html).toContain("<br/>");
    expect(html).toContain('alt="a &quot;b&quot; &lt;c&gt;"');
    expect(html).toContain(
      '<!--$!--><template data-msg="The server used &quot;renderToString&quot; which does not support Suspense',
    );
    expect(html).toContain("</template><span>...</span><!--/$-->");
  });

  it("adopts existing SSR DOM nodes in place during hydrateRoot", () => {
    const tree = createElement("section", { className: "hero" }, createElement("h1", null, "Hi"));
    const host = document.createElement("div");
    host.innerHTML = renderToString(tree);
    const originalHeading = host.querySelector("h1");
    expect(originalHeading).not.toBeNull();

    const root = hydrateRoot(host, tree);
    expect(host.querySelector("h1")).toBe(originalHeading);
    expect(host.querySelector("h1")?.textContent).toBe("Hi");
    root.unmount();
  });

  it("unwraps react.lazy Flight-style elements and direct children", () => {
    const lazyElement = {
      $$typeof: Symbol.for("react.lazy"),
      _payload: "ok-lazy",
      _init: (payload: string) => createElement("span", { id: "lz" }, payload),
    };
    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement("div", null, lazyElement));
    expect(host.querySelector("#lz")?.textContent).toBe("ok-lazy");
    root.unmount();
  });

  it("retries root render and flushDirtyComponents on suspended thenables", async () => {
    let resolved = false;
    let resolveFn!: () => void;
    const gate = new Promise<string>((res) => {
      resolveFn = () => {
        resolved = true;
        res("ready");
      };
    });
    let setStep!: (n: number) => void;

    function AsyncLeaf(props: { readonly step: number }): unknown {
      if (props.step === 1 && !resolved) {
        throw gate;
      }
      return createElement("p", { id: "st" }, `step=${props.step}`);
    }

    function App(): unknown {
      const [step, update] = useState(0);
      setStep = update;
      return createElement(AsyncLeaf, { step });
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(App, null));
    expect(host.querySelector("#st")?.textContent).toBe("step=0");

    setStep(1);
    await Promise.resolve();
    resolveFn();
    await gate;
    await new Promise((r) => setTimeout(r, 20));
    expect(host.querySelector("#st")?.textContent).toBe("step=1");
    root.unmount();
  });

  it("hydrates <ViewTransition> and <Activity> wrappers without stealing or misplacing SSR nodes", () => {
    let setTab!: (t: "a" | "b") => void;
    function Tabs(): unknown {
      const [tab, update] = useState<"a" | "b">("a");
      setTab = update;
      return createElement(
        "section",
        null,
        createElement(
          ViewTransition,
          { name: "demo-panel" },
          createElement(
            Activity,
            { mode: tab === "a" ? "visible" : "hidden" },
            createElement("div", { id: "panel-a" }, "Panel A"),
          ),
          createElement(
            Activity,
            { mode: tab === "b" ? "visible" : "hidden" },
            createElement("div", { id: "panel-b" }, "Panel B"),
          ),
        ),
      );
    }

    const host = document.createElement("div");
    host.innerHTML = '<section><div id="panel-a">Panel A</div></section>';
    const ssrPanelA = host.querySelector("#panel-a");
    const errors: unknown[] = [];

    const root = hydrateRoot(host, createElement(Tabs, null), {
      onRecoverableError: (e) => errors.push(e),
    });
    flushSync();
    expect(errors).toEqual([]);
    const panelA = host.querySelector("#panel-a") as HTMLElement;
    try {
      expect(panelA).toBe(ssrPanelA);
      expect(panelA.style.display).not.toBe("none");

      setTab("b");
      flushSync();
      expect(panelA.style.display).toBe("none");
      const panelB = host.querySelector("#panel-b") as HTMLElement;
      expect(panelB.parentElement?.hasAttribute("hidden")).toBe(false);
      expect(panelB.style.display).not.toBe("none");
    } finally {
      root.unmount();
    }
  });

  it("skips Next.js SSR <head>, <script>, and empty <div hidden> during Document hydration", () => {
    const doc = document.implementation.createHTMLDocument("test");
    doc.head.innerHTML = '<meta charset="utf-8">';
    doc.body.innerHTML =
      '<div hidden=""></div><main><h1>OK</h1></main><script>/* next_f */</script>';
    const origMain = doc.body.querySelector("main");
    const origHidden = doc.body.querySelector("div[hidden]");
    const origScript = doc.body.querySelector("script");
    const errors: unknown[] = [];

    const root = hydrateRoot(
      doc,
      createElement(
        "html",
        { lang: "en" },
        createElement("body", null, createElement("main", null, createElement("h1", null, "OK"))),
      ),
      { onRecoverableError: (e) => errors.push(e) },
    );
    expect(errors).toEqual([]);
    expect(doc.body.querySelector("main")).toBe(origMain);
    expect(doc.body.querySelector("div[hidden]")).toBe(origHidden);
    expect(doc.body.querySelector("script")).toBe(origScript);
    root.unmount();
  });

  it("renders safe <style dangerouslySetInnerHTML> text without loosening HTML sinks", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement("style", { dangerouslySetInnerHTML: { __html: ".x{color:red}" } }));
    expect(host.querySelector("style")?.textContent).toBe(".x{color:red}");
    root.unmount();
  });

  it("syncs <select> value, defaultValue, multiple, and Symbol/function option values", () => {
    const host = document.createElement("div");
    const root = createRoot(host);

    // defaultValue applied after children mount
    root.render(
      createElement(
        "select",
        { id: "s1", defaultValue: "giraffe" },
        createElement("option", { value: "monkey" }, "Monkey"),
        createElement("option", { value: "giraffe" }, "Giraffe"),
      ),
    );
    expect((host.querySelector("#s1") as HTMLSelectElement).value).toBe("giraffe");

    // Controlled multiple array value re-syncs when options change
    root.render(
      createElement(
        "select",
        { id: "s2", multiple: true, value: ["b", "c"], onChange: () => {} },
        createElement("option", { value: "a" }, "A"),
        createElement("option", { value: "b" }, "B"),
        createElement("option", { value: "c" }, "C"),
      ),
    );
    const s2 = host.querySelector("#s2") as HTMLSelectElement;
    expect(Array.from(s2.selectedOptions).map((o) => o.value)).toEqual(["b", "c"]);

    // Symbol/function values treated as missing on <select> and <option>
    root.render(
      createElement(
        "select",
        { id: "s3", value: Symbol("foobar"), onChange: () => {} },
        createElement("option", { value: Symbol("foobar") }, "A Symbol!"),
        createElement("option", { value: "monkey" }, "Monkey"),
      ),
    );
    const s3 = host.querySelector("#s3") as HTMLSelectElement;
    expect(s3.options[0]?.hasAttribute("value")).toBe(false);
    expect(s3.value).not.toBe("Symbol(foobar)");

    root.unmount();
  });

  it("emits selected on matching SSR <option> elements for single and multiple <select>", () => {
    const single = renderToString(
      createElement(
        "select",
        { defaultValue: "giraffe" },
        createElement("option", { value: "monkey" }, "Monkey"),
        createElement("option", { value: "giraffe" }, "Giraffe"),
      ),
    );
    expect(single).toContain('<option value="giraffe" selected="">Giraffe</option>');
    expect(single).not.toContain('value="monkey" selected=');
    expect(single).not.toContain("defaultValue=");

    const multi = renderToString(
      createElement(
        "select",
        { multiple: true, value: ["a", "c"], onChange: () => {} },
        createElement("option", { value: "a" }, "A"),
        createElement("option", { value: "b" }, "B"),
        createElement("option", { value: "c" }, "C"),
      ),
    );
    expect(multi).toContain('<option value="a" selected="">A</option>');
    expect(multi).not.toContain('value="b" selected=');
    expect(multi).toContain('<option value="c" selected="">C</option>');
  });

  it("ignores null/undefined dangerouslySetInnerHTML on client and server", () => {
    const html = renderToString(createElement("div", { dangerouslySetInnerHTML: undefined }, "ok"));
    expect(html).toBe("<div>ok</div>");

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement("div", { dangerouslySetInnerHTML: null }, "client-ok"));
    expect(host.innerHTML).toBe("<div>client-ok</div>");
    root.unmount();
  });

  it("throws the upstream error message when rendering portals on the server", () => {
    const target = document.createElement("div");
    expect(() => {
      renderToString(createElement("div", null, createPortal(createElement("span", null), target)));
    }).toThrow(
      "Portals are not currently supported by the server renderer. " +
        "Render them conditionally so that they only appear on the client render.",
    );
  });

  it("handles <select> multiple toggling, controlled→uncontrolled persistence, and updated Symbol/function values", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const makeOpts = () => [
      createElement("option", { value: "monkey" }, "A monkey!"),
      createElement("option", { value: "giraffe" }, "A giraffe!"),
      createElement("option", { value: "gorilla" }, "A gorilla!"),
    ];

    root.render(createElement("select", { defaultValue: "giraffe" }, ...makeOpts()));
    const sel = host.firstChild as HTMLSelectElement;
    expect(sel.value).toBe("giraffe");

    root.render(
      createElement(
        "select",
        { multiple: true, defaultValue: ["giraffe", "gorilla"] },
        ...makeOpts(),
      ),
    );
    expect(Array.from(sel.selectedOptions).map((o) => o.value)).toEqual(["giraffe", "gorilla"]);

    root.render(createElement("select", { defaultValue: "gorilla" }, ...makeOpts()));
    expect(sel.value).toBe("gorilla");

    root.render(createElement("select", { value: "giraffe", onChange: () => {} }, ...makeOpts()));
    expect(sel.value).toBe("giraffe");
    root.render(createElement("select", null, ...makeOpts()));
    expect(sel.value).toBe("giraffe");

    root.render(
      createElement(
        "select",
        { key: "sym", value: "monkey", onChange: () => {} },
        createElement("option", { value: Symbol("foobar") }, "A Symbol!"),
        createElement("option", { value: "monkey" }, "A monkey!"),
      ),
    );
    const symSel = host.firstChild as HTMLSelectElement;
    expect(symSel.value).toBe("monkey");
    root.render(
      createElement(
        "select",
        { key: "sym", value: Symbol("foobar"), onChange: () => {} },
        createElement("option", { value: Symbol("foobar") }, "A Symbol!"),
        createElement("option", { value: "monkey" }, "A monkey!"),
      ),
    );
    expect(symSel.value).toBe("A Symbol!");

    root.render(
      createElement(
        "select",
        { key: "fn", value: "monkey", onChange: () => {} },
        createElement("option", { value: () => {} }, "A function!"),
        createElement("option", { value: "monkey" }, "A monkey!"),
      ),
    );
    const fnSel = host.firstChild as HTMLSelectElement;
    root.render(
      createElement(
        "select",
        { key: "fn", value: () => {}, onChange: () => {} },
        createElement("option", { value: () => {} }, "A function!"),
        createElement("option", { value: "monkey" }, "A monkey!"),
      ),
    );
    expect(fnSel.value).toBe("A function!");

    root.unmount();
  });

  it("propagates capture and bubble phases in DOM order across nested roots", () => {
    const log: string[] = [];
    const outerContainer = document.createElement("div");
    document.body.appendChild(outerContainer);

    let innerContainer: HTMLDivElement | null = null;
    const outerRoot = createRoot(outerContainer);
    outerRoot.render(
      createElement(
        "div",
        {
          onClickCapture: () => log.push("outer parent capture"),
          onClick: () => log.push("outer parent bubble"),
        },
        createElement("div", {
          onClickCapture: () => log.push("outer capture"),
          onClick: () => log.push("outer bubble"),
          ref: (el: HTMLDivElement | null) => {
            innerContainer = el;
          },
        }),
      ),
    );
    flushSync();
    expect(innerContainer).not.toBeNull();

    const innerHost = innerContainer as unknown as HTMLDivElement;
    let targetEl: HTMLButtonElement | null = null;
    const innerRoot = createRoot(innerHost);
    innerRoot.render(
      createElement(
        "div",
        {
          onClickCapture: () => log.push("inner parent capture"),
          onClick: () => log.push("inner parent bubble"),
        },
        createElement(
          "button",
          {
            onClickCapture: () => log.push("inner capture"),
            onClick: () => log.push("inner bubble"),
            ref: (el: HTMLButtonElement | null) => {
              targetEl = el;
            },
          },
          "go",
        ),
      ),
    );
    flushSync();
    expect(targetEl).not.toBeNull();

    (targetEl as unknown as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(log).toEqual([
      "outer parent capture",
      "outer capture",
      "inner parent capture",
      "inner capture",
      "inner bubble",
      "inner parent bubble",
      "outer bubble",
      "outer parent bubble",
    ]);

    innerRoot.unmount();
    outerRoot.unmount();
  });

  it("snapshots event handlers, honors isPropagationStopped override, and continues bubbling after handler error", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    // 1. Continue bubbling if a handler throws (and rethrow the first error)
    const callOrder: string[] = [];
    const renderErrorCase = () =>
      root.render(
        createElement(
          "div",
          { id: "gp", onClick: () => callOrder.push("gp") },
          createElement(
            "div",
            {
              id: "p",
              onClick: () => {
                callOrder.push("p");
                throw new Error("Handler interrupted");
              },
            },
            createElement("button", { id: "c", onClick: () => callOrder.push("c") }, "go"),
          ),
        ),
      );
    renderErrorCase();
    expect(() => {
      (host.querySelector("#c") as HTMLButtonElement).click();
    }).toThrow("Handler interrupted");
    expect(callOrder).toEqual(["c", "p", "gp"]);

    // 2. Honor overridden isPropagationStopped()
    const overrideLog: string[] = [];
    root.render(
      createElement(
        "div",
        { onClick: () => overrideLog.push("gp") },
        createElement(
          "div",
          {
            onClick: (e: Event & { isPropagationStopped?: () => boolean }) => {
              overrideLog.push("p");
              e.isPropagationStopped = () => true;
            },
          },
          createElement("button", { id: "o", onClick: () => overrideLog.push("c") }, "go"),
        ),
      ),
    );
    (host.querySelector("#o") as HTMLButtonElement).click();
    expect(overrideLog).toEqual(["c", "p"]);

    // 3. Snapshot handlers: invoke removed handler & skip newly inserted handler during same bubble
    const snapLog: string[] = [];
    const parentHandler = (): void => {
      snapLog.push("parent");
    };
    const renderSnap = (attachParent: boolean, attachGp: boolean) =>
      root.render(
        createElement(
          "div",
          attachGp ? { onClick: () => snapLog.push("gp") } : null,
          createElement(
            "div",
            attachParent ? { onClick: parentHandler } : null,
            createElement(
              "button",
              {
                id: "s",
                onClick: () => {
                  snapLog.push("child");
                  renderSnap(false, true);
                  flushSync();
                },
              },
              "go",
            ),
          ),
        ),
      );
    renderSnap(true, false);
    (host.querySelector("#s") as HTMLButtonElement).click();
    expect(snapLog).toEqual(["child", "parent"]);

    root.unmount();
  });

  it("throws standard React error message when suspending outside a Suspense boundary during SSR", () => {
    function SuspendNow(): unknown {
      throw new Promise<never>(() => {});
    }
    expect(() => {
      renderToString(createElement("div", null, createElement(SuspendNow, null)));
    }).toThrow("A component suspended while responding to synchronous input.");
  });

  it("does not re-assign properties on adopted custom elements during hydration and omits object props on SSR", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);

    const jsx = createElement("my-custom-element", {
      str: "string",
      obj: { foo: "bar" },
    });
    container.innerHTML = renderToString(jsx);
    const customElement = container.querySelector("my-custom-element") as HTMLElement & {
      str?: unknown;
      obj?: unknown;
      _str?: unknown;
      _obj?: unknown;
    };
    Object.defineProperty(customElement, "str", {
      set(x: unknown) {
        this._str = x;
      },
      get() {
        return this._str;
      },
    });
    Object.defineProperty(customElement, "obj", {
      set(x: unknown) {
        this._obj = x;
      },
      get() {
        return this._obj;
      },
    });

    const root = hydrateRoot(container, jsx);
    expect(customElement.getAttribute("str")).toBe("string");
    expect(customElement.getAttribute("obj")).toBeNull();
    expect(customElement.str).toBeUndefined();
    expect(customElement.obj).toBeUndefined();
    root.unmount();
  });

  it("skips unnamed hidden inputs inside SSR forms during hydration", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const errors: unknown[] = [];

    const tree = createElement(
      "form",
      null,
      createElement("input", { type: "text", defaultValue: "A" }),
      createElement("input", { type: "text", defaultValue: "B" }),
      createElement("input", { type: "text", defaultValue: "C" }),
    );
    container.innerHTML =
      '<form><input type="hidden"><input type="text" value="A"><input type="hidden"><input type="text" value="B"><input type="text" value="C"></form>';

    const root = hydrateRoot(container, tree, {
      onRecoverableError: (e) => errors.push(e),
    });
    expect(errors).toEqual([]);
    const textInputs = Array.from(container.querySelectorAll('input[type="text"]')).map(
      (el) => (el as HTMLInputElement).value,
    );
    expect(textInputs).toEqual(["A", "B", "C"]);
    root.unmount();
  });

  it("invokes valueOf() before string coercion for Temporal.PlainDate-like form values", () => {
    class TemporalLike {
      valueOf(): never {
        throw new TypeError("Temporal cannot coerce with valueOf");
      }
      toString(): string {
        return "2020-01-01";
      }
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    expect(() => {
      root.render(
        createElement(
          "select",
          { value: new TemporalLike(), onChange: () => {} },
          createElement("option", { value: "2020-01-01" }, "date"),
        ),
      );
    }).toThrow("Temporal cannot coerce with valueOf");

    expect(() => {
      root.render(
        createElement(
          "select",
          { value: "2020-01-01", onChange: () => {} },
          createElement("option", { value: new TemporalLike() }, "date"),
        ),
      );
    }).toThrow("Temporal cannot coerce with valueOf");

    expect(() => {
      root.render(
        createElement(
          "select",
          { defaultValue: new TemporalLike() },
          createElement("option", { value: "2020-01-01" }, "date"),
        ),
      );
    }).toThrow("Temporal cannot coerce with valueOf");

    expect(() => {
      root.render(
        createElement(
          "select",
          { multiple: true, value: [new TemporalLike()], onChange: () => {} },
          createElement("option", { value: "2020-01-01" }, "date"),
        ),
      );
    }).toThrow("Temporal cannot coerce with valueOf");

    root.unmount();
  });

  it("throws TypeError at dispatch for non-function event listeners while ignoring null", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(createElement("div", { id: "bad", onClick: "not a function" }));
    expect(() => {
      (host.querySelector("#bad") as HTMLDivElement).dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    }).toThrow(
      "Expected `onClick` listener to be a function, instead got a value of `string` type.",
    );

    root.render(createElement("div", { id: "ok", onClick: null }));
    expect(() => {
      (host.querySelector("#ok") as HTMLDivElement).dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    }).not.toThrow();

    root.unmount();
  });

  it("maps focus/blur capture and bubble to focusin/focusout with normalized event.type and emulates bubbling for non-bubbling events on nearest root", () => {
    const focusLog: string[] = [];
    const outerContainer = document.createElement("div");
    document.body.appendChild(outerContainer);

    const outerRoot = createRoot(outerContainer);
    outerRoot.render(
      createElement(
        "div",
        {
          onFocusCapture: (e: Event) => focusLog.push(`cap:${e.type}`),
          onFocus: (e: Event) => focusLog.push(`bub:${e.type}`),
          onBlurCapture: (e: Event) => focusLog.push(`cap:${e.type}`),
          onBlur: (e: Event) => focusLog.push(`bub:${e.type}`),
        },
        createElement("input", { id: "f" }),
      ),
    );
    const input = outerContainer.querySelector("#f") as HTMLInputElement;
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    expect(focusLog).toEqual(["cap:focus", "bub:focus", "cap:blur", "bub:blur"]);

    // Non-bubbling event (abort) emulates bubble only within the nearest root
    const abortLog: string[] = [];
    let innerContainer: HTMLDivElement | null = null;
    outerRoot.render(
      createElement(
        "div",
        {
          onAbortCapture: () => abortLog.push("outer cap"),
          onAbort: () => abortLog.push("outer bub"),
          ref: (el: HTMLDivElement | null) => {
            innerContainer = el;
          },
        },
        null,
      ),
    );
    flushSync();
    const innerRoot = createRoot(innerContainer as unknown as HTMLDivElement);
    innerRoot.render(
      createElement(
        "div",
        {
          onAbortCapture: () => abortLog.push("inner parent cap"),
          onAbort: () => abortLog.push("inner parent bub"),
        },
        createElement("video", {
          id: "vid",
          onAbortCapture: () => abortLog.push("inner cap"),
          onAbort: () => abortLog.push("inner bub"),
        }),
      ),
    );
    flushSync();
    const video = (innerContainer as unknown as HTMLDivElement).querySelector(
      "#vid",
    ) as HTMLVideoElement;
    video.dispatchEvent(new Event("abort", { bubbles: false }));
    expect(abortLog).toEqual([
      "outer cap",
      "inner parent cap",
      "inner cap",
      "inner bub",
      "inner parent bub",
    ]);

    innerRoot.unmount();
    outerRoot.unmount();
  });

  it("does not emulate bubbling for scroll or scrollend events", () => {
    const log: string[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    const makeHandlers = (label: string) => ({
      onScrollCapture: () => log.push(`onScroll:capture:${label}`),
      onScroll: () => log.push(`onScroll:bubble:${label}`),
      onScrollEndCapture: () => log.push(`onScrollEnd:capture:${label}`),
      onScrollEnd: () => log.push(`onScrollEnd:bubble:${label}`),
    });

    root.render(
      createElement(
        "div",
        makeHandlers("grand"),
        createElement(
          "div",
          makeHandlers("parent"),
          createElement("div", { id: "scroll-child", ...makeHandlers("child") }),
        ),
      ),
    );

    const child = host.querySelector("#scroll-child") as HTMLDivElement;
    child.dispatchEvent(new Event("scroll", { bubbles: false }));
    child.dispatchEvent(new Event("scrollend", { bubbles: false }));

    expect(log).toEqual([
      "onScroll:capture:grand",
      "onScroll:capture:parent",
      "onScroll:capture:child",
      "onScroll:bubble:child",
      "onScrollEnd:capture:grand",
      "onScrollEnd:capture:parent",
      "onScrollEnd:capture:child",
      "onScrollEnd:bubble:child",
    ]);

    root.unmount();
  });

  it("dispatches loadstart only for media elements and does not emulate bubbling for toggle", () => {
    const loadstartLog: string[] = [];
    const toggleLog: string[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(
      createElement(
        "div",
        { onToggle: () => toggleLog.push("parent") },
        createElement("img", { id: "ls-img", onLoadStart: () => loadstartLog.push("img") }),
        createElement("video", { id: "ls-vid", onLoadStart: () => loadstartLog.push("video") }),
        createElement("details", { id: "tg", onToggle: () => toggleLog.push("details") }),
      ),
    );

    (host.querySelector("#ls-img") as HTMLImageElement).dispatchEvent(
      new Event("loadstart", { bubbles: false }),
    );
    (host.querySelector("#ls-vid") as HTMLVideoElement).dispatchEvent(
      new Event("loadstart", { bubbles: false }),
    );
    (host.querySelector("#tg") as HTMLElement).dispatchEvent(
      new Event("toggle", { bubbles: false }),
    );

    expect(loadstartLog).toEqual(["video"]);
    expect(toggleLog).toEqual(["details"]);

    root.unmount();
  });

  it("replays layout and passive effects when hydrating a StrictMode subtree", async () => {
    const log: string[] = [];
    function Child(): unknown {
      useLayoutEffect(() => {
        log.push("layout mount");
        return () => log.push("layout unmount");
      }, []);
      useEffect(() => {
        log.push("effect mount");
        return () => log.push("effect unmount");
      }, []);
      return createElement("span", null, "Hello");
    }

    const tree = createElement(
      StrictMode,
      null,
      createElement("div", null, createElement(Child, null)),
    );
    const host = document.createElement("div");
    host.innerHTML = renderToString(tree);

    const root = hydrateRoot(host, tree);
    await Promise.resolve();
    await Promise.resolve();

    expect(log).toEqual([
      "layout mount",
      "effect mount",
      "layout unmount",
      "effect unmount",
      "layout mount",
      "effect mount",
    ]);

    root.unmount();
  });

  it("defers continuous native event updates past synchronous flushSync", async () => {
    let targetEl: HTMLDivElement | null = null;
    function Hover(): unknown {
      const [hovered, setHovered] = useState(false);
      useLayoutEffect(() => {
        if (targetEl !== null) {
          targetEl.onmouseover = () => setHovered(true);
        }
      });
      return createElement(
        "div",
        {
          id: "hv",
          ref: (el: HTMLDivElement | null) => {
            targetEl = el;
          },
        },
        hovered ? "hovered" : "not hovered",
      );
    }

    const host = document.createElement("div");
    const root = createRoot(host);
    root.render(createElement(Hover, null));
    expect(host.textContent).toBe("not hovered");

    const win = window as unknown as { event?: Event | undefined };
    const ev = new MouseEvent("mouseover", { bubbles: true });
    win.event = ev;
    try {
      (targetEl as unknown as HTMLDivElement).dispatchEvent(ev);
      flushSync();
      expect(host.textContent).toBe("not hovered");
    } finally {
      win.event = undefined;
    }

    await Promise.resolve();
    await Promise.resolve();
    expect(host.textContent).toBe("hovered");

    root.unmount();
  });

  it("fires emulated non-bubbling media bubble handlers before native ref listeners", () => {
    const log: string[] = [];
    let videoEl: HTMLVideoElement | null = null;
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(
      createElement(
        "div",
        {
          onPlayCapture: () => log.push("parent capture"),
          onPlay: () => log.push("parent bubble"),
        },
        createElement("video", {
          onPlayCapture: () => log.push("inner capture"),
          onPlay: () => log.push("inner bubble"),
          ref: (node: HTMLVideoElement | null) => {
            videoEl = node;
            if (node !== null) {
              node.addEventListener("play", (e) => {
                log.push("inner native");
                e.stopPropagation();
              });
            }
          },
        }),
      ),
    );
    flushSync();

    (videoEl as unknown as HTMLVideoElement).dispatchEvent(new Event("play", { bubbles: false }));
    expect(log).toEqual([
      "parent capture",
      "inner capture",
      "inner bubble",
      "parent bubble",
      "inner native",
    ]);

    root.unmount();
  });

  it("synthesizes mouseenter/mouseleave and pointerenter/pointerleave from over/out and keeps beforetoggle target-only", () => {
    const enterLeaveLog: string[] = [];
    const toggleLog: string[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(
      createElement(
        "div",
        {
          id: "outer",
          onMouseEnter: () => enterLeaveLog.push("outer:mouseenter"),
          onMouseLeave: () => enterLeaveLog.push("outer:mouseleave"),
          onPointerEnter: () => enterLeaveLog.push("outer:pointerenter"),
          onPointerLeave: () => enterLeaveLog.push("outer:pointerleave"),
          onBeforeToggle: () => toggleLog.push("outer:beforetoggle"),
        },
        createElement("div", {
          id: "inner",
          onMouseEnter: () => enterLeaveLog.push("inner:mouseenter"),
          onMouseLeave: () => enterLeaveLog.push("inner:mouseleave"),
          onPointerEnter: () => enterLeaveLog.push("inner:pointerenter"),
          onPointerLeave: () => enterLeaveLog.push("inner:pointerleave"),
          onBeforeToggle: () => toggleLog.push("inner:beforetoggle"),
        }),
      ),
    );
    flushSync();

    const outer = host.querySelector("#outer") as HTMLDivElement;
    const inner = host.querySelector("#inner") as HTMLDivElement;

    // Entering inner from outside fires outer then inner top-down
    inner.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: null }));
    // Leaving inner to outer fires only inner (relatedTarget is inside outer)
    inner.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: outer }));
    // Entering inner from outer fires only inner, reported by the `out` of what was left
    outer.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: inner }));
    // Leaving inner to outside fires inner then outer bottom-up
    inner.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: null }));

    expect(enterLeaveLog).toEqual([
      "outer:mouseenter",
      "inner:mouseenter",
      "inner:mouseleave",
      "inner:pointerenter",
      "inner:pointerleave",
      "outer:pointerleave",
    ]);

    // beforetoggle stays target-only
    inner.dispatchEvent(new Event("beforetoggle", { bubbles: false }));
    expect(toggleLog).toEqual(["inner:beforetoggle"]);

    root.unmount();
  });

  it("orders emulated img load/error capture before bubble and bubbles input onChange to parent div", () => {
    const mediaLog: string[] = [];
    const changeLog: string[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(
      createElement(
        "div",
        {
          onLoadCapture: () => mediaLog.push("outer:load:cap"),
          onLoad: () => mediaLog.push("outer:load:bub"),
          onErrorCapture: () => mediaLog.push("outer:error:cap"),
          onError: () => mediaLog.push("outer:error:bub"),
          onChangeCapture: () => changeLog.push("outer:change:cap"),
          onChange: () => changeLog.push("outer:change:bub"),
        },
        createElement("img", {
          id: "im",
          onLoadCapture: () => mediaLog.push("img:load:cap"),
          onLoad: () => mediaLog.push("img:load:bub"),
          onErrorCapture: () => mediaLog.push("img:error:cap"),
          onError: () => mediaLog.push("img:error:bub"),
        }),
        createElement("input", {
          id: "ch",
          type: "text",
          onChangeCapture: () => changeLog.push("input:change:cap"),
          onChange: () => changeLog.push("input:change:bub"),
        }),
      ),
    );
    flushSync();

    const img = host.querySelector("#im") as HTMLImageElement;
    img.dispatchEvent(new Event("load", { bubbles: false }));
    img.dispatchEvent(new Event("error", { bubbles: false }));
    expect(mediaLog).toEqual([
      "outer:load:cap",
      "img:load:cap",
      "img:load:bub",
      "outer:load:bub",
      "outer:error:cap",
      "img:error:cap",
      "img:error:bub",
      "outer:error:bub",
    ]);

    const input = host.querySelector("#ch") as HTMLInputElement;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(changeLog).toEqual([
      "outer:change:cap",
      "input:change:cap",
      "input:change:bub",
      "outer:change:bub",
    ]);

    root.unmount();
  });

  it("hides re-suspended Suspense DOM nodes with display:none, restores inline display on resolve, and rolls back leaked mount siblings", async () => {
    let resolved = false;
    let resolveFn!: () => void;
    const gate = new Promise<void>((res) => {
      resolveFn = () => {
        resolved = true;
        res();
      };
    });

    function AsyncText(props: { readonly text: string }): unknown {
      if (props.text === "B2" && !resolved) throw gate;
      return props.text;
    }

    function App(props: { readonly text: string }): unknown {
      return createElement(
        Suspense,
        { fallback: "Loading..." },
        createElement("div", null, "A"),
        createElement("div", null, createElement(AsyncText, { text: props.text })),
        createElement("div", { style: { display: "inline" } }, "C"),
      );
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(createElement(App, { text: "B" }));
    const divs = Array.from(host.querySelectorAll("div"));
    expect(divs.length).toBe(3);

    root.render(createElement(App, { text: "B2" }));
    const sameDivs = Array.from(host.querySelectorAll("div"));
    expect(sameDivs).toEqual(divs);
    expect(divs[0]?.style.display).toBe("none");
    expect(divs[1]?.style.display).toBe("none");
    expect(divs[2]?.style.display).toBe("none");
    expect(host.textContent).toBe("ABCLoading...");

    resolveFn();
    await gate;
    await new Promise((r) => setTimeout(r, 20));
    expect(Array.from(host.querySelectorAll("div"))).toEqual(divs);
    expect(divs[0]?.style.display).toBe("");
    expect(divs[1]?.style.display).toBe("");
    expect(divs[2]?.style.display).toBe("inline");
    expect(host.textContent).toBe("AB2C");
    root.unmount();

    // Initial mount rollback: sibling "A" must not leak alongside fallback
    const host2 = document.createElement("div");
    const root2 = createRoot(host2);
    const never = new Promise<never>(() => {});
    function Hang(): unknown {
      throw never;
    }
    root2.render(
      createElement(Suspense, { fallback: "Loading..." }, "A", createElement(Hang, null), "C"),
    );
    expect(host2.textContent).toBe("Loading...");
    root2.unmount();
  });

  it("treats onGotPointerCapture and onLostPointerCapture as bubble-phase events, not capture suffixes", () => {
    const log: string[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(
      createElement(
        "div",
        {
          onGotPointerCaptureCapture: () => log.push("outer:got:cap"),
          onGotPointerCapture: () => log.push("outer:got:bub"),
          onLostPointerCaptureCapture: () => log.push("outer:lost:cap"),
          onLostPointerCapture: () => log.push("outer:lost:bub"),
        },
        createElement("div", {
          id: "pc",
          onGotPointerCaptureCapture: () => log.push("inner:got:cap"),
          onGotPointerCapture: () => log.push("inner:got:bub"),
          onLostPointerCaptureCapture: () => log.push("inner:lost:cap"),
          onLostPointerCapture: () => log.push("inner:lost:bub"),
        }),
      ),
    );
    flushSync();

    const target = host.querySelector("#pc") as HTMLDivElement;
    target.dispatchEvent(new Event("gotpointercapture", { bubbles: true, cancelable: true }));
    target.dispatchEvent(new Event("lostpointercapture", { bubbles: true, cancelable: true }));

    expect(log).toEqual([
      "outer:got:cap",
      "inner:got:cap",
      "inner:got:bub",
      "outer:got:bub",
      "outer:lost:cap",
      "inner:lost:cap",
      "inner:lost:bub",
      "outer:lost:bub",
    ]);

    root.unmount();
  });

  it("synthesizes beforeinput from textInput and select from keydown on nearest root, skips non-bubbling root listeners, and refcounts selectionchange", () => {
    const selCalls: unknown[] = [];
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRm = document.removeEventListener.bind(document);
    document.addEventListener = ((
      type: string,
      fn: EventListenerOrEventListenerObject,
      opts?: boolean | AddEventListenerOptions,
    ) => {
      if (type === "selectionchange") selCalls.push(opts);
      return origDocAdd(type, fn, opts);
    }) as typeof document.addEventListener;

    const host = document.createElement("div");
    const host2 = document.createElement("div");
    document.body.appendChild(host);
    document.body.appendChild(host2);

    const addedBubble: string[] = [];
    const origHostAdd = host.addEventListener.bind(host);
    host.addEventListener = ((
      type: string,
      fn: EventListenerOrEventListenerObject,
      opts?: boolean | AddEventListenerOptions,
    ) => {
      if (!(opts === true || (typeof opts === "object" && opts?.capture))) addedBubble.push(type);
      return origHostAdd(type, fn, opts);
    }) as typeof host.addEventListener;

    let root1: ReturnType<typeof createRoot>;
    let root2: ReturnType<typeof createRoot>;
    try {
      root1 = createRoot(host);
      root2 = createRoot(host2);
      expect(selCalls).toEqual([false]);

      const log: string[] = [];
      root1.render(
        createElement(
          "div",
          {
            onPlay: () => {},
            onBeforeInputCapture: (e: Event) => log.push(`before:${e.type}:cap`),
            onBeforeInput: (e: Event) => log.push(`before:${e.type}:bub`),
            onSelectCapture: (e: Event) => log.push(`select:${e.type}:cap`),
            onSelect: (e: Event) => log.push(`select:${e.type}:bub`),
          },
          createElement("input", { id: "inp", type: "text" }),
        ),
      );
      flushSync();
      expect(addedBubble).not.toContain("play");

      const inp = host.querySelector("#inp") as HTMLInputElement;
      inp.dispatchEvent(new Event("textInput", { bubbles: true }));
      inp.focus();
      inp.dispatchEvent(new Event("keydown", { bubbles: true }));
      expect(log).toEqual([
        "before:beforeinput:cap",
        "before:beforeinput:bub",
        "select:select:cap",
        "select:select:bub",
      ]);

      root1.unmount();
      root2.unmount();
    } finally {
      document.addEventListener = origDocAdd;
      document.removeEventListener = origDocRm;
    }
  });
});
