// @vitest-environment happy-dom
import { createElement, useState } from "@reactant/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createComponentSelector,
  createHasPseudoClassSelector,
  createRoleSelector,
  createRoot,
  createTestNameSelector,
  createTextSelector,
  findAllNodes,
  findBoundingRects,
  flushSync,
  focusWithin,
  getFindAllNodesFailureDescription,
  observeVisibleRects,
} from "./unstable-testing.ts";

describe("@reactant/dom/unstable_testing", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("finds nodes by component, testname, role, text, and has() selectors", () => {
    function Inner() {
      return createElement(
        "article",
        null,
        createElement("h1", null, "Title match"),
        createElement("button", { id: "target", "data-testname": "btn" }, "Click me"),
      );
    }
    function Outer() {
      return createElement("div", null, createElement(Inner, null));
    }

    const root = createRoot(container);
    flushSync(() => {
      root.render(createElement(Outer, null));
    });

    const matches = findAllNodes(document.body, [
      createComponentSelector(Outer),
      createComponentSelector(Inner),
      createRoleSelector("article"),
      createHasPseudoClassSelector([
        createRoleSelector("heading"),
        createTextSelector("Title match"),
      ]),
      createTestNameSelector("btn"),
    ]);

    expect(matches).toHaveLength(1);
    expect(matches[0]?.id).toBe("target");
    root.unmount();
  });

  it("throws exact errors for invalid host roots and missing containers", () => {
    const emptyDiv = document.createElement("div");
    document.body.appendChild(emptyDiv);
    expect(() => findAllNodes(emptyDiv, [createTestNameSelector("x")])).toThrow(
      "Could not find React container within specified host subtree.",
    );

    function App() {
      return createElement("div", { id: "plain" }, "Hello");
    }
    const root = createRoot(container);
    flushSync(() => {
      root.render(createElement(App, null));
    });

    const plain = document.getElementById("plain") as HTMLElement;
    expect(() => findAllNodes(plain, [createTestNameSelector("x")])).toThrow(
      "Invalid host root specified. Should be either a React container or a node with a testname attribute.",
    );
    root.unmount();
  });

  it("describes findAllNodes failures and returns null when matched", () => {
    function Outer() {
      return createElement("div", { "data-testname": "outer" }, "ok");
    }
    function Missing() {
      return null;
    }

    const root = createRoot(container);
    flushSync(() => {
      root.render(createElement(Outer, null));
    });

    expect(
      getFindAllNodesFailureDescription(container, [
        createComponentSelector(Outer),
        createTestNameSelector("outer"),
      ]),
    ).toBeNull();

    const desc = getFindAllNodesFailureDescription(container, [
      createComponentSelector(Outer),
      createComponentSelector(Missing),
      createTestNameSelector("match"),
    ]);
    expect(desc).toBe(
      "findAllNodes was able to match part of the selector:\n" +
        "  <Outer>\n\n" +
        "No matching component was found for:\n" +
        '  <Missing> > [data-testname="match"]',
    );
    root.unmount();
  });

  it("merges overlapping and adjacent rects in findBoundingRects", () => {
    function Block() {
      return createElement("div", { "data-testname": "rect" });
    }
    function App() {
      return createElement("div", null, createElement(Block, null), createElement(Block, null));
    }

    const root = createRoot(container);
    flushSync(() => {
      root.render(createElement(App, null));
    });

    const els = findAllNodes(container, [createTestNameSelector("rect")]);
    expect(els).toHaveLength(2);
    const first = els[0] as Element;
    const second = els[1] as Element;
    vi.spyOn(first, "getBoundingClientRect").mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 50,
      bottom: 20,
      width: 50,
      height: 20,
      toJSON: () => ({}),
    });
    vi.spyOn(second, "getBoundingClientRect").mockReturnValue({
      x: 50,
      y: 0,
      left: 50,
      top: 0,
      right: 100,
      bottom: 20,
      width: 50,
      height: 20,
      toJSON: () => ({}),
    });

    expect(findBoundingRects(container, [createTestNameSelector("rect")])).toEqual([
      { x: 0, y: 0, width: 100, height: 20 },
    ]);
    root.unmount();
  });

  it("focuses the first enabled visible focusable element in focusWithin", () => {
    function App() {
      return createElement(
        "div",
        { "data-testname": "wrap" },
        createElement("button", { disabled: true }, "disabled"),
        createElement("button", { hidden: true }, "hidden"),
        createElement("button", { id: "enabled" }, "enabled"),
      );
    }

    const root = createRoot(container);
    flushSync(() => {
      root.render(createElement(App, null));
    });

    const ok = focusWithin(container, [createComponentSelector(App)]);
    expect(ok).toBe(true);
    expect(document.activeElement?.id).toBe("enabled");
    root.unmount();
  });

  it("observes visible rects and updates targets after commits", () => {
    let cb: IntersectionObserverCallback | null = null;
    const observed = new Set<Element>();
    const unobserved = new Set<Element>();
    class MockObserver {
      constructor(callback: IntersectionObserverCallback) {
        cb = callback;
      }
      observe(el: Element): void {
        observed.add(el);
      }
      unobserve(el: Element): void {
        unobserved.add(el);
        observed.delete(el);
      }
      disconnect(): void {
        observed.clear();
      }
    }
    Object.defineProperty(window, "IntersectionObserver", {
      value: MockObserver,
      configurable: true,
    });

    let toggle: (() => void) | undefined;
    function App() {
      const [showSecond, setShowSecond] = useState(false);
      toggle = () => setShowSecond(true);
      return createElement(
        "div",
        null,
        createElement("div", { "data-testname": "item", id: "one" }),
        showSecond ? createElement("div", { "data-testname": "item", id: "two" }) : null,
      );
    }

    const root = createRoot(container);
    flushSync(() => {
      root.render(createElement(App, null));
    });

    const received: unknown[] = [];
    const handle = observeVisibleRects(
      container,
      [createTestNameSelector("item")],
      (rects) => {
        received.push(rects);
      },
      [0, 0.5, 1],
    );

    expect(observed.size).toBe(1);
    const firstEl = document.getElementById("one") as Element;
    (cb as IntersectionObserverCallback | null)?.(
      [
        {
          target: firstEl,
          intersectionRatio: 0.75,
          boundingClientRect: {
            x: 10,
            y: 20,
            left: 10,
            top: 20,
            right: 110,
            bottom: 70,
            width: 100,
            height: 50,
            toJSON: () => ({}),
          },
        } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    );

    expect(received).toEqual([[{ rect: { x: 10, y: 20, width: 100, height: 50 }, ratio: 0.75 }]]);

    flushSync(() => {
      toggle?.();
    });
    expect(observed.size).toBe(2);

    handle.disconnect();
    expect(observed.size).toBe(0);
    root.unmount();
  });
});
