// @vitest-environment happy-dom
import { createPortal } from "@reactant/compat";
import {
  createFromReadableStream,
  registerClientReference,
  renderToReadableStream as renderFlight,
} from "@reactant/compat/rsc";
import {
  Suspense,
  createContext,
  createElement,
  memo,
  use,
  useContext,
  useId,
  useReducer,
  useState,
  useSyncExternalStore,
} from "@reactant/core";
import { createDomCompiledBlockFactory, createDomCompiledBlockListFactory } from "@reactant/dom";
import { createRoot, flushSync, hydrateRoot } from "@reactant/dom/client";
import {
  renderToPipeableStream,
  renderToReadableStream,
  renderToStaticMarkup,
  renderToString,
  renderToStringWithHead,
} from "@reactant/dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const tick = (ms = 10): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function mount(element: unknown): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  root.render(element);
  return { host, root };
}

async function drain(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  const reader = stream.getReader();
  let out = "";
  for (;;) {
    const step = await reader.read();
    if (step.done) return out;
    out += decoder.decode(step.value, { stream: true });
  }
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("server rendering", () => {
  const Field = (): unknown => createElement("i", { id: useId() });
  const idsIn = (html: string): string[] =>
    [...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1] ?? "");

  it("gives sibling components distinct ids", () => {
    const html = renderToString(
      createElement("div", null, createElement(Field, null), createElement(Field, null), [
        createElement(Field, { key: "a" }),
        createElement(Field, { key: "b" }),
      ]),
    );
    expect(new Set(idsIn(html)).size).toBe(4);
  });

  it("hydrates with the same ids, including under identifierPrefix", () => {
    const tree = createElement(
      "div",
      null,
      createElement(Field, null),
      createElement("span", null, createElement(Field, null), "x"),
    );
    const host = document.createElement("div");
    host.innerHTML = renderToString(tree, { identifierPrefix: "app-" });
    const before = idsIn(host.innerHTML);
    const errors: unknown[] = [];
    const Ids = (): unknown => createElement("b", { "data-id": useId() });
    hydrateRoot(host, tree, {
      identifierPrefix: "app-",
      onRecoverableError: (error) => errors.push(error),
    });
    expect(errors).toEqual([]);
    expect(idsIn(host.innerHTML)).toEqual(before);
    const two = mount(
      createElement("div", null, createElement(Ids, null), createElement(Ids, null)),
    );
    const [a, b] = [...two.host.querySelectorAll("b")].map((el) => el.getAttribute("data-id"));
    expect(a).not.toBe(b);
  });

  it("reads the nearest Provider from Context.Consumer", () => {
    const Theme = createContext("default");
    expect(
      renderToString(
        createElement(
          Theme.Provider,
          { value: "provided" },
          createElement(Theme.Consumer, null, (value: string) => value),
        ),
      ),
    ).toBe("provided");
  });

  it("streams content for a component that suspends twice", async () => {
    const first = Promise.resolve(1);
    const second = tick(5).then(() => "DATA");
    const Waterfall = (): unknown => {
      use(first);
      return createElement("b", null, use(second));
    };
    const onError = vi.fn(() => undefined);
    const stream = await renderToReadableStream(
      createElement(Suspense, { fallback: "..." }, createElement(Waterfall, null)),
      { onError },
    );
    expect(await drain(stream)).toContain("<b>DATA</b>");
    expect(onError).not.toHaveBeenCalled();
  });

  it("emits style and script text raw, without letting it close the element", () => {
    expect(renderToStaticMarkup(createElement("style", null, 'a > b{content:"x"}'))).toBe(
      '<style>a > b{content:"x"}</style>',
    );
    expect(renderToStaticMarkup(createElement("style", null, "</style><script>"))).not.toContain(
      "</style><script>",
    );
    expect(renderToStaticMarkup(createElement("script", null, "a</SCRIPT>b"))).not.toContain(
      "a</SCRIPT>",
    );
    expect(
      renderToStaticMarkup(
        createElement("style", { dangerouslySetInnerHTML: { __html: "a>b{}" } }),
      ),
    ).toBe("<style>a>b{}</style>");
  });

  it("puts textarea values in the content and hydrates them cleanly", () => {
    expect(renderToStaticMarkup(createElement("textarea", { value: "h<i", onChange() {} }))).toBe(
      "<textarea>h&lt;i</textarea>",
    );
    expect(renderToStaticMarkup(createElement("textarea", { defaultValue: "\nyo" }))).toBe(
      "<textarea>\n\nyo</textarea>",
    );
    const tree = createElement("textarea", { defaultValue: "yo" });
    const host = document.createElement("div");
    host.innerHTML = renderToString(tree);
    const errors: unknown[] = [];
    hydrateRoot(host, tree, { onRecoverableError: (error) => errors.push(error) });
    expect(errors).toEqual([]);
    expect(host.querySelector("textarea")?.value).toBe("yo");
  });

  it("hoists document metadata without taking SVG titles with it", () => {
    const out = renderToStringWithHead(
      createElement(
        "div",
        null,
        createElement("title", null, "Page"),
        createElement("svg", null, createElement("title", null, "icon")),
        createElement("link-card", null),
      ),
    );
    expect(out.head).toBe("<title>Page</title>");
    expect(out.html).toBe("<div><svg><title>icon</title></svg><link-card></link-card></div>");
  });

  it("waits for a slow reader instead of buffering", async () => {
    const written: string[] = [];
    let drainListener: (() => void) | undefined;
    const end = vi.fn();
    const later = tick(5).then(() => 1);
    const Slow = (): unknown => {
      use(later);
      return "late";
    };
    renderToPipeableStream(
      createElement(Suspense, { fallback: "..." }, createElement(Slow, null)),
    ).pipe({
      write: () => {
        written.push("chunk");
        return false;
      },
      once: (event: string, listener: () => void) => {
        if (event === "drain") drainListener = listener;
      },
      end,
    });
    await tick(30);
    expect(written).toHaveLength(1);
    while (!end.mock.calls.length) {
      drainListener?.();
      await tick(1);
    }
    expect(written.length).toBeGreaterThan(1);
  });
});

describe("hooks and reconciliation", () => {
  it("applies actions with the reducer from the latest render", async () => {
    let dispatch: (action: unknown) => void = () => {};
    const Counter = ({ step }: { step: number }): unknown => {
      const [n, d] = useReducer((s: number, _action: unknown) => s + step, 0);
      dispatch = d;
      return String(n);
    };
    const { host, root } = mount(createElement(Counter, { step: 1 }));
    root.render(createElement(Counter, { step: 10 }));
    dispatch(null);
    await tick();
    expect(host.textContent).toBe("10");
  });

  it("resubscribes an external store when subscribe changes", async () => {
    const log: string[] = [];
    const subscribeTo = (id: string) => () => {
      log.push(`sub ${id}`);
      return () => log.push(`unsub ${id}`);
    };
    const subA = subscribeTo("a");
    const subB = subscribeTo("b");
    const Store = ({ subscribe }: { subscribe: typeof subA }): unknown => {
      useSyncExternalStore(subscribe, () => 1);
      return null;
    };
    const { root } = mount(createElement(Store, { subscribe: subA }));
    root.render(createElement(Store, { subscribe: subA }));
    root.render(createElement(Store, { subscribe: subB }));
    await tick();
    root.unmount();
    expect(log).toEqual(["sub a", "unsub a", "sub b", "unsub b"]);
  });

  it("skips an element whose identity did not change, but still delivers context", () => {
    const Theme = createContext("light");
    let plain = 0;
    let themed = 0;
    let setN: (n: number) => void = () => {};
    let setTheme: (t: string) => void = () => {};
    const Plain = (): unknown => {
      plain += 1;
      return null;
    };
    const Themed = memo(() => {
      themed += 1;
      return createElement("em", null, useContext(Theme));
    });
    const Parent = ({ children }: { children?: unknown }): unknown => {
      const [n, set] = useState(0);
      const [theme, setT] = useState("light");
      setN = set;
      setTheme = setT;
      return createElement(
        Theme.Provider,
        { value: theme },
        createElement("div", null, n, children),
      );
    };
    const { host } = mount(
      createElement(Parent, null, createElement(Plain, null), createElement(Themed, null)),
    );
    flushSync(() => setN(1));
    expect([plain, themed]).toEqual([1, 1]);
    flushSync(() => setTheme("dark"));
    expect([plain, themed]).toEqual([1, 2]);
    expect(host.querySelector("em")?.textContent).toBe("dark");
  });

  it("removes every row that shares a duplicate key", () => {
    const { host, root } = mount(null);
    const list = (keys: string[]): unknown =>
      createElement(
        "ul",
        null,
        keys.map((k) => createElement("li", { key: k }, k)),
      );
    root.render(list(["a", "b", "b", "c"]));
    root.render(list(["c", "a"]));
    expect(host.innerHTML).toBe("<ul><li>c</li><li>a</li></ul>");

    const ul = document.createElement("ul");
    const block = createDomCompiledBlockListFactory<{ k: number; v: string }>(
      "<li> </li>",
      [{ kind: "text", path: [0] }],
      (x) => x.k,
      (x) => [x.v],
    )(ul);
    block.update([{ k: 1, v: "a" }]);
    block.update([
      { k: 2, v: "z" },
      { k: 1, v: "b" },
      { k: 1, v: "c" },
      { k: 3, v: "y" },
    ]);
    block.update([
      { k: 1, v: "d" },
      { k: 1, v: "e" },
    ]);
    block.update([{ k: 9, v: "n" }]);
    expect(ul.innerHTML).toBe("<li>n</li>");
  });

  it("releases a portal container once nothing renders into it", () => {
    const target = document.createElement("div");
    document.body.appendChild(target);
    const added = vi.spyOn(target, "addEventListener");
    const removed = vi.spyOn(target, "removeEventListener");
    const onClick = vi.fn();
    const view = (open: boolean): unknown =>
      createElement(
        "section",
        { onClick },
        open ? createPortal(createElement("button", { onClick() {} }, "x"), target) : null,
      );
    const { root } = mount(view(true));
    target.querySelector("button")?.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    root.render(view(false));
    expect(removed.mock.calls.length).toBe(added.mock.calls.length);
    root.render(view(true));
    target.querySelector("button")?.click();
    expect(onClick).toHaveBeenCalledTimes(2);
  });
});

describe("compiled blocks", () => {
  it("binds event slots as listeners", () => {
    const first = vi.fn();
    const second = vi.fn();
    const host = document.createElement("div");
    const factory = createDomCompiledBlockFactory("<button>go</button>", [
      { kind: "event", path: [], eventName: "click" },
    ]);
    const block = factory([first]);
    block.mount(host, null);
    host.querySelector("button")?.click();
    block.patch([second]);
    host.querySelector("button")?.click();
    block.patch([null]);
    host.querySelector("button")?.click();
    expect([first.mock.calls.length, second.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("RSC", () => {
  it("awaits async components and resolves client references", async () => {
    const Counter = registerClientReference(null, "app/Counter.tsx", "Counter");
    const Server = async (): Promise<unknown> => {
      await tick(1);
      return createElement("main", null, createElement(Counter as never, { start: 2 }));
    };
    const ClientCounter = ({ start }: { start: number }): unknown =>
      createElement("b", null, start);
    const tree = await createFromReadableStream(
      renderFlight(createElement(Server as never, null)),
      {
        resolveClientReference: (id) => (id === "app/Counter.tsx#Counter" ? ClientCounter : null),
      },
    );
    expect(renderToStaticMarkup(tree)).toBe("<main><b>2</b></main>");
  });

  it("fails loudly instead of dropping what it cannot resolve", async () => {
    const Counter = registerClientReference(null, "app/Counter.tsx", "Counter");
    await expect(
      createFromReadableStream(renderFlight(createElement(Counter as never, null))),
    ).rejects.toThrow("app/Counter.tsx#Counter");
    const Boom = async (): Promise<never> => {
      throw new Error("boom");
    };
    await expect(
      createFromReadableStream(
        renderFlight(createElement(Boom as never, null), { onError: () => "digest-1" }),
      ),
    ).rejects.toThrow("digest-1");
  });
});

describe("conformance triage", () => {
  it("re-renders a component that was given no props when its parent renders", () => {
    let label = "one";
    const Label = (): unknown => createElement("b", null, label);
    const Parent = (): unknown => createElement("div", null, createElement(Label));
    const host = document.createElement("div");
    const root = createRoot(host);
    flushSync(() => root.render(createElement(Parent)));
    label = "two";
    flushSync(() => root.render(createElement(Parent)));
    expect(host.textContent).toBe("two");
    root.unmount();
  });

  it("never builds <noscript> content on the client", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    const view = (src: string): unknown =>
      createElement("noscript", null, createElement("img", { src }));
    flushSync(() => root.render(view("/a.png")));
    flushSync(() => root.render(view("/b.png")));
    expect(host.innerHTML).toBe("<noscript></noscript>");
    root.unmount();
  });

  it("names an undefined element type, on the server and the client", () => {
    const element = createElement(undefined as never);
    expect(() => renderToString(element)).toThrow("Element type is invalid: got undefined.");
    const root = createRoot(document.createElement("div"));
    expect(() => flushSync(() => root.render(element))).toThrow("Element type is invalid");
  });

  it("refuses a plain object child on the server instead of overflowing the stack", () => {
    const data = { $: "el", t: "iframe" };
    for (const element of [createElement("div", null, data as never), data as never]) {
      expect(() => renderToString(element)).toThrow("Objects are not valid as a child");
    }
    expect(() => renderToString(createElement("ul", null, ["a", data as never]))).toThrow(
      "Objects are not valid as a child",
    );
  });
});
