// @vitest-environment happy-dom
/** Expected values are what React 19 produces for the same components. */
import {
  Component,
  createElement as h,
  useEffect,
  useLayoutEffect,
  useState,
} from "@graftdom/compat";
import { createRoot, flushSync, hydrateRoot } from "@graftdom/dom/client";
import { renderToString } from "@graftdom/dom/server";
import { afterEach, describe, expect, it } from "vitest";

const roots: { unmount(): void }[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
});

function mount(element: unknown) {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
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
