// @vitest-environment happy-dom
import { Children, cloneElement, isValidElement } from "@graftdom/compat";
import {
  Component,
  PureComponent,
  Suspense,
  createElement,
  forwardRef,
  lazy,
  memo,
  use,
  useDeferredValue,
  useImperativeHandle,
  useRef,
  useState,
  useTransition,
} from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { afterEach, describe, expect, it } from "vitest";

describe("Phase 2 ecosystem & UI library gauntlet", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("supports Radix Slot (asChild) via cloneElement + Children.only + forwardRef + useImperativeHandle", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function Slot(props: Record<string, unknown>): unknown {
      const child = Children.only(props["children"]);
      expect(isValidElement(child)).toBe(true);
      return cloneElement(child, {
        className:
          `${String(props["className"] ?? "")} ${String(child.props["className"] ?? "")}`.trim(),
        "data-slot": "radix-like",
      });
    }

    interface InputHandle {
      focusAndMark(): string;
    }

    const FancyInput = forwardRef<InputHandle, Record<string, unknown>>((props, ref) => {
      const innerRef = useRef<HTMLInputElement | null>(null);
      useImperativeHandle(ref, () => ({
        focusAndMark(): string {
          innerRef.current?.focus();
          return `focused:${String(props["label"] ?? "")}`;
        },
      }));
      return createElement("input", { ref: innerRef, className: "child-input" });
    });

    const handleRef: { current: InputHandle | null } = { current: null };

    root.render(
      createElement(
        "div",
        null,
        createElement(
          Slot,
          { className: "slot-cls" },
          createElement("button", { className: "btn-cls" }, "Go"),
        ),
        createElement(FancyInput, { ref: handleRef, label: "email" }),
      ),
    );

    const btn = container.querySelector("button") as HTMLButtonElement;
    expect(btn.getAttribute("class")).toBe("slot-cls btn-cls");
    expect(btn.getAttribute("data-slot")).toBe("radix-like");
    expect(handleRef.current?.focusAndMark()).toBe("focused:email");

    root.unmount();
  });

  it("supports Suspense with React 19 use(promise) and lazy() code splitting", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    let resolveData: ((value: string) => void) | undefined;
    const dataPromise = new Promise<string>((r) => {
      resolveData = r;
    });

    function AsyncReader(): unknown {
      const text = use(dataPromise);
      return createElement("p", { id: "loaded" }, text);
    }

    const LazyWidget = lazy(async () => ({
      default: () => createElement("span", { id: "lazy-ok" }, "LazyLoaded"),
    }));

    root.render(
      createElement(
        Suspense,
        { fallback: createElement("div", { id: "loading" }, "Loading...") },
        createElement(AsyncReader, null),
        createElement(LazyWidget, null),
      ),
    );

    expect(container.querySelector("#loading")?.textContent).toBe("Loading...");

    resolveData?.("Fetched!");
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    // LazyWidget initiates its loader after AsyncReader unsuspends; flush its resolution.
    await Promise.resolve();
    await Promise.resolve();
    flushSync();

    expect(container.querySelector("#loaded")?.textContent).toBe("Fetched!");
    expect(container.querySelector("#lazy-ok")?.textContent).toBe("LazyLoaded");

    root.unmount();
  });

  it("supports class ErrorBoundary (getDerivedStateFromError + componentDidCatch) and PureComponent + memo bailout", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const caughtLog: string[] = [];

    class ClassBoundary extends Component<
      Record<string, unknown>,
      { readonly failed: boolean; readonly msg: string }
    > {
      public static getDerivedStateFromError(error: unknown): {
        readonly failed: boolean;
        readonly msg: string;
      } {
        return { failed: true, msg: (error as Error).message };
      }

      public constructor(props: Record<string, unknown>) {
        super(props);
        this.state = { failed: false, msg: "" };
      }

      public override componentDidCatch(error: unknown): void {
        caughtLog.push((error as Error).message);
      }

      public override render(): unknown {
        if (this.state.failed) {
          return createElement("div", { id: "err-ui" }, `Recovered:${this.state.msg}`);
        }
        return this.props["children"];
      }
    }

    let memoRenders = 0;
    const MemoCard = memo((props: Record<string, unknown>) => {
      memoRenders += 1;
      return createElement("span", { id: "memo-card" }, String(props["title"]));
    });

    let pureRenders = 0;
    class PureTag extends PureComponent<Record<string, unknown>> {
      public override render(): unknown {
        pureRenders += 1;
        return createElement("em", null, String(this.props["label"]));
      }
    }

    function CrashingChild(): unknown {
      throw new Error("boom-class");
    }

    const renderSection = (): void => {
      root.render(
        createElement(
          "section",
          null,
          createElement(ClassBoundary, null, createElement(CrashingChild, null)),
          createElement(MemoCard, { title: "v1" }),
          createElement(PureTag, { label: "p1" }),
        ),
      );
    };

    renderSection();
    expect(container.querySelector("#err-ui")?.textContent).toBe("Recovered:boom-class");
    expect(caughtLog).toEqual(["boom-class"]);
    expect(memoRenders).toBe(1);
    expect(pureRenders).toBe(1);

    renderSection();
    expect(memoRenders).toBe(1);
    expect(pureRenders).toBe(1);

    root.unmount();
  });

  it("supports useTransition and useDeferredValue", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const controls: { update?: (next: string) => void } = {};
    function SearchBox(): unknown {
      const [query, setQuery] = useState("a");
      const deferred = useDeferredValue(query);
      const [isPending, start] = useTransition();
      controls.update = (next: string) => start(() => setQuery(next));
      return createElement("div", { id: "search" }, `${query}|${deferred}|${String(isPending)}`);
    }

    root.render(createElement(SearchBox, null));
    expect(container.querySelector("#search")?.textContent).toBe("a|a|false");

    controls.update?.("abc");
    flushSync();
    flushSync();
    expect(container.querySelector("#search")?.textContent).toBe("abc|abc|false");

    root.unmount();
  });
});
