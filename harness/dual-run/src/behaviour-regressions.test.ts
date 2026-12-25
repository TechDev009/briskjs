// @vitest-environment happy-dom
/**
 * Public behaviour that upstream React tests exposed. Expected values are stock React's, so
 * these run without a React baseline installed.
 */
import * as React from "@briskjs/compat";
import { createPortal } from "@briskjs/compat";
import { createRoot, flushSync, hydrateRoot } from "@briskjs/dom/client";
import { renderToString } from "@briskjs/dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// biome-ignore lint/suspicious/noExplicitAny: classes and elements are written untyped on purpose.
const R = React as any;
const h = R.createElement;
const tick = (ms = 15): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function mount(element: unknown): { host: HTMLElement; root: ReturnType<typeof createRoot> } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host, { onCaughtError: () => {} });
  flushSync(() => root.render(element));
  return { host, root };
}

function deferred(): { promise: Promise<void>; release: () => void } {
  let release: () => void = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

class Boundary extends R.Component {
  static getDerivedStateFromError(error: Error): unknown {
    return { message: error.message };
  }
  state = { message: "" };
  render(): unknown {
    // biome-ignore lint/suspicious/noExplicitAny: the untyped base has no instance members.
    const self = this as any;
    return self.state.message ? h("p", null, self.state.message) : self.props.children;
  }
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("where a self-updating component inserts", () => {
  const between = (child: unknown): unknown =>
    h("div", null, h("u", null, "1"), child, h("i", null, "3"));

  it("keeps its place when it goes from nothing to something and back", () => {
    let set: (on: boolean) => void = () => {};
    const Toggle = (): unknown => {
      const [on, setOn] = R.useState(false);
      set = setOn;
      return on && h("b", null, "2");
    };
    const { host } = mount(between(h(Toggle)));
    for (const on of [true, false, true]) {
      flushSync(() => set(on));
      expect(host.innerHTML).toBe(`<div><u>1</u>${on ? "<b>2</b>" : ""}<i>3</i></div>`);
    }
  });

  it("appends to its own list, not to the end of the parent", () => {
    let set: (n: number) => void = () => {};
    const List = (): unknown => {
      const [n, setN] = R.useState(1);
      set = setN;
      return Array.from({ length: n }, (_, i) => h("li", { key: i }, i));
    };
    const { host } = mount(h("ul", null, h(List), h("li", null, "end")));
    flushSync(() => set(3));
    expect(host.textContent).toBe("012end");
  });

  it("keeps state when one child gains a sibling", () => {
    let grow: (on: boolean) => void = () => {};
    let mounts = 0;
    const Child = (): unknown => {
      R.useState(() => {
        mounts += 1;
        return 0;
      });
      return "child";
    };
    const View = (): unknown => {
      const [on, setOn] = R.useState(false);
      grow = setOn;
      const child = h(Child, { key: "c" });
      return on ? [child, h("b", { key: "b" })] : child;
    };
    mount(h(View));
    flushSync(() => grow(true));
    flushSync(() => grow(false));
    expect(mounts).toBe(1);
  });
});

describe("Suspense", () => {
  it("shows the fallback when a descendant suspends on its own update", async () => {
    const data = deferred();
    let load: () => void = () => {};
    const View = (): unknown => {
      const [wanted, setWanted] = R.useState(false);
      load = () => setWanted(true);
      if (wanted) R.use(data.promise);
      return h("b", null, wanted ? "two" : "one");
    };
    const { host } = mount(h(R.Suspense, { fallback: "wait" }, h(View)));
    flushSync(() => load());
    expect(host.innerHTML).toBe('<b style="display: none !important;">one</b>wait');
    data.release();
    await tick();
    expect(host.textContent).toBe("two");
  });

  it("keeps the server HTML while hydration waits", async () => {
    const data = deferred();
    let onClient = false;
    const View = (): unknown => {
      if (onClient) R.use(data.promise);
      const [n, setN] = R.useState(0);
      return h("button", { onClick: () => setN(n + 1) }, n);
    };
    const tree = h(
      "div",
      null,
      h(R.Suspense, { fallback: "wait" }, h(View)),
      h("i", null, "after"),
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.innerHTML = renderToString(tree);
    const served = host.innerHTML;
    const button = host.querySelector("button");
    const errors: unknown[] = [];
    onClient = true;
    flushSync(() => {
      hydrateRoot(host, tree, { onRecoverableError: (error) => errors.push(error) });
    });
    expect(host.innerHTML).toBe(served);
    data.release();
    await tick();
    button?.click();
    await tick();
    expect(host.querySelector("button")).toBe(button);
    expect(button?.textContent).toBe("1");
    expect(errors).toEqual([]);
  });

  it("renders the fallback on the server when a child throws", () => {
    const Bad = (): unknown => {
      throw new Error("boom");
    };
    expect(renderToString(h(R.Suspense, { fallback: "wait" }, h(Bad)))).toBe(
      "<!--$!--><template></template>wait<!--/$-->",
    );
  });
});

describe("errors reach the boundary", () => {
  const within = (child: unknown): unknown => h(Boundary, null, h("div", null, child));

  it("from a descendant's own update", () => {
    let fail: () => void = () => {};
    const Later = (): unknown => {
      const [broken, setBroken] = R.useState(false);
      fail = () => setBroken(true);
      if (broken) throw new Error("update");
      return "ok";
    };
    const { host } = mount(within(h(Later)));
    flushSync(() => fail());
    expect(host.innerHTML).toBe("<p>update</p>");
  });

  it.each(["useEffect", "useLayoutEffect"])("from %s", async (hook) => {
    const Effect = (): unknown => {
      R[hook](() => {
        throw new Error(hook);
      }, []);
      return "ok";
    };
    const { host } = mount(within(h(Effect)));
    await tick();
    expect(host.innerHTML).toBe(`<p>${hook}</p>`);
  });

  it.each([false, true])("from a form action (async: %s)", async (later) => {
    const action = (): unknown => {
      if (later) return Promise.reject(new Error("action"));
      throw new Error("action");
    };
    const { host } = mount(within(h("form", { action }, h("button", null, "go"))));
    host.querySelector("button")?.click();
    await tick();
    expect(host.innerHTML).toBe("<p>action</p>");
  });
});

describe("class updates", () => {
  it("runs the update lifecycles for setState and then its callback", () => {
    const calls: string[] = [];
    let view: { setState: (partial: unknown, done: () => void) => void } | undefined;
    class View extends R.Component {
      state = { n: 0 };
      shouldComponentUpdate(): boolean {
        calls.push("should");
        return true;
      }
      getSnapshotBeforeUpdate(): string {
        calls.push("snapshot");
        return "s";
      }
      componentDidUpdate(_p: unknown, _s: unknown, snapshot: string): void {
        calls.push(`did ${snapshot}`);
      }
      render(): unknown {
        view = this as never;
        calls.push("render");
        // biome-ignore lint/suspicious/noExplicitAny: as above.
        return (this as any).state.n;
      }
    }
    const { host } = mount(h(View));
    calls.length = 0;
    flushSync(() => view?.setState({ n: 1 }, () => calls.push("callback")));
    expect(calls).toEqual(["should", "render", "snapshot", "did s", "callback"]);
    expect(host.textContent).toBe("1");
  });

  it("ignores setState after unmount", () => {
    let view: { setState: (partial: unknown) => void } | undefined;
    class View extends R.Component {
      render(): unknown {
        view = this as never;
        return null;
      }
    }
    const { root } = mount(h(View));
    flushSync(() => root.unmount());
    expect(() => view?.setState({})).not.toThrow();
  });
});

describe("useActionState", () => {
  it("runs actions one at a time, each given the last result", async () => {
    let send: (n: number) => void = () => {};
    const View = (): unknown => {
      const [total, dispatch] = R.useActionState(async (previous: number, n: number) => {
        await tick(5);
        return previous + n;
      }, 0);
      send = dispatch;
      return total;
    };
    const { host } = mount(h(View));
    R.startTransition(() => {
      send(1);
      send(2);
    });
    await vi.waitFor(() => expect(host.textContent).toBe("3"), { timeout: 4000 });
  });

  it("refuses a dispatch while rendering instead of looping", () => {
    const View = (): unknown => {
      const [, dispatch] = R.useActionState(async () => 0, 0);
      dispatch();
      return null;
    };
    expect(() => renderToString(h("div", null, h(View)))).not.toThrow(RangeError);
    const host = document.createElement("div");
    const root = createRoot(host, { onUncaughtError: () => {} });
    expect(() => flushSync(() => root.render(h(View)))).not.toThrow(RangeError);
  });
});

describe("renderer robustness", () => {
  it("a render loop in one root does not poison the others", () => {
    const Loop = (): unknown => {
      const [n, setN] = R.useState(0);
      R.useLayoutEffect(() => setN(n + 1));
      return n;
    };
    const other = createRoot(document.createElement("div"), { onUncaughtError: () => {} });
    try {
      flushSync(() => other.render(h(Loop)));
    } catch {}
    let set: (n: number) => void = () => {};
    const Fine = (): unknown => {
      const [n, setN] = R.useState(0);
      set = setN;
      return n;
    };
    const { host } = mount(h(Fine));
    flushSync(() => set(7));
    expect(host.textContent).toBe("7");
  });

  it("runs every effect cleanup of a commit before any setup", () => {
    const log: string[] = [];
    let set: (n: number) => void = () => {};
    const Effect = ({ name, n }: { name: string; n: number }): unknown => {
      R.useLayoutEffect(() => {
        log.push(`setup ${name}`);
        return () => log.push(`cleanup ${name}`);
      }, [n]);
      return null;
    };
    const View = (): unknown => {
      const [n, setN] = R.useState(0);
      set = setN;
      return [h(Effect, { key: "a", name: "a", n }), h(Effect, { key: "b", name: "b", n })];
    };
    mount(h(View));
    log.length = 0;
    flushSync(() => set(1));
    expect(log).toEqual(["cleanup a", "cleanup b", "setup a", "setup b"]);
  });

  it("renders bigint children on the client and the server", () => {
    const { host } = mount(h("p", null, 10n, " ", [20n]));
    expect(host.textContent).toBe("10 20");
    expect(renderToString(h("p", null, 10n))).toBe("<p>10</p>");
  });

  it("applies render-phase state and class statics on the server", () => {
    const Counter = (): unknown => {
      const [n, setN] = R.useState(0);
      if (n < 2) setN(n + 1);
      return n;
    };
    class Named extends R.Component {
      static defaultProps = { greeting: "hi" };
      static getDerivedStateFromProps(props: { greeting: string }): unknown {
        return { text: props.greeting };
      }
      state = { text: "" };
      render(): unknown {
        // biome-ignore lint/suspicious/noExplicitAny: as above.
        return (this as any).state.text;
      }
    }
    expect(renderToString(h("p", null, h(Counter)))).toBe("<p>2</p>");
    expect(renderToString(h("p", null, h(Named)))).toBe("<p>hi</p>");
  });
});

describe("events a browser sends", () => {
  const fire = (node: Element | null, type: string, init: MouseEventInit = {}): void => {
    node?.dispatchEvent(new MouseEvent(type, { bubbles: true, ...init }));
  };

  it("dispatch once while a portal into document.body is mounted", () => {
    const log: string[] = [];
    const View = (): unknown =>
      h(
        "form",
        { onSubmit: () => log.push("submit"), onClick: () => log.push("click") },
        h("b", null, "x"),
        createPortal(h("i", null, "modal"), document.body),
      );
    const { host } = mount(h(View));
    fire(host.querySelector("b"), "click");
    host.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true }));
    fire(document.body, "click");
    expect(log).toEqual(["click", "submit"]);
  });

  it("enter once, from over, ignoring the native enter", () => {
    let entered = 0;
    const { host } = mount(
      h("button", {
        onPointerEnter: () => {
          entered += 1;
        },
        onMouseEnter: () => {
          entered += 1;
        },
      }),
    );
    const button = host.querySelector("button");
    for (const type of ["pointerenter", "mouseenter"]) fire(button, type, { bubbles: false });
    expect(entered).toBe(0);
    fire(button, "pointerover");
    fire(button, "mouseover");
    expect(entered).toBe(2);
  });

  it("run both onInput and onChange, and give an ancestor onChange each edit", () => {
    const log: string[] = [];
    const { host } = mount(
      h(
        "form",
        { onChange: () => log.push("form") },
        h("input", {
          onInput: () => log.push("input"),
          onChange: () => log.push("change"),
        }),
      ),
    );
    const field = host.querySelector("input");
    field?.dispatchEvent(new Event("input", { bubbles: true }));
    field?.dispatchEvent(new Event("change", { bubbles: true }));
    expect(log).toEqual(["input", "change", "form"]);
  });

  it("report a selection only when it moves", () => {
    let selects = 0;
    const { host } = mount(
      h("input", {
        defaultValue: "abc",
        onSelect: () => {
          selects += 1;
        },
      }),
    );
    const field = host.querySelector("input") as HTMLInputElement;
    field.focus();
    const key = (type: string): void => {
      field.dispatchEvent(new KeyboardEvent(type, { bubbles: true }));
    };
    field.setSelectionRange(1, 1);
    key("keyup");
    key("keydown");
    key("keyup");
    expect(selects).toBe(1);
  });

  it("serializes an input's attributes in React's order", () => {
    expect(
      renderToString(h("input", { value: "v", name: "n", type: "text", readOnly: true })),
    ).toBe('<input type="text" readonly="" name="n" value="v"/>');
  });
});
