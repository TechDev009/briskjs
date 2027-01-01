import { StrictMode } from "@briskjs/compat";
// @vitest-environment happy-dom
/** A long list inside one boundary hydrates in slices and still commits once. */
import {
  Activity,
  Component,
  Suspense,
  createContext,
  createElement,
  use,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "@briskjs/core";
import { flushSync, hydrateRoot } from "@briskjs/dom/client";
import { renderToString } from "@briskjs/dom/server";
import { afterEach, describe, expect, it } from "vitest";

afterEach(() => {
  document.body.innerHTML = "";
});

const ROWS = 64;
const names = Array.from({ length: ROWS }, (_, i) => String(i));

async function laterTasks(): Promise<void> {
  for (let turn = 0; turn < 40; turn += 1) await new Promise((resolve) => setTimeout(resolve, 1));
}

const Suffix = createContext("");

interface Options {
  /** Where the rows sit. */
  readonly shape?: "boundary" | "element" | "component";
  /** Runs at the first pause, with rows still to come. */
  readonly atPause?: () => void;
  /** Runs in every client render of a row. */
  readonly onRow?: (name: string) => void;
}

function setup({ shape = "element", atPause, onRow }: Options = {}) {
  const log: string[] = [];
  const effects: string[] = [];
  const hydrated: string[] = [];
  const errors: unknown[] = [];
  const state = { client: false, seenByParent: -1, setSuffix: (_: string): void => {} };
  const refs = new Set<Element>();

  function Row({ name }: { name: string }): unknown {
    const suffix = useContext(Suffix);
    const ref = useRef<Element | null>(null);
    useLayoutEffect(() => {
      effects.push(name);
      if (ref.current !== null) refs.add(ref.current);
    }, []);
    if (state.client) {
      // 64 rows of 1ms each, against a 5ms slice.
      const end = performance.now() + 1;
      while (performance.now() < end);
      if (hydrated.length === 0 && atPause !== undefined) queueMicrotask(atPause);
      hydrated.push(name);
      onRow?.(name);
    }
    return createElement(
      "button",
      {
        ref,
        onClick: () => log.push(name),
        onMouseEnter: () => log.push(`enter ${name}`),
      },
      name + suffix,
    );
  }
  const rows = (): unknown => names.map((name) => createElement(Row, { key: name, name }));
  const Rows = (): unknown => rows();

  function List(): unknown {
    useLayoutEffect(() => {
      state.seenByParent = refs.size;
      effects.push("list");
    }, []);
    const body =
      shape === "boundary"
        ? rows()
        : createElement("div", null, shape === "element" ? rows() : createElement(Rows, null));
    return createElement("section", null, createElement(Suspense, { fallback: "…" }, body));
  }
  function App(): unknown {
    const [suffix, setSuffix] = useState("");
    state.setSuffix = setSuffix;
    return createElement(Suffix.Provider, { value: suffix }, createElement(List, null));
  }

  const host = document.createElement("div");
  host.innerHTML = renderToString(createElement(App, null));
  document.body.append(host);
  const serverButtons = [...host.querySelectorAll("button")];
  const click = (index: number): void => serverButtons[index]?.click();
  const start = () => {
    state.client = true;
    return hydrateRoot(host, createElement(App, null), {
      onRecoverableError: (error) => errors.push(error),
    });
  };
  return { host, log, effects, hydrated, errors, state, serverButtons, click, start };
}

const sameNodes = (host: Element, before: readonly Element[]): boolean => {
  const now = [...host.querySelectorAll("button")];
  return now.length === before.length && now.every((node, i) => node === before[i]);
};

describe("hydrating a long list inside one boundary", () => {
  for (const shape of ["boundary", "element", "component"] as const) {
    it(`pauses inside the list and commits once (${shape})`, async () => {
      let paused = { rows: 0, effects: -1 };
      const page = setup({
        shape,
        atPause: () => {
          paused = { rows: page.hydrated.length, effects: page.effects.length };
        },
      });
      page.start();
      await laterTasks();
      expect(paused.rows).toBeGreaterThan(0);
      expect(paused.rows).toBeLessThan(ROWS);
      // Only the shell has committed.
      expect(paused.effects).toBe(1);
      expect(page.hydrated).toEqual(names);
      expect(page.effects).toEqual(["list", ...names]);
      expect(sameNodes(page.host, page.serverButtons)).toBe(true);
      expect(page.errors).toEqual([]);
      page.click(0);
      page.click(ROWS - 1);
      expect(page.log).toEqual(["0", String(ROWS - 1)]);
    });
  }

  it("finishes the list for a click, then runs the handler once", async () => {
    let atClick = 0;
    const page = setup({
      atPause: () => {
        page.click(0);
        atClick = page.hydrated.length;
      },
    });
    page.start();
    await laterTasks();
    expect(atClick).toBe(ROWS);
    expect(page.log).toEqual(["0"]);
  });

  it("replays a hover once the list has hydrated", async () => {
    let during: string[] = [];
    const page = setup({
      atPause: () => {
        page.serverButtons[0]?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        during = [...page.log];
      },
    });
    page.start();
    await laterTasks();
    expect(during).toEqual([]);
    expect(page.log).toEqual(["enter 0"]);
  });

  it("finishes the list before an update from above", async () => {
    const page = setup({ atPause: () => flushSync(() => page.state.setSuffix("!")) });
    page.start();
    await laterTasks();
    expect(page.host.querySelectorAll("button")[ROWS - 1]?.textContent).toBe(`${ROWS - 1}!`);
    expect(page.effects).toEqual(["list", ...names]);
    expect(sameNodes(page.host, page.serverButtons)).toBe(true);
    expect(page.errors).toEqual([]);
  });

  it("finishes the list before root.render", async () => {
    const mounted: { root?: ReturnType<typeof hydrateRoot> } = {};
    const page = setup({
      atPause: () => flushSync(() => mounted.root?.render(createElement("p", null, "replaced"))),
    });
    mounted.root = page.start();
    await laterTasks();
    expect(page.host.innerHTML).toBe("<p>replaced</p>");
    expect(page.errors).toEqual([]);
  });

  it("runs no row effect when unmounted mid-list", async () => {
    const mounted: { root?: ReturnType<typeof hydrateRoot> } = {};
    const page = setup({ atPause: () => mounted.root?.unmount() });
    mounted.root = page.start();
    await laterTasks();
    expect(page.hydrated.length).toBeLessThan(ROWS);
    expect(page.effects).toEqual(["list"]);
    expect(page.host.innerHTML).toBe("");
  });

  it("keeps the server HTML when a later row suspends, then hydrates it", async () => {
    let resolve: () => void = () => {};
    const ready = new Promise<void>((done) => {
      resolve = done;
    });
    const page = setup({
      onRow: (name) => {
        if (name === "40") use(ready);
      },
    });
    page.start();
    await laterTasks();
    expect(page.effects).toEqual(["list"]);
    expect(sameNodes(page.host, page.serverButtons)).toBe(true);
    page.click(0);
    expect(page.log).toEqual([]);
    resolve();
    await laterTasks();
    expect(page.effects).toEqual(["list", ...names]);
    expect(sameNodes(page.host, page.serverButtons)).toBe(true);
    expect(page.errors).toEqual([]);
    page.click(0);
    expect(page.log).toEqual(["0"]);
  });

  it("client renders the boundary once when a later row does not match", async () => {
    const page = setup();
    const server = page.serverButtons[40] as Element;
    server.textContent = "stale";
    page.start();
    await laterTasks();
    expect(page.errors.length).toBe(1);
    expect(page.host.querySelectorAll("button").length).toBe(ROWS);
    expect(page.host.querySelectorAll("button")[40]?.textContent).toBe("40");
    expect(page.effects).toEqual(["list", ...names]);
  });
});

/** Rows slow enough that the list cannot finish in one slice, and one extra per row. */
function slowList(row: (name: string, client: boolean) => unknown, atPause?: () => void) {
  const state = { client: false, rendered: 0 };
  const Row = ({ name }: { name: string }): unknown => {
    if (state.client) {
      const end = performance.now() + 1;
      while (performance.now() < end);
      if (state.rendered === 0 && atPause !== undefined) queueMicrotask(atPause);
      state.rendered += 1;
    }
    return row(name, state.client);
  };
  const list = createElement(
    "ul",
    null,
    names.map((name) => createElement(Row, { key: name, name })),
  );
  return { state, list };
}

function serve(element: unknown): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = renderToString(element);
  document.body.append(host);
  return host;
}

describe("what else a paused list has to survive", () => {
  it("drops a nested boundary along with a list that suspends", async () => {
    let resolve: () => void = () => {};
    const ready = new Promise<void>((done) => {
      resolve = done;
    });
    const log: string[] = [];
    const page = slowList((name, client) => {
      if (client && name === "40") use(ready);
      return createElement(
        "li",
        null,
        createElement(
          Suspense,
          { fallback: "…" },
          createElement("button", { onClick: () => log.push(name) }, name),
        ),
      );
    });
    const element = createElement("main", null, createElement(Suspense, null, page.list));
    const host = serve(element);
    const before = [...host.querySelectorAll("button")];
    const errors: unknown[] = [];
    page.state.client = true;
    hydrateRoot(host, element, { onRecoverableError: (error) => errors.push(error) });
    await laterTasks();
    resolve();
    await laterTasks();
    const after = [...host.querySelectorAll("button")];
    expect(after.every((node, i) => node === before[i])).toBe(true);
    expect(after.length).toBe(ROWS);
    expect(errors).toEqual([]);
    for (const button of after) button.click();
    expect(log).toEqual(names);
  });

  it("replays StrictMode effects in the same order as an unsliced hydration", async () => {
    const run = async (slow: boolean): Promise<string[]> => {
      const log: string[] = [];
      const Item = ({ name }: { name: string }): unknown => {
        useLayoutEffect(() => {
          log.push(`on ${name}`);
          return () => log.push(`off ${name}`);
        }, []);
        return createElement("li", null, name);
      };
      const page = slowList((name) => createElement(Item, { name }));
      const element = createElement(StrictMode, null, createElement(Suspense, null, page.list));
      const host = serve(element);
      page.state.client = slow;
      hydrateRoot(host, element);
      await laterTasks();
      return log;
    };
    const unsliced = await run(false);
    expect(unsliced.length).toBeGreaterThanOrEqual(ROWS);
    expect(await run(true)).toEqual(unsliced);
  });

  it("treats an error thrown by a later row as an unsliced hydration does", async () => {
    const run = async (at: string): Promise<string> => {
      const page = slowList((name, client) => {
        if (client && name === at) throw new Error(`row ${name}`);
        return createElement("li", null, name);
      });
      const element = createElement("main", null, createElement(Suspense, null, page.list));
      const host = serve(element);
      page.state.client = true;
      hydrateRoot(host, element, { onRecoverableError: () => {}, onUncaughtError: () => {} });
      await laterTasks();
      return host.innerHTML;
    };
    // Row 0 throws inside the first slice, row 40 well after it.
    expect(await run("40")).toBe(await run("0"));
  });

  it("hydrates a clicked boundary while another is mid-list", async () => {
    const log: string[] = [];
    let seen = { clicked: [] as string[], rows: -1 };
    const page = slowList(
      (name) => createElement("li", null, name),
      () => {
        host.querySelector("button")?.click();
        seen = { clicked: [...log], rows: page.state.rendered };
      },
    );
    const element = createElement(
      "main",
      null,
      createElement(Suspense, null, page.list),
      createElement(
        Suspense,
        null,
        createElement("button", { onClick: () => log.push("other") }, "other"),
      ),
    );
    const host = serve(element);
    page.state.client = true;
    hydrateRoot(host, element);
    await laterTasks();
    expect(seen.clicked).toEqual(["other"]);
    expect(seen.rows).toBeLessThan(ROWS);
    expect(page.state.rendered).toBe(ROWS);
  });
});

/** Slows a client render by 1ms, and runs `atPause` once the first one is done. */
function ticker(atPause?: () => void) {
  const state = { client: false, rendered: 0 };
  const tick = (): void => {
    if (!state.client) return;
    const end = performance.now() + 1;
    while (performance.now() < end);
    if (state.rendered === 0 && atPause !== undefined) queueMicrotask(atPause);
    state.rendered += 1;
  };
  return { state, tick };
}

async function sliced(build: (tick: () => void, client: () => boolean) => unknown) {
  let paused = -1;
  const run = ticker(() => {
    paused = run.state.rendered;
  });
  const element = build(run.tick, () => run.state.client);
  const host = serve(element);
  const before = [...host.querySelectorAll("*")];
  const errors: unknown[] = [];
  run.state.client = true;
  hydrateRoot(host, element, { onRecoverableError: (error) => errors.push(error) });
  await laterTasks();
  const after = [...host.querySelectorAll("*")];
  return {
    host,
    paused,
    rendered: run.state.rendered,
    errors,
    same: after.length === before.length && after.every((node, i) => node === before[i]),
  };
}

describe("trees that are not one long list", () => {
  it("pauses inside a deep tree and keeps effect order", async () => {
    const effects: string[] = [];
    const clicks: string[] = [];
    const page = await sliced((tick) => {
      const Branch = ({ path }: { path: string }): unknown => {
        tick();
        useLayoutEffect(() => {
          effects.push(path);
        }, []);
        if (path.length === 6) {
          return createElement("button", { onClick: () => clicks.push(path) }, path);
        }
        return createElement(
          "div",
          null,
          createElement(Branch, { path: `${path}0` }),
          createElement(Branch, { path: `${path}1` }),
        );
      };
      return createElement(Suspense, null, createElement(Branch, { path: "r" }));
    });
    expect(page.paused).toBeGreaterThan(0);
    expect(page.paused).toBeLessThan(63);
    expect(page.rendered).toBe(63);
    expect(page.same).toBe(true);
    expect(page.errors).toEqual([]);
    const postOrder = (path: string): string[] =>
      path.length === 6 ? [path] : [...postOrder(`${path}0`), ...postOrder(`${path}1`), path];
    expect(effects).toEqual(postOrder("r"));
    for (const button of page.host.querySelectorAll("button")) button.click();
    expect(clicks.length).toBe(32);
  });

  it("pauses among the options of a select and keeps its value", async () => {
    const page = await sliced((tick) => {
      const Option = ({ name }: { name: string }): unknown => {
        tick();
        return createElement("option", { value: name }, name);
      };
      return createElement(
        Suspense,
        null,
        createElement(
          "select",
          { defaultValue: "50" },
          names.map((name) => createElement(Option, { key: name, name })),
        ),
      );
    });
    expect(page.paused).toBeLessThan(ROWS);
    expect(page.host.querySelector("select")?.value).toBe("50");
    expect(page.same).toBe(true);
    expect(page.errors).toEqual([]);
  });

  it("pauses under suppressHydrationWarning and stays quiet", async () => {
    const page = await sliced((tick, client) => {
      const Item = ({ name }: { name: string }): unknown => {
        tick();
        return createElement(
          "li",
          { suppressHydrationWarning: true },
          client() ? `c${name}` : name,
        );
      };
      return createElement(
        Suspense,
        null,
        createElement(
          "ul",
          { suppressHydrationWarning: true },
          names.map((name) => createElement(Item, { key: name, name })),
        ),
      );
    });
    expect(page.paused).toBeLessThan(ROWS);
    expect(page.errors).toEqual([]);
    expect(page.host.querySelectorAll("li")[ROWS - 1]?.textContent).toBe(String(ROWS - 1));
    expect(page.same).toBe(true);
  });

  it("pauses inside an Activity", async () => {
    const page = await sliced((tick) => {
      const Item = ({ name }: { name: string }): unknown => {
        tick();
        return createElement("li", null, name);
      };
      return createElement(
        Activity,
        { mode: "visible" },
        createElement(
          "ul",
          null,
          names.map((name) => createElement(Item, { key: name, name })),
        ),
      );
    });
    expect(page.paused).toBeGreaterThan(0);
    expect(page.paused).toBeLessThan(ROWS);
    expect(page.same).toBe(true);
    expect(page.errors).toEqual([]);
  });
});

describe("class components as rows", () => {
  const run = async (act: "finish" | "unmount" | "suspend") => {
    const calls = { mounted: [] as string[], unmounted: [] as string[] };
    let resolve: () => void = () => {};
    const ready = new Promise<void>((done) => {
      resolve = done;
    });
    const mounted: { root?: ReturnType<typeof hydrateRoot> } = {};
    const timer = ticker(act === "unmount" ? () => mounted.root?.unmount() : undefined);
    class Row extends Component<Record<string, unknown>> {
      override componentDidMount(): void {
        calls.mounted.push(String(this.props["name"]));
      }
      override componentWillUnmount(): void {
        calls.unmounted.push(String(this.props["name"]));
      }
      override render(): unknown {
        timer.tick();
        if (act === "suspend" && timer.state.client && this.props["name"] === "40") use(ready);
        return createElement("li", null, String(this.props["name"]));
      }
    }
    const element = createElement(
      Suspense,
      null,
      createElement(
        "ul",
        null,
        names.map((name) => createElement(Row, { key: name, name })),
      ),
    );
    const host = serve(element);
    timer.state.client = true;
    mounted.root = hydrateRoot(host, element);
    await laterTasks();
    resolve();
    await laterTasks();
    return calls;
  };

  it("mounts each once, in order", async () => {
    expect(await run("finish")).toEqual({ mounted: names, unmounted: [] });
  });

  it("unmounts none that never mounted", async () => {
    expect(await run("unmount")).toEqual({ mounted: [], unmounted: [] });
  });

  it("unmounts none while retrying after a suspension", async () => {
    expect(await run("suspend")).toEqual({ mounted: names, unmounted: [] });
  });
});

describe("a boundary that suspends part way, in one slice", () => {
  it("mounts each class once", async () => {
    let client = false;
    const mounted: string[] = [];
    let resolve: () => void = () => {};
    const ready = new Promise<void>((done) => {
      resolve = done;
    });
    class Row extends Component<Record<string, unknown>> {
      override componentDidMount(): void {
        mounted.push(String(this.props["name"]));
      }
      override render(): unknown {
        if (client && this.props["name"] === "2") use(ready);
        return createElement("li", null, "x");
      }
    }
    const element = createElement(
      Suspense,
      null,
      createElement(
        "ul",
        null,
        ["0", "1", "2", "3"].map((name) => createElement(Row, { key: name, name })),
      ),
    );
    const host = serve(element);
    client = true;
    hydrateRoot(host, element);
    await laterTasks();
    resolve();
    await laterTasks();
    expect(mounted).toEqual(["0", "1", "2", "3"]);
  });
});
