// @vitest-environment happy-dom
import {
  Children,
  Component,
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
} from "@reactant/compat";
import { Suspense } from "@reactant/core";
import { createRoot, flushSync, hydrateRoot } from "@reactant/dom/client";
import { renderToString } from "@reactant/dom/server";
import { afterEach, describe, expect, it } from "vitest";

describe("React 19 public-API conformance suite (@reactant/*)", () => {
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
    expect(html).toContain("<!--$!--><template></template><span>...</span><!--/$-->");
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
});
