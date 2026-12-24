import {
  type SafePropKey,
  type SafeUrl,
  type TrustedHtml,
  createSecuritySink,
} from "@graftdom/security";
import { describe, expect, it } from "vitest";
import { createContext } from "./context.ts";
import type { HostConfig } from "./contracts.ts";
import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useInsertionEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "./hooks.ts";
import { ErrorBoundary, Fragment, createElement, createPortal } from "./jsx-runtime.ts";
import { createReconciler } from "./reconciler.ts";
import { createMicrotaskScheduler } from "./scheduler.ts";

interface FakeText {
  readonly kind: "text";
  text: string;
  parent: FakeElement | null;
}

interface FakeElement {
  readonly kind: "element";
  readonly tag: string;
  readonly props: Record<string, unknown>;
  readonly children: (FakeElement | FakeText)[];
  parent: FakeElement | null;
  innerHTML?: string;
}

function createHeadlessHost(): {
  readonly host: HostConfig<FakeElement, FakeText>;
  readonly rootContainer: FakeElement;
  readonly portalContainer: FakeElement;
  serialize(node: FakeElement | FakeText): string;
} {
  const security = createSecuritySink();

  function makeEl(tag: string): FakeElement {
    return { kind: "element", tag, props: Object.create(null), children: [], parent: null };
  }

  function removeChild(child: FakeElement | FakeText): void {
    const p = child.parent;
    if (p === null) return;
    const idx = p.children.indexOf(child);
    if (idx !== -1) p.children.splice(idx, 1);
    child.parent = null;
  }

  const host: HostConfig<FakeElement, FakeText> = {
    security,
    createElement: makeEl,
    childNamespace: () => undefined,
    createText(content: string): FakeText {
      return { kind: "text", text: content, parent: null };
    },
    setText(node: FakeText, content: string): void {
      node.text = content;
    },
    insertBefore(
      parent: FakeElement,
      child: FakeElement | FakeText,
      anchor: FakeElement | null,
    ): void {
      removeChild(child);
      child.parent = parent;
      if (anchor === null) {
        parent.children.push(child);
      } else {
        const idx = parent.children.indexOf(anchor);
        if (idx === -1) parent.children.push(child);
        else parent.children.splice(idx, 0, child);
      }
    },
    removeNode: removeChild,
    setProp(node: FakeElement, key: SafePropKey, _prev: unknown, next: unknown): void {
      if (next === undefined) {
        delete node.props[key];
      } else {
        node.props[key] = next;
      }
    },
    setUrlProp(node: FakeElement, key: SafePropKey, safeUrl: SafeUrl): void {
      node.props[key] = safeUrl;
    },
    setTrustedHtml(node: FakeElement, html: TrustedHtml): void {
      node.innerHTML = html;
    },
  };

  function serialize(node: FakeElement | FakeText): string {
    if (node.kind === "text") return node.text;
    const attrs = Object.keys(node.props)
      .sort()
      .map((k) => ` ${k}="${String(node.props[k])}"`)
      .join("");
    const inner = node.innerHTML ?? node.children.map(serialize).join("");
    return `<${node.tag}${attrs}>${inner}</${node.tag}>`;
  }

  return {
    host,
    rootContainer: makeEl("root"),
    portalContainer: makeEl("portal-root"),
    serialize,
  };
}

describe("Reconciler (headless DIP verification)", () => {
  it("mounts, batches useState updates, and flushes synchronously", () => {
    const { host, rootContainer, serialize } = createHeadlessHost();
    const reconciler = createReconciler(host, createMicrotaskScheduler());
    const root = reconciler.createRoot(rootContainer);

    const controls: { setCount?: (v: number | ((p: number) => number)) => void } = {};
    let renderCount = 0;

    function Counter(): unknown {
      renderCount += 1;
      const [count, setCount] = useState(0);
      controls.setCount = setCount;
      return createElement("span", null, `count:${count}`);
    }

    root.render(createElement(Counter, null));
    expect(serialize(rootContainer)).toBe("<root><span>count:0</span></root>");
    expect(renderCount).toBe(1);

    controls.setCount?.((c) => c + 1);
    controls.setCount?.((c) => c + 1);
    root.flushSync();

    expect(serialize(rootContainer)).toBe("<root><span>count:2</span></root>");
    expect(renderCount).toBe(2);
  });

  it("runs insertion -> layout -> passive effects in exact React order with cleanups", () => {
    const { host, rootContainer } = createHeadlessHost();
    const reconciler = createReconciler(host, createMicrotaskScheduler());
    const root = reconciler.createRoot(rootContainer);
    const log: string[] = [];

    function EffectDemo(props: Record<string, unknown>): unknown {
      const step = props["step"] as number;
      useEffect(() => {
        log.push(`passive:${step}`);
        return () => log.push(`cleanup-passive:${step}`);
      }, [step]);
      useLayoutEffect(() => {
        log.push(`layout:${step}`);
        return () => log.push(`cleanup-layout:${step}`);
      }, [step]);
      useInsertionEffect(() => {
        log.push(`insertion:${step}`);
        return () => log.push(`cleanup-insertion:${step}`);
      }, [step]);
      return createElement("div", null, step);
    }

    root.render(createElement(EffectDemo, { step: 1 }));
    root.flushSync();
    expect(log).toEqual(["insertion:1", "layout:1", "passive:1"]);

    log.length = 0;
    root.render(createElement(EffectDemo, { step: 2 }));
    root.flushSync();
    expect(log).toEqual([
      "cleanup-insertion:1",
      "insertion:2",
      "cleanup-layout:1",
      "layout:2",
      "cleanup-passive:1",
      "passive:2",
    ]);

    log.length = 0;
    root.unmount();
    expect(log).toEqual(["cleanup-insertion:2", "cleanup-layout:2", "cleanup-passive:2"]);
  });

  it("reorders keyed children while preserving host node identity", () => {
    const { host, rootContainer, serialize } = createHeadlessHost();
    const reconciler = createReconciler(host, createMicrotaskScheduler());
    const root = reconciler.createRoot(rootContainer);

    root.render(
      createElement(
        "ul",
        null,
        createElement("li", { key: "a" }, "A"),
        createElement("li", { key: "b" }, "B"),
        createElement("li", { key: "c" }, "C"),
      ),
    );
    const ul = rootContainer.children[0] as FakeElement;
    const nodeA = ul.children[0];
    const nodeC = ul.children[2];

    root.render(
      createElement(
        "ul",
        null,
        createElement("li", { key: "c" }, "C"),
        createElement("li", { key: "a" }, "A"),
      ),
    );

    expect(serialize(rootContainer)).toBe("<root><ul><li>C</li><li>A</li></ul></root>");
    expect(ul.children[0]).toBe(nodeC);
    expect(ul.children[1]).toBe(nodeA);
  });

  it("propagates Context, renders Portals, catches ErrorBoundary errors, and runs ref cleanups", () => {
    const { host, rootContainer, portalContainer, serialize } = createHeadlessHost();
    const reconciler = createReconciler(host, createMicrotaskScheduler());
    const root = reconciler.createRoot(rootContainer);
    const ThemeCtx = createContext("light");
    const refLog: string[] = [];

    function Badge(): unknown {
      const theme = useContext(ThemeCtx);
      const id = useId();
      const refObj = useRef<string>("ok");
      return createElement(
        "div",
        {
          id,
          "data-theme": theme,
          ref: (el: unknown) => {
            if (el !== null) refLog.push(`attach:${refObj.current}`);
            return () => refLog.push("cleanup");
          },
        },
        createPortal(createElement("span", null, `modal:${theme}`), portalContainer),
      );
    }

    function Boom(): unknown {
      throw new Error("render-crash");
    }

    root.render(
      createElement(
        ThemeCtx.Provider,
        { value: "dark" },
        createElement(Badge, null),
        createElement(
          ErrorBoundary,
          { fallback: (err: unknown) => createElement("p", null, String((err as Error).message)) },
          createElement(Boom, null),
        ),
      ),
    );

    expect(serialize(portalContainer)).toBe("<portal-root><span>modal:dark</span></portal-root>");
    expect(serialize(rootContainer)).toContain('data-theme="dark"');
    expect(serialize(rootContainer)).toContain("<p>render-crash</p>");
    expect(refLog).toEqual(["attach:ok"]);

    root.unmount();
    expect(refLog).toEqual(["attach:ok", "cleanup"]);
    expect(serialize(portalContainer)).toBe("<portal-root></portal-root>");
  });

  it("supports useReducer and useSyncExternalStore with tearing-free updates", () => {
    const { host, rootContainer, serialize } = createHeadlessHost();
    const reconciler = createReconciler(host, createMicrotaskScheduler());
    const root = reconciler.createRoot(rootContainer);

    let storeValue = 10;
    const listeners = new Set<() => void>();
    const store = {
      subscribe(cb: () => void): () => void {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      getSnapshot(): number {
        return storeValue;
      },
      set(v: number): void {
        storeValue = v;
        for (const cb of listeners) cb();
      },
    };

    const panelControls: { dispatchInc?: (a: "inc") => void } = {};
    function Panel(): unknown {
      const ext = useSyncExternalStore(store.subscribe, store.getSnapshot);
      const [local, dispatch] = useReducer((s: number, a: "inc") => (a === "inc" ? s + 1 : s), 1);
      panelControls.dispatchInc = dispatch;
      return createElement("div", null, `${ext}:${local}`);
    }

    root.render(createElement(Panel, null));
    expect(serialize(rootContainer)).toBe("<root><div>10:1</div></root>");

    store.set(42);
    root.flushSync();
    expect(serialize(rootContainer)).toBe("<root><div>42:1</div></root>");

    panelControls.dispatchInc?.("inc");
    root.flushSync();
    expect(serialize(rootContainer)).toBe("<root><div>42:2</div></root>");

    root.unmount();
    expect(listeners.size).toBe(0);
  });

  it("replaces javascript: URLs during element prop patching", () => {
    const { host, rootContainer, serialize } = createHeadlessHost();
    const reconciler = createReconciler(host, createMicrotaskScheduler());
    const root = reconciler.createRoot(rootContainer);

    root.render(createElement("a", { href: "javascript:alert(1)" }, "evil"));
    expect(serialize(rootContainer)).toContain("React has blocked a javascript: URL");
  });

  it("time-slices default before transition lanes and yields after frameBudgetMs", async () => {
    const { createTimeSlicedScheduler } = await import("./scheduler.ts");
    let clock = 0;
    const macroQueue: Array<() => void> = [];
    const order: string[] = [];

    const sched = createTimeSlicedScheduler({
      frameBudgetMs: 5,
      now: () => clock,
      scheduleMacrotask: (fn) => {
        macroQueue.push(fn);
      },
    });

    sched.schedule("transition", () => {
      order.push("t1");
      clock += 6;
    });
    sched.schedule("transition", () => order.push("t2"));
    sched.schedule("default", () => {
      order.push("d1");
      clock += 6;
    });
    const canceled = sched.schedule("default", () => order.push("canceled"));
    canceled.cancel();
    sched.schedule("sync", () => order.push("sync"));

    // sync executes immediately; others wait for slice
    expect(order).toEqual(["sync"]);
    expect(macroQueue.length).toBe(1);

    // Slice 1 runs default d1 and yields because clock crossed 5ms budget
    macroQueue.shift()?.();
    expect(order).toEqual(["sync", "d1"]);
    expect(macroQueue.length).toBe(1);

    // Slice 2 skips canceled default task, runs transition t1, and yields
    macroQueue.shift()?.();
    expect(order).toEqual(["sync", "d1", "t1"]);
    expect(macroQueue.length).toBe(1);

    // flushSync drains remaining t2 synchronously
    sched.flushSync();
    expect(order).toEqual(["sync", "d1", "t1", "t2"]);
  });

  it("preserves sibling node and ref across 1 <-> N conditional fragment transitions", () => {
    const { host, rootContainer, serialize } = createHeadlessHost();
    const reconciler = createReconciler(host, createMicrotaskScheduler());
    const root = reconciler.createRoot(rootContainer);

    const refEvents: string[] = [];
    let toggle!: () => void;

    function Sibling(): unknown {
      const [node, setNode] = useState<FakeElement | null>(null);
      toggle = () => setNode(null);
      const onRef = useCallback((el: FakeElement | null) => {
        refEvents.push(el !== null ? "attach" : "detach");
        if (el !== null) setNode(el);
      }, []);
      return createElement(
        Fragment,
        null,
        node !== null ? createElement("span", { id: "announcer" }, "on") : null,
        createElement("p", { id: "keep", ref: onRef }, "Saved!"),
      );
    }

    root.render(createElement(Sibling, null));
    root.flushSync();
    expect(serialize(rootContainer)).toBe(
      '<root><span id="announcer">on</span><p id="keep">Saved!</p></root>',
    );
    expect(refEvents).toEqual(["attach"]);

    toggle();
    root.flushSync();
    expect(refEvents).toEqual(["attach"]);
  });
});
