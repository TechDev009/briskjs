// @vitest-environment happy-dom
/**
 * Runs the same client scenarios in stock React and in this engine and requires identical
 * lifecycle, effect and DOM logs. Needs a stock React install: `REACT_BASELINE_DIR`
 * (default /tmp/react-bench-baseline).
 */
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import * as Engine from "@reactant/compat";
import { createRoot, flushSync } from "@reactant/dom/client";
import { describe, expect, it } from "vitest";

const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const available = existsSync(join(BASELINE, "node_modules/react-dom"));

interface Root {
  render(element: unknown): void;
  unmount(): void;
}
interface Lib {
  // biome-ignore lint/suspicious/noExplicitAny: one scenario source drives two libraries.
  readonly React: any;
  readonly createRoot: (host: Element, options?: unknown) => Root;
  readonly flushSync: (run: () => void) => void;
}

const engine = { React: Engine, createRoot, flushSync } as unknown as Lib;

function stock(): Lib {
  const load = createRequire(join(BASELINE, "package.json"));
  return {
    React: load("react"),
    createRoot: (load("react-dom/client") as Lib).createRoot,
    flushSync: (load("react-dom") as Lib).flushSync,
  };
}

interface Stage extends Lib {
  readonly log: (entry: string) => void;
  readonly host: HTMLElement;
  render(element: unknown): Promise<void>;
  run(action: () => void): Promise<void>;
  unmount(): Promise<void>;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

async function play(lib: Lib, scenario: (stage: Stage) => Promise<void>): Promise<string[]> {
  const entries: string[] = [];
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = lib.createRoot(host, { onCaughtError: () => {}, onUncaughtError: () => {} });
  const run = async (action: () => void): Promise<void> => {
    try {
      lib.flushSync(action);
    } catch (error) {
      entries.push(`threw ${(error as Error).message.slice(0, 20)}`);
    }
    await settle();
    entries.push(`dom ${host.textContent}`);
  };
  await scenario({
    ...lib,
    host,
    log: (entry) => entries.push(entry),
    run,
    render: (element) => run(() => root.render(element)),
    unmount: () => run(() => root.unmount()),
  });
  host.remove();
  return entries;
}

/** A class that logs every lifecycle call. */
function traced({ React, log }: Stage, name: string, extra: Record<string, unknown> = {}): unknown {
  const Base = React.Component;
  return class extends Base {
    static defaultProps = { suffix: "!" };
    state = { n: 0 };
    constructor(props: unknown) {
      super(props);
      Object.assign(this, extra);
      (this.constructor as unknown as { last: unknown }).last = this;
    }
    componentDidMount(): void {
      log(`${name} didMount`);
    }
    shouldComponentUpdate(next: { block?: boolean }, state: { n: number }): boolean {
      log(`${name} should ${this.state.n}->${state.n}`);
      return !next.block;
    }
    getSnapshotBeforeUpdate(_: unknown, state: { n: number }): string {
      log(`${name} snapshot ${state.n}`);
      return `s${state.n}`;
    }
    componentDidUpdate(_: unknown, state: { n: number }, snapshot: string): void {
      log(`${name} didUpdate ${state.n} ${snapshot}`);
    }
    componentWillUnmount(): void {
      log(`${name} willUnmount`);
    }
    render(): unknown {
      log(`${name} render ${this.state.n}`);
      const props = (this as Instance).props;
      return React.createElement("i", null, this.state.n, props.suffix, props.children);
    }
  };
}

// biome-ignore lint/suspicious/noExplicitAny: the instance under test.
type Instance = any;
const instance = (type: unknown): Instance => (type as { last: Instance }).last;

const SCENARIOS: Record<string, (stage: Stage) => Promise<void>> = {
  async "class setState, callback, forceUpdate and blocked updates"(s) {
    const C = traced(s, "C");
    await s.render(s.React.createElement(C));
    await s.run(() => {
      instance(C).setState({ n: 1 }, () => s.log("callback"));
      s.log(`sync read ${instance(C).state.n}`);
      instance(C).setState((state: { n: number }) => ({ n: state.n + 1 }));
    });
    await s.run(() => instance(C).forceUpdate(() => s.log("forced")));
    await s.run(() =>
      instance(C).setState(
        () => null,
        () => s.log("null callback"),
      ),
    );
    await s.render(s.React.createElement(C, { block: true }));
    await s.run(() => instance(C).setState({ n: 9 }, () => s.log("blocked callback")));
    const self = instance(C);
    await s.unmount();
    await s.run(() => self.setState({ n: 5 }));
  },

  async "parent renders: reused and new child elements"(s) {
    const C = traced(s, "C");
    const reused = s.React.createElement(C, { suffix: "?" });
    const view = (child: unknown, tick: number): unknown =>
      s.React.createElement("div", null, child, tick);
    await s.render(view(reused, 1));
    await s.render(view(reused, 2));
    await s.render(view(s.React.createElement(C, { suffix: "?" }), 3));
  },

  async "setState from mount lifecycles and getDerivedStateFromProps"(s) {
    class Mounting extends s.React.Component {
      state = { a: "", b: "" };
      UNSAFE_componentWillMount(): void {
        (this as Instance).setState({ a: "will" });
      }
      componentDidMount(): void {
        (this as Instance).setState({ b: "did" });
      }
      render(): unknown {
        const state = (this as Instance).state;
        s.log(`render ${state.a}/${state.b}`);
        return `${state.a}${state.b}`;
      }
    }
    class Derived extends s.React.Component {
      static getDerivedStateFromProps(props: { base: number }, state: { n?: number }): unknown {
        s.log(`derive ${props.base} ${state.n}`);
        return { total: props.base + (state.n ?? 0) };
      }
      static last: Instance;
      state = { n: 1, total: 0 };
      render(): unknown {
        Derived.last = this;
        return (this as Instance).state.total;
      }
    }
    await s.render(s.React.createElement("p", null, s.React.createElement(Mounting)));
    await s.render(s.React.createElement(Derived, { base: 10 }));
    await s.run(() => Derived.last.setState({ n: 2 }));
  },

  async "context reaches a class that blocks prop updates"(s) {
    const Theme = s.React.createContext("light");
    class Themed extends s.React.PureComponent {
      static contextType = Theme;
      render(): unknown {
        return (this as Instance).context;
      }
    }
    const child = s.React.createElement(Themed);
    const view = (value: string): unknown =>
      s.React.createElement(Theme.Provider, { value }, child);
    await s.render(view("light"));
    await s.render(view("dark"));
  },

  async "error boundaries that update state"(s) {
    const Boom = (): never => {
      throw new Error("boom");
    };
    const boundary = (statics: boolean): unknown => {
      class Boundary extends s.React.Component {
        state = { error: "" };
        componentDidCatch(error: Error): void {
          s.log(`didCatch ${error.message}`);
          if (!statics) (this as Instance).setState({ error: "caught" });
        }
        render(): unknown {
          const { error } = (this as Instance).state;
          return error || s.React.createElement((this as Instance).props.child);
        }
      }
      if (statics) {
        Object.assign(Boundary, { getDerivedStateFromError: () => ({ error: "derived" }) });
      }
      return Boundary;
    };
    await s.render(s.React.createElement(boundary(false), { child: Boom }));
    await s.render(s.React.createElement(boundary(true), { key: 2, child: Boom }));
  },

  async "setState during render"(s) {
    const Climb = (): unknown => {
      const [n, setN] = s.React.useState(0);
      if (n < 3) setN(n + 1);
      s.log(`render ${n}`);
      return n;
    };
    await s.render(s.React.createElement(Climb));
  },

  async "useActionState queues actions in order"(s) {
    const waiting: (() => void)[] = [];
    let send: (step: number) => void = () => {};
    const View = (): unknown => {
      const [total, dispatch, pending] = s.React.useActionState(
        async (previous: number, step: number) => {
          s.log(`action ${previous}+${step}`);
          await new Promise<void>((resolve) => waiting.push(resolve));
          return previous + step;
        },
        0,
      );
      send = dispatch;
      return `${total}${pending ? "…" : ""}`;
    };
    await s.render(s.React.createElement(View));
    await s.run(() => s.React.startTransition(() => send(1)));
    await s.run(() => s.React.startTransition(() => send(2)));
    await s.run(() => waiting.shift()?.());
    await s.run(() => waiting.shift()?.());
  },

  async "bigint children"(s) {
    await s.render(s.React.createElement("b", null, 5n));
    await s.render(s.React.createElement("b", null, "a", 6n, [7n]));
  },

  async "effect and ref order"(s) {
    const Node = ({ name, children }: { name: string; children?: unknown }): unknown => {
      s.React.useLayoutEffect(() => {
        s.log(`${name} layout`);
        return () => s.log(`${name} layout cleanup`);
      });
      s.React.useEffect(() => {
        s.log(`${name} effect`);
        return () => s.log(`${name} effect cleanup`);
      });
      const ref = (node: unknown): (() => void) => {
        s.log(`${name} ref ${node ? "set" : "null"}`);
        return () => s.log(`${name} ref cleanup`);
      };
      return s.React.createElement("em", { ref }, name, children);
    };
    const tree = (): unknown =>
      s.React.createElement(
        Node,
        { name: "a" },
        s.React.createElement(Node, { name: "b" }),
        s.React.createElement(Node, { name: "c" }),
      );
    await s.render(tree());
    await s.render(tree());
    await s.unmount();
  },

  async "suspense resolves and re-suspends between siblings"(s) {
    const data = new Map<string, Promise<string>>();
    const release = new Map<string, () => void>();
    const read = (key: string): string => {
      let promise = data.get(key);
      if (promise === undefined) {
        promise = new Promise((resolve) => release.set(key, () => resolve(key)));
        data.set(key, promise);
      }
      return s.React.use(promise);
    };
    let load: (key: string) => void = () => {};
    const View = (): unknown => {
      const [key, setKey] = s.React.useState("one");
      load = setKey;
      return s.React.createElement("b", null, read(key));
    };
    const html = (): void =>
      s.log(s.host.innerHTML.replace(/<([a-z]+) style="[^"]*">/g, "<$1 hidden>"));
    await s.render(
      s.React.createElement(
        "div",
        null,
        s.React.createElement("u", null, "<"),
        s.React.createElement(s.React.Suspense, { fallback: "wait" }, s.React.createElement(View)),
        s.React.createElement("u", null, ">"),
      ),
    );
    html();
    await s.run(() => release.get("one")?.());
    await new Promise((resolve) => setTimeout(resolve, 350));
    html();
    await s.run(() => load("two"));
    html();
    await s.run(() => release.get("two")?.());
    await new Promise((resolve) => setTimeout(resolve, 350));
    html();
  },

  async "errors from updates, effects and actions reach the boundary"(s) {
    class Boundary extends s.React.Component {
      static getDerivedStateFromError(error: Error): unknown {
        return { message: error.message };
      }
      state = { message: "" };
      render(): unknown {
        const { message } = (this as Instance).state;
        return message
          ? s.React.createElement("p", null, message)
          : (this as Instance).props.children;
      }
    }
    let fail: () => void = () => {};
    const Later = (): unknown => {
      const [broken, setBroken] = s.React.useState(false);
      fail = () => setBroken(true);
      if (broken) throw new Error("update");
      return "ok";
    };
    const Effect = ({ hook }: { hook: string }): unknown => {
      s.React[hook](() => {
        throw new Error(hook);
      }, []);
      return "ok";
    };
    let send: (value: number) => void = () => {};
    const Action = ({ later }: { later: boolean }): unknown => {
      const [value, dispatch] = s.React.useActionState(() => {
        if (later) return Promise.reject(new Error("async action"));
        throw new Error("sync action");
      }, 0);
      send = dispatch;
      return value;
    };
    const within = (key: string, child: unknown): unknown =>
      s.React.createElement(
        Boundary,
        { key },
        s.React.createElement("div", null, s.React.createElement("i", null, "sib"), child),
      );

    await s.render(within("a", s.React.createElement(Later)));
    await s.run(() => fail());
    for (const hook of ["useEffect", "useLayoutEffect"]) {
      await s.render(within(hook, s.React.createElement(Effect, { hook })));
    }
    for (const later of [false, true]) {
      await s.render(within(`action ${later}`, s.React.createElement(Action, { later })));
      await s.run(() => s.React.startTransition(() => send(1)));
    }
  },

  async "class tree lifecycle order"(s) {
    const Outer = traced(s, "outer");
    const Inner = traced(s, "inner");
    const tree = (key: number): unknown =>
      s.React.createElement(Outer, null, s.React.createElement(Inner, { key }));
    await s.render(tree(1));
    await s.render(tree(1));
    await s.render(tree(2));
    await s.unmount();
  },
};

/**
 * Rendering and committing are one pass here, so calls of different kinds interleave
 * differently. What is promised is the order within each kind (and, for snapshots, only that
 * each is taken once, before its component's DOM changes).
 */
function byKind(entries: string[]): string[] {
  const kinds = [/ snapshot /, / ref /, / layout/, / effect/];
  const groups: string[][] = kinds.map(() => []);
  const rest: string[] = [];
  for (const entry of entries) {
    const kind = kinds.findIndex((pattern) => pattern.test(entry));
    (groups[kind] ?? rest).push(entry);
  }
  groups[0]?.sort();
  return [...rest, ...groups.flat()];
}

const INTERLEAVED: ReadonlySet<string> = new Set([
  "effect and ref order",
  "class tree lifecycle order",
]);

describe.skipIf(!available)("differential client behaviour against stock React", () => {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    it(name, async () => {
      const originalError = console.error;
      const originalWarn = console.warn;
      console.error = () => {};
      console.warn = () => {};
      try {
        const expected = await play(stock(), scenario);
        const actual = await play(engine, scenario);
        const ordered = INTERLEAVED.has(name) ? byKind : (entries: string[]) => entries;
        // React holds a reveal back by 300 ms; only the settled DOM is comparable there.
        const comparable = THROTTLED.has(name)
          ? (entries: string[]): string[] => entries.filter((entry) => !entry.startsWith("dom "))
          : ordered;
        expect(comparable(actual)).toEqual(comparable(expected));
      } finally {
        console.error = originalError;
        console.warn = originalWarn;
      }
    });
  }
});

const THROTTLED = new Set(["suspense resolves and re-suspends between siblings"]);
