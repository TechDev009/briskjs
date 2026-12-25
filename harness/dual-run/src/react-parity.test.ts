// @vitest-environment happy-dom
/** Expected values are what React 19 produces for the same components. */
import {
  Activity,
  Component,
  Suspense,
  createContext,
  createPortal,
  forwardRef,
  createElement as h,
  startTransition,
  useActionState,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "@briskjs/compat";
import { createRoot, flushSync, hydrateRoot } from "@briskjs/dom/client";
import { renderToString } from "@briskjs/dom/server";
import { STRICT_SECURITY_POLICY } from "@briskjs/security";
import { afterEach, describe, expect, it, vi } from "vitest";

const roots: { unmount(): void }[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
});

function mount(element: unknown, options?: Parameters<typeof createRoot>[1]) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container, options);
  roots.push(root);
  flushSync(() => root.render(element));
  return { container, root };
}

/** An edit by the user: the DOM changes first, then the event fires. */
function type(field: Element, value: string): void {
  const prototype = Object.getPrototypeOf(field) as object;
  Object.getOwnPropertyDescriptor(prototype, "value")?.set?.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

const get = <T extends Element = HTMLInputElement>(root: Element, selector: string): T =>
  root.querySelector(selector) as T;

describe("a hidden Activity", () => {
  it("adds no element and hides each node, in a portal and a nested fallback too", async () => {
    const target = document.body.appendChild(document.createElement("section"));
    const never = new Promise(() => {});
    const Never = (): unknown => {
      throw never;
    };
    let set: (next: { hidden: boolean; display: string }) => void = () => {};
    const App = (): unknown => {
      const [state, setState] = useState({ hidden: true, display: "block" });
      set = setState;
      return h(
        Activity,
        { mode: state.hidden ? "hidden" : "visible" },
        h("i", { style: { display: state.display } }, "s"),
        "text",
        createPortal(h("b", null, "p"), target),
        h(Suspense, { fallback: h("em", null, "wait") }, h(Never, null)),
      );
    };
    const { container } = mount(h(App, null));
    // Hidden content renders in a later task.
    await new Promise((resolve) => setTimeout(resolve, 10));
    const hidden = 'style="display: none !important;"';
    expect(container.innerHTML).toBe(`<i ${hidden}>s</i><em ${hidden}>wait</em>`);
    expect(target.innerHTML).toBe(`<b ${hidden}>p</b>`);

    // A new display while hidden is the one restored.
    flushSync(() => set({ hidden: true, display: "grid" }));
    flushSync(() => set({ hidden: false, display: "grid" }));
    expect(container.innerHTML.replaceAll(' style=""', "")).toBe(
      '<i style="display: grid;">s</i>text<em>wait</em>',
    );
    expect(target.innerHTML.replaceAll(' style=""', "")).toBe("<b>p</b>");
  });
});

describe("showing and hiding an Activity", () => {
  const nextTask = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 10));
  const log: string[] = [];
  class Watched extends Component {
    override componentDidMount(): void {
      log.push("didMount");
    }
    override componentDidUpdate(): void {
      log.push("didUpdate");
    }
    override componentWillUnmount(): void {
      log.push("willUnmount");
    }
    override render(): unknown {
      return h("i", null, (this.props as { v: number }).v);
    }
  }
  const watch = h as unknown as (type: unknown, props: object) => unknown;

  function activity(render: (v: number) => unknown, hidden = false) {
    let set: (next: { hidden: boolean; v: number }) => void = () => {};
    const App = (): unknown => {
      const [state, setState] = useState({ hidden, v: 1 });
      set = setState;
      return h(Activity, { mode: state.hidden ? "hidden" : "visible" }, render(state.v));
    };
    log.length = 0;
    const mounted = mount(h(App, null));
    return {
      ...mounted,
      set: (next: { hidden: boolean; v: number }) => flushSync(() => set(next)),
    };
  }

  it("tells classes and refs, and reports no update while hidden", async () => {
    const ref = (node: unknown): void => void log.push(node ? "ref" : "unref");
    const { set, container } = activity((v) => watch(Watched, { v, ref }));
    await nextTask();
    set({ hidden: true, v: 1 });
    expect(log.splice(0).sort()).toEqual(["didMount", "ref", "unref", "willUnmount"]);
    set({ hidden: true, v: 2 });
    await nextTask();
    expect(container.textContent).toBe("2");
    expect(log).toEqual([]);
    set({ hidden: false, v: 2 });
    expect(log.sort()).toEqual(["didMount", "ref"]);
  });

  it("neither mounts nor attaches anything while hidden from the start", async () => {
    const ref = (node: unknown): void => void log.push(node ? "ref" : "unref");
    const { root } = activity(
      (v) => [watch(Watched, { v, key: "c" }), h("b", { ref, key: "b" })],
      true,
    );
    await nextTask();
    expect(log).toEqual([]);
    root.unmount();
    expect(log).toEqual([]);
  });

  it("applies an update to hidden content in a later task", async () => {
    let bump: () => void = () => {};
    const Count = (): unknown => {
      const [n, setN] = useState(0);
      bump = () => setN((value) => value + 1);
      return h("b", null, n);
    };
    const { container } = activity(() => h(Count, null), true);
    await nextTask();
    flushSync(() => bump());
    expect(container.textContent).toBe("0");
    await nextTask();
    expect(container.textContent).toBe("1");
  });

  it("keeps hidden whatever changes inside, an error boundary's fallback included", async () => {
    let fail: () => void = () => {};
    let grow: () => void = () => {};
    const Fail = (): unknown => {
      const [bad, setBad] = useState(false);
      fail = () => setBad(true);
      if (bad) throw new Error("x");
      return h("q", null, "ok");
    };
    class Catch extends Component {
      override state = { failed: false };
      static getDerivedStateFromError(): { failed: boolean } {
        return { failed: true };
      }
      override render(): unknown {
        return this.state.failed ? h("s", null, "caught") : (this.props as { c: unknown }).c;
      }
    }
    const Grow = (): unknown => {
      const [more, setMore] = useState(false);
      grow = () => setMore(true);
      return more ? h("u", null, "u") : "";
    };
    const { container } = activity(
      () => [watch(Catch, { key: "c", c: h(Fail, null), v: 0 }), h(Grow, { key: "g" })],
      true,
    );
    await vi.waitFor(() => expect(container.querySelector("q")).not.toBeNull(), { timeout: 4000 });
    fail();
    grow();
    const hidden = 'style="display: none !important;"';
    // The boundary's fallback can take more than one task to render on a loaded machine.
    await vi.waitFor(
      () => expect(container.innerHTML).toBe(`<s ${hidden}>caught</s><u ${hidden}>u</u>`),
      { timeout: 4000 },
    );
  });

  it("shows no fallback for content that suspends while hidden", async () => {
    const never = new Promise(() => {});
    const Never = (): unknown => {
      throw never;
    };
    const { container } = mount(
      h(
        Suspense,
        { fallback: h("s", null, "wait") },
        h("u", null, "1"),
        h(Activity, { mode: "hidden" }, h(Never, null)),
        h("u", null, "2"),
      ),
    );
    await nextTask();
    expect(container.innerHTML).toBe("<u>1</u><u>2</u>");
  });
});

describe("effect cleanup order", () => {
  const log: string[] = [];
  function useTrace(name: string): void {
    useEffect(() => () => void log.push(`passive ${name}`), [name]);
    useLayoutEffect(() => () => void log.push(`layout ${name}`), [name]);
  }
  function Child({ name }: { name: string }) {
    useTrace(name);
    return null;
  }
  function Parent() {
    useTrace("parent");
    return h("div", null, h(Child, { name: "a" }), h(Child, { name: "b" }));
  }
  const expected = [
    "layout parent",
    "layout a",
    "layout b",
    "passive parent",
    "passive a",
    "passive b",
  ];

  it("runs every layout cleanup before any passive one when a root unmounts", () => {
    const { root } = mount(h(Parent));
    log.length = 0;
    root.unmount();
    expect(log).toEqual(expected);
  });

  it("keeps that order when an update removes a subtree", () => {
    let hide = (): void => {};
    function App() {
      const [shown, setShown] = useState(true);
      hide = () => setShown(false);
      return shown ? h(Parent) : null;
    }
    mount(h(App));
    log.length = 0;
    flushSync(hide);
    expect(log).toEqual(expected);
  });

  it("sends a passive cleanup error to the error boundary", () => {
    class Boundary extends Component<{ children?: unknown }, { error: string }> {
      override state = { error: "" };
      static getDerivedStateFromError(error: unknown) {
        return { error: (error as Error).message };
      }
      override render() {
        return this.state.error || (this.props.children as never);
      }
    }
    function Faulty() {
      useEffect(
        () => () => {
          throw new Error("cleanup failed");
        },
        [],
      );
      return null;
    }
    let hide = (): void => {};
    function App() {
      const [shown, setShown] = useState(true);
      hide = () => setShown(false);
      return h(Boundary, null, shown ? h(Faulty) : null);
    }
    const { container } = mount(h(App));
    flushSync(() => {});
    flushSync(hide);
    flushSync(() => {});
    expect(container.textContent).toBe("cleanup failed");
  });
});

describe("a component that never mounted", () => {
  it("is not rendered into the DOM by a setter kept from its failed render", async () => {
    let fail = true;
    let resolve = (): void => {};
    const waiting = new Promise<void>((r) => {
      resolve = r;
    });
    let set = (_: string): void => {};
    function Child() {
      const [text, setText] = useState("Hello");
      set = setText;
      if (fail) throw waiting;
      return text;
    }
    const { container } = mount(h("div", null, h(Suspense, { fallback: "Loading" }, h(Child))));
    flushSync(() => set("Hi"));
    expect(container.textContent).toBe("Loading");
    fail = false;
    resolve();
    await waiting;
    await new Promise((r) => setTimeout(r, 0));
    flushSync(() => {});
    expect(container.textContent).toBe("Hello");
  });
});

describe("an update that throws with no error boundary", () => {
  it("is reported to onUncaughtError and takes the tree down", async () => {
    const reported: string[] = [];
    let fail = (): void => {};
    function App() {
      const [bad, setBad] = useState(false);
      fail = () => setBad(true);
      if (bad) throw new Error("boom");
      return h("b", null, "ok");
    }
    const { container } = mount(h(App), {
      onUncaughtError: (error) => void reported.push((error as Error).message),
    });
    fail();
    await new Promise((r) => setTimeout(r, 0));
    expect(reported).toEqual(["boom"]);
    expect(container.innerHTML).toBe("");
  });
});

describe("useActionState", () => {
  it("runs no further action once one has thrown, as React cancels them", () => {
    const ran: string[] = [];
    let dispatch = (_: string): void => {};
    function App() {
      const [state, run] = useActionState((_state: string, next: string) => {
        ran.push(next);
        throw new Error("x");
      }, "idle");
      dispatch = run;
      return h("b", null, state);
    }
    mount(h(App), { onUncaughtError: () => {} });
    flushSync(() => startTransition(() => dispatch("first")));
    flushSync(() => startTransition(() => dispatch("after the error")));
    expect(ran).toEqual(["first"]);
  });
});

describe("a render that throws", () => {
  function failing(times: number) {
    let left = times;
    let attempts = 0;
    function App() {
      const [value] = useState("content");
      attempts += 1;
      if (left-- > 0) throw new Error("boom");
      return h("b", null, value);
    }
    return { App, attempts: () => attempts };
  }

  it("is retried once, and a recovery is reported", async () => {
    const { App, attempts } = failing(1);
    const reported: unknown[] = [];
    const { container } = mount(h(App), {
      onRecoverableError: (error) => void reported.push((error as Error).cause),
    });
    await Promise.resolve();
    expect(container.textContent).toBe("content");
    expect(attempts()).toBe(2);
    expect((reported[0] as Error).message).toBe("boom");
  });

  it("counts as an error when the retry throws too", () => {
    const { App, attempts } = failing(2);
    const caught: string[] = [];
    mount(h(App), { onUncaughtError: (error) => void caught.push((error as Error).message) });
    expect(caught).toEqual(["boom"]);
    expect(attempts()).toBe(2);
  });
});

describe("onChange and onSelect", () => {
  type Handled = { stopPropagation(): void; persist(): void; isDefaultPrevented(): boolean };

  it("stop at the handler that calls stopPropagation", () => {
    const ran: string[] = [];
    const stop = (name: string) => (event: Handled) => {
      ran.push(name);
      event.stopPropagation();
    };
    const { container } = mount(
      h(
        "div",
        { onChange: () => ran.push("parent"), onSelect: () => ran.push("parent") },
        h("input", { onChange: stop("change"), onSelect: stop("select") }),
      ),
    );
    const input = get(container, "input");
    input.focus();
    type(input, "abc");
    input.setSelectionRange(1, 2);
    input.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: "a" }));
    expect(ran).toEqual(["change", "select"]);
  });

  it("ignore selectionchange on a field, and give a full event for one on the document", () => {
    const seen: boolean[] = [];
    const onSelect = (event: Handled) => {
      event.persist();
      seen.push(event.isDefaultPrevented());
    };
    const { container } = mount(h("input", { defaultValue: "abc", onSelect }));
    const input = get(container, "input");
    input.focus();
    input.setSelectionRange(1, 2);
    input.dispatchEvent(new Event("selectionchange", { bubbles: true }));
    expect(seen).toEqual([]);
    document.dispatchEvent(new Event("selectionchange"));
    expect(seen).toEqual([false]);
  });
});

describe("effects of components updated together", () => {
  it("run in tree order, children first, whatever order they were updated in", () => {
    const log: string[] = [];
    const bump: Record<string, () => void> = {};
    function useTrace(name: string) {
      const [n, setN] = useState(0);
      bump[name] = () => setN((v) => v + 1);
      useLayoutEffect(() => void log.push(`${name}${n}`));
    }
    function Leaf({ name }: { name: string }) {
      useTrace(name);
      return null;
    }
    const leaves = h("u", null, h(Leaf, { name: "A" }), h(Leaf, { name: "B" }));
    function Parent() {
      useTrace("P");
      return h("b", null, leaves);
    }
    mount(h(Parent));
    log.length = 0;
    flushSync(() => {
      bump["P"]?.();
      bump["B"]?.();
      bump["A"]?.();
    });
    expect(log).toEqual(["A1", "B1", "P1"]);
  });
});

describe("a store update", () => {
  let value = 0;
  const listeners = new Set<() => void>();
  const subscribe = (f: () => void) => {
    listeners.add(f);
    return () => listeners.delete(f);
  };
  const set = (next: number) => {
    value = next;
    for (const f of listeners) f();
  };
  function Item() {
    return h(
      "i",
      null,
      useSyncExternalStore(subscribe, () => value),
    );
  }

  it("is batched with the other updates of the same event handler", () => {
    value = 0;
    const { container } = mount(h(Item));
    flushSync(() => {});
    flushSync(() => {
      set(1);
      expect(container.textContent).toBe("0");
    });
    expect(container.textContent).toBe("1");
  });

  it("renders after the remaining layout effects, not in the middle of them", () => {
    value = 0;
    const seen: (string | null)[] = [];
    function App() {
      const [n, setN] = useState(0);
      useLayoutEffect(() => setN(1), []);
      useLayoutEffect(() => {
        if (n !== 1) return;
        set(1);
        seen.push(document.querySelector("i")?.textContent ?? null);
      }, [n]);
      return h(Item);
    }
    const { container } = mount(h(App));
    flushSync(() => {});
    expect(seen).toEqual(["0"]);
    expect(container.textContent).toBe("1");
  });
});

describe("data: URLs", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";

  it("are allowed for an image's src, on the client and the server", () => {
    const { container } = mount(h("img", { src: png }));
    expect(container.querySelector("img")?.getAttribute("src")).toBe(png);
    expect(renderToString(h("img", { src: png }))).toContain(png);
  });

  it("stay blocked everywhere else under the strict policy", () => {
    for (const vnode of [
      h("img", { src: "data:text/html,x" }),
      h("iframe", { src: png }),
      h("a", { href: png }),
      h("script", { src: png }),
    ]) {
      expect(() => renderToString(vnode, { securityPolicy: STRICT_SECURITY_POLICY })).toThrow(
        "Blocked disallowed URL scheme",
      );
    }
  });
});

describe("hydration mismatches without a handler", () => {
  const hydrate = async (server: string, element: unknown) => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const container = document.createElement("div");
    container.innerHTML = server;
    hydrateRoot(container, element);
    await new Promise((resolve) => setTimeout(resolve, 20));
    vi.unstubAllGlobals();
    return { reported, html: container.innerHTML.replace(/<!--.*?-->/g, "") };
  };

  it("are reported once, as React does", async () => {
    const { reported, html } = await hydrate("<p>b</p>", h("p", null, "a"));
    expect(reported).toHaveBeenCalledTimes(1);
    expect(html).toBe("<p>a</p>");
  });

  it("leave nodes after the root's content alone and say nothing", async () => {
    const { reported, html } = await hydrate("<p>a</p><i>added</i>", h("p", null, "a"));
    expect(reported).not.toHaveBeenCalled();
    expect(html).toBe("<p>a</p><i>added</i>");
  });
});

describe("URL schemes by default", () => {
  const blocked =
    "javascript:throw new Error('React has blocked a javascript: URL as a security precaution.')";

  it("are left alone, and javascript: is replaced without failing the render", () => {
    const view = () =>
      h(
        "p",
        null,
        h("a", { id: "app", href: "cursor://open" }),
        h("a", { id: "file", href: "blob:https://x/1" }),
        h("a", { id: "js", href: "javascript:alert(1)" }),
      );
    const { container } = mount(h(view, null));
    expect(container.querySelector("#app")?.getAttribute("href")).toBe("cursor://open");
    expect(container.querySelector("#file")?.getAttribute("href")).toBe("blob:https://x/1");
    expect(container.querySelector("#js")?.getAttribute("href")).toBe(blocked);
    const server = document.createElement("div");
    server.innerHTML = renderToString(h(view, null));
    expect(server.innerHTML).toBe(container.innerHTML);
  });
});

describe("SVG namespace", () => {
  it("holds for elements added by a later render, and through a portal", () => {
    let show = (): void => {};
    let layer: Element | null = null;
    function Late() {
      const [on, setOn] = useState(false);
      show = () => setOn(true);
      return on ? h("rect", { id: "late" }) : null;
    }
    function App() {
      const [g, setG] = useState<Element | null>(null);
      layer = g;
      return h(
        "div",
        null,
        h("svg", null, h(Late), h("g", { ref: setG })),
        g && createPortal(h("circle", { id: "portal" }), g),
      );
    }
    const { container } = mount(h(App));
    flushSync(() => {});
    flushSync(show);
    expect(layer).not.toBeNull();
    for (const id of ["late", "portal"]) {
      expect(container.querySelector(`#${id}`)?.namespaceURI).toBe("http://www.w3.org/2000/svg");
    }
  });
});

describe("an update during render", () => {
  it("keeps the effects of the pass it replaces", () => {
    const log: string[] = [];
    function App() {
      const [n, setN] = useState(0);
      if (n === 0) setN(1);
      useLayoutEffect(() => void log.push("layout"), []);
      useEffect(() => void log.push("passive"), []);
      useEffect(() => void log.push(`n=${n}`), [n]);
      return null;
    }
    mount(h(App));
    flushSync(() => {});
    expect(log).toEqual(["layout", "passive", "n=1"]);
  });
});

describe("skipped renders", () => {
  it("stops when updates cancel out, as with a new ref callback on every render", () => {
    let renders = 0;
    function App() {
      const [, setNode] = useState<Element | null>(null);
      renders += 1;
      return h("i", { ref: (el: Element | null) => setNode(el) });
    }
    mount(h(App));
    flushSync(() => {});
    expect(renders).toBeLessThanOrEqual(3);
  });

  it("re-renders a context reader only when a context it read changes", () => {
    const Fixed = createContext("fixed");
    const Changing = createContext(0);
    let renders = 0;
    let bump = (): void => {};
    function Reader() {
      useContext(Fixed);
      renders += 1;
      return null;
    }
    const reader = h(Reader);
    function App() {
      const [n, setN] = useState(0);
      bump = () => setN(1);
      return h(Changing.Provider, { value: n }, reader);
    }
    mount(h(App));
    renders = 0;
    flushSync(bump);
    expect(renders).toBe(0);
  });

  it("applies defaultProps in createElement, to forwardRef too", () => {
    const Field = forwardRef((props: { label?: string }) => h("b", null, props.label));
    (Field as unknown as { defaultProps: object }).defaultProps = { label: "default" };
    const { container } = mount(h(Field));
    expect(container.textContent).toBe("default");
  });
});

describe("style and value", () => {
  const style = {
    width: 200,
    margin: -1,
    opacity: 0.5,
    zIndex: 3,
    WebkitLineClamp: 2,
    flex: 1,
    top: 0,
    "--gap": 4,
  };
  const expected = {
    width: "200px",
    margin: "-1px",
    opacity: "0.5",
    "z-index": "3",
    "-webkit-line-clamp": "2",
    top: "0",
    "--gap": "4",
  };

  it("gives bare numbers a px unit only where the property has one", () => {
    // happy-dom accepts `width: 200`, which a browser drops, so record what is written.
    const written: Record<string, string> = {};
    const proto = Object.getPrototypeOf(document.createElement("div").style) as CSSStyleDeclaration;
    const spy = vi.spyOn(proto, "setProperty").mockImplementation((name, value) => {
      written[name] = String(value);
    });
    mount(h("div", { style }));
    spy.mockRestore();
    expect(written).toMatchObject(expected);
  });

  it("writes `value` on elements that are not form fields", () => {
    const { container } = mount(
      h("div", null, h("button", { value: "on" }, "x"), h("progress", { value: 0.6 })),
    );
    expect(get(container, "button").getAttribute("value")).toBe("on");
    expect(get(container, "progress").getAttribute("value")).toBe("0.6");
  });
});

describe("controlled form fields", () => {
  const noop = (): void => {};

  it("keeps the value and checked attributes in step, so form.reset() keeps state", () => {
    let fill = (): void => {};
    function App() {
      const [text, setText] = useState("");
      const [on, setOn] = useState(true);
      fill = () => {
        setText("set");
        setOn(false);
      };
      return h(
        "form",
        null,
        h("input", { id: "text", value: text, onChange: noop }),
        h("textarea", { value: text, onChange: noop }),
        h("input", { id: "box", type: "checkbox", checked: on, onChange: noop }),
      );
    }
    const { container } = mount(h(App));
    const text = get(container, "#text");
    expect(text.getAttribute("value")).toBe("");
    expect(get(container, "#box").defaultChecked).toBe(true);
    flushSync(fill);
    expect(text.getAttribute("value")).toBe("set");
    get<HTMLFormElement>(container, "form").reset();
    expect(text.value).toBe("set");
    expect(get<HTMLTextAreaElement>(container, "textarea").value).toBe("set");
  });

  it("puts back an edit that state does not accept", () => {
    function App() {
      const [digits, setDigits] = useState("1");
      return h(
        "div",
        null,
        h("input", { id: "fixed", value: "fixed", onChange: noop }),
        h("input", { id: "silent", value: "silent" }),
        h("input", {
          id: "digits",
          value: digits,
          onChange: (event: { target: HTMLInputElement }) => {
            if (/^\d*$/.test(event.target.value)) setDigits(event.target.value);
          },
        }),
        h("textarea", { value: "area", onChange: noop }),
        h("input", { id: "box", type: "checkbox", checked: false, onChange: noop }),
        h(
          "select",
          { value: "b", onChange: noop },
          h("option", { value: "a" }, "A"),
          h("option", { value: "b" }, "B"),
        ),
      );
    }
    const { container } = mount(h(App));
    for (const id of ["#fixed", "#silent", "textarea"]) type(get(container, id), "typed");
    expect(get(container, "#fixed").value).toBe("fixed");
    expect(get(container, "#silent").value).toBe("silent");
    expect(get<HTMLTextAreaElement>(container, "textarea").value).toBe("area");

    type(get(container, "#digits"), "12");
    expect(get(container, "#digits").value).toBe("12");
    type(get(container, "#digits"), "12x");
    expect(get(container, "#digits").value).toBe("12");

    get(container, "#box").click();
    expect(get(container, "#box").checked).toBe(false);

    const select = get<HTMLSelectElement>(container, "select");
    select.value = "a";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(select.value).toBe("b");
  });

  it("puts a whole radio group back", () => {
    const radio = (id: string, checked: boolean) =>
      h("input", { id, type: "radio", name: "group", checked, onChange: noop });
    const { container } = mount(h("form", null, radio("one", true), radio("two", false)));
    get(container, "#two").click();
    expect(get(container, "#one").checked).toBe(true);
    expect(get(container, "#two").checked).toBe(false);
  });

  it("leaves a number being typed as it is while it still means the same number", () => {
    function App() {
      const [n, setN] = useState(1);
      return h("input", {
        type: "number",
        value: n,
        onChange: (event: { target: HTMLInputElement }) => setN(Number(event.target.value)),
      });
    }
    const { container } = mount(h(App));
    type(get(container, "input"), "1.50");
    expect(get(container, "input").value).toBe("1.50");
  });

  it("puts edits back after hydration", () => {
    const App = () =>
      h(
        "div",
        null,
        h("input", { id: "fixed", value: "fixed", onChange: noop }),
        h("input", { id: "box", type: "checkbox", checked: false, onChange: noop }),
      );
    const container = document.body.appendChild(document.createElement("div"));
    container.innerHTML = renderToString(h(App));
    let root: { unmount(): void } | undefined;
    flushSync(() => {
      root = hydrateRoot(container, h(App));
    });
    roots.push(root as { unmount(): void });
    flushSync(() => {});
    type(get(container, "#fixed"), "typed");
    get(container, "#box").click();
    expect(get(container, "#fixed").value).toBe("fixed");
    expect(get(container, "#box").checked).toBe(false);
  });
});
