// @vitest-environment happy-dom

import { useFloating } from "@floating-ui/react-dom";
import { createElement, useRef } from "@graftdom/core";
import { createRoot, flushSync } from "@graftdom/dom";
import { useDrag } from "@use-gesture/react";
import { useBoolean, useCounter } from "ahooks";
import { mergeRefs } from "react-merge-refs";
import { TypeAnimation } from "react-type-animation";
import useMeasure from "react-use-measure";
import { List } from "react-window";
import useDeepCompareEffect from "use-deep-compare-effect";
import { useMemoOne } from "use-memo-one";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 11 (8 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched @floating-ui/react-dom (useFloating refs & styles)", () => {
    function FloatBox(): unknown {
      const { refs, floatingStyles } = useFloating({ open: true });
      return createElement(
        "div",
        null,
        createElement("button", { ref: refs.setReference, id: "fui-ref" }, "Ref"),
        createElement(
          "div",
          { ref: refs.setFloating, style: floatingStyles, id: "fui-pop" },
          "Pop",
        ),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(FloatBox, null));
    flushSync();

    expect(container.querySelector("#fui-ref")?.textContent).toBe("Ref");
    expect(container.querySelector("#fui-pop")?.textContent).toBe("Pop");
    root.unmount();
  });

  it("runs unpatched react-use-measure (attaches ResizeObserver ref)", () => {
    function Measured(): unknown {
      const [ref, bounds] = useMeasure();
      return createElement("div", { ref, id: "rum-box" }, String(bounds.width));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Measured, null));
    flushSync();

    expect(container.querySelector("#rum-box")).not.toBeNull();
    root.unmount();
  });

  it("runs unpatched @use-gesture/react (useDrag binds pointer handlers)", () => {
    function Draggable(): unknown {
      const bind = useDrag(() => {});
      return createElement("div", { ...bind(), id: "ug-drag" }, "Drag me");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Draggable, null));
    flushSync();

    expect(container.querySelector("#ug-drag")?.textContent).toBe("Drag me");
    root.unmount();
  });

  it("runs unpatched react-merge-refs (assigns both ref object and callback)", () => {
    const seen: string[] = [];
    function DualRef(): unknown {
      const objRef = useRef<HTMLDivElement | null>(null);
      const cb = (el: HTMLDivElement | null) => {
        if (el !== null) seen.push(el.id);
      };
      return createElement("div", { ref: mergeRefs([objRef, cb]), id: "mr-node" }, "Merged");
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(DualRef, null));
    flushSync();

    expect(seen).toEqual(["mr-node"]);
    root.unmount();
  });

  it("runs unpatched use-memo-one (caches computation across renders)", () => {
    let calls = 0;
    function MemoBox(props: { readonly n: number }): unknown {
      const val = useMemoOne(() => {
        calls += 1;
        return props.n * 10;
      }, [props.n]);
      return createElement("span", { id: "umo-out" }, String(val));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(MemoBox, { n: 3 }));
    flushSync();
    root.render(createElement(MemoBox, { n: 3 }));
    flushSync();
    expect(container.querySelector("#umo-out")?.textContent).toBe("30");
    expect(calls).toBe(1);
    root.unmount();
  });

  it("runs unpatched use-deep-compare-effect (skips effect on structurally equal deps)", () => {
    let runs = 0;
    function DeepBox(props: { readonly cfg: { readonly a: number } }): unknown {
      useDeepCompareEffect(() => {
        runs += 1;
      }, [props.cfg]);
      return createElement("span", null, String(props.cfg.a));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(DeepBox, { cfg: { a: 1 } }));
    flushSync();
    root.render(createElement(DeepBox, { cfg: { a: 1 } }));
    flushSync();
    expect(runs).toBe(1);

    root.render(createElement(DeepBox, { cfg: { a: 2 } }));
    flushSync();
    expect(runs).toBe(2);
    root.unmount();
  });

  it("runs unpatched react-type-animation (mounts animated span)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(TypeAnimation as unknown as (props: never) => unknown, {
        sequence: ["Hello", 1000],
        wrapper: "span",
        cursor: false,
      }),
    );
    flushSync();

    expect(container.querySelector("span")).not.toBeNull();
    root.unmount();
  });

  it("runs unpatched react-window (v2 List renders visible rows)", () => {
    const Row = (props: {
      readonly index: number;
      readonly style: Record<string, unknown>;
      readonly ariaAttributes: Record<string, unknown>;
    }) =>
      createElement(
        "div",
        { ...props.ariaAttributes, className: "rw-row", style: props.style },
        `Row ${props.index}`,
      );

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(List as unknown as (props: never) => unknown, {
        defaultHeight: 100,
        style: { height: "100px", width: "200px" },
        rowCount: 50,
        rowHeight: 25,
        rowComponent: Row,
        rowProps: {},
      }),
    );
    flushSync();

    const rows = container.querySelectorAll(".rw-row");
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows[0]?.textContent).toBe("Row 0");
    root.unmount();
  });

  it("runs unpatched ahooks (useCounter & useBoolean state updates)", () => {
    let inc!: () => void;
    let toggle!: () => void;
    function Demo(): unknown {
      const [count, actions] = useCounter(1);
      const [flag, boolActions] = useBoolean(false);
      inc = () => actions.inc(2);
      toggle = boolActions.toggle;
      return createElement("div", { id: "ah-out" }, `${count}:${flag}`);
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Demo, null));
    flushSync();
    expect(container.querySelector("#ah-out")?.textContent).toBe("1:false");

    inc();
    toggle();
    flushSync();
    expect(container.querySelector("#ah-out")?.textContent).toBe("3:true");
    root.unmount();
  });
});
