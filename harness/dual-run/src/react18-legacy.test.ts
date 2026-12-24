// @vitest-environment happy-dom
/** Expected values are what React 18.3.1 produces; React 19 removed these APIs. */
import { Component, PureComponent, createElement, createFactory } from "@graftdom/compat";
import { findDOMNode, flushSync, hydrate, render, unmountComponentAtNode } from "@graftdom/dom";
import { renderToStaticMarkup, renderToString } from "@graftdom/dom/server";
import { afterEach, describe, expect, it } from "vitest";

const containers: Element[] = [];
afterEach(() => {
  for (const container of containers.splice(0)) unmountComponentAtNode(container);
  document.body.innerHTML = "";
});

function box(): HTMLElement {
  const container = document.body.appendChild(document.createElement("div"));
  containers.push(container);
  return container;
}

const type = { isRequired: null };

// Untyped: the engine's `createElement` types do not list class constructors.
const h = createElement as (
  type: unknown,
  props?: object | null,
  ...children: unknown[]
) => unknown;

describe("ReactDOM.render and friends", () => {
  it("replaces the container, commits synchronously and returns the instance", () => {
    class App extends Component<{ label: string }> {
      override render() {
        return h("b", null, this.props.label);
      }
    }
    const container = box();
    container.innerHTML = "<i>old</i>";
    const calls: string[] = [];
    const first = render(h(App, { label: "a" }), container, () => calls.push("done"));
    expect(container.innerHTML).toBe("<b>a</b>");
    expect(first).toBeInstanceOf(App);
    expect(render(h(App, { label: "z" }), container)).toBe(first);
    expect(container.innerHTML).toBe("<b>z</b>");
    expect(calls).toEqual(["done"]);
    expect(unmountComponentAtNode(container)).toBe(true);
    expect(container.innerHTML).toBe("");
    expect(unmountComponentAtNode(container)).toBe(false);
  });

  it("returns the node for a host element", () => {
    expect((render(h("p", null), box()) as Element).tagName).toBe("P");
  });

  it("hydrate keeps the server's nodes and attaches handlers", () => {
    const calls: string[] = [];
    const element = () => h("button", { onClick: () => calls.push("click") }, "go");
    const container = box();
    container.innerHTML = renderToString(element());
    const button = container.firstChild as HTMLButtonElement;
    hydrate(element(), container);
    button.click();
    expect(container.firstChild).toBe(button);
    expect(calls).toEqual(["click"]);
  });

  it("findDOMNode finds a class instance's node, or null when it renders nothing", () => {
    let self: unknown;
    class App extends Component<{ empty?: boolean }> {
      override componentDidMount() {
        self = this;
      }
      override render() {
        return this.props.empty ? null : h("u", null);
      }
    }
    const container = box();
    render(h(App, {}), container);
    expect((findDOMNode(self) as Element).tagName).toBe("U");
    render(h(App, { empty: true }), container);
    expect(findDOMNode(self)).toBeNull();
    unmountComponentAtNode(container);
    expect(() => findDOMNode(self)).toThrow("unmounted");
  });

  it("createFactory builds elements of one type", () => {
    const container = box();
    render(createFactory("b")({ id: "f" }, "one", "two"), container);
    expect(container.innerHTML).toBe('<b id="f">onetwo</b>');
  });
});

describe("legacy context", () => {
  class Provider extends Component<{ user: string; children?: unknown }> {
    static childContextTypes = { theme: type, user: type };
    override state = { theme: "dark" };
    override getChildContext() {
      return { theme: this.state["theme"], user: this.props.user };
    }
    override render() {
      return this.props.children;
    }
  }
  class Reader extends Component {
    static contextTypes = { theme: type };
    override render() {
      return h("b", null, JSON.stringify(this.context));
    }
  }
  function FunctionReader(_props: object, context: unknown) {
    return h("i", null, JSON.stringify(context));
  }
  FunctionReader.contextTypes = { user: type };
  class Wrapper extends PureComponent<{ children?: unknown }> {
    override render() {
      return this.props.children;
    }
  }
  const tree = () =>
    h(Provider, { user: "ann" }, h(Wrapper, null, h(Reader), h(FunctionReader, {})));
  const html = '<b>{"theme":"dark"}</b><i>{"user":"ann"}</i>';

  it("reaches classes and functions that declare contextTypes, on client and server", () => {
    const container = box();
    render(tree(), container);
    expect(container.innerHTML).toBe(html);
    expect(renderToStaticMarkup(tree()).replaceAll("&quot;", '"')).toBe(html);
  });

  it("follows the provider's state", () => {
    let provider: Provider | undefined;
    class Spy extends Provider {
      override componentDidMount() {
        provider = this;
      }
    }
    const container = box();
    render(h(Spy, { user: "ann" }, h(Reader)), container);
    flushSync(() => provider?.setState({ theme: "light" }));
    expect(container.innerHTML).toBe('<b>{"theme":"light"}</b>');
  });
});

describe("string refs and unprefixed lifecycles", () => {
  it("string refs belong to the component that wrote them", () => {
    let self: Parent | undefined;
    class Box extends Component<{ children?: unknown }> {
      override render() {
        return h("div", null, this.props.children);
      }
    }
    class Parent extends Component {
      override state = { show: true };
      override componentDidMount() {
        self = this;
      }
      override render() {
        return h(Box, null, this.state["show"] ? h("input", { ref: "field" }) : null);
      }
    }
    render(h(Parent), box());
    expect((self?.refs["field"] as Element).tagName).toBe("INPUT");
    flushSync(() => self?.setState({ show: false }));
    expect(self?.refs["field"]).toBeUndefined();
  });

  it("runs componentWillMount, WillReceiveProps and WillUpdate", () => {
    const log: string[] = [];
    class App extends Component<{ n: number }> {
      override componentWillMount() {
        log.push("mount");
      }
      override componentWillReceiveProps(next: { n: number }) {
        log.push(`receive ${next.n}`);
      }
      override componentWillUpdate(next: { n: number }) {
        log.push(`update ${next.n}`);
      }
      override render() {
        return this.props.n;
      }
    }
    const container = box();
    render(h(App, { n: 1 }), container);
    render(h(App, { n: 2 }), container);
    expect(log).toEqual(["mount", "receive 2", "update 2"]);
  });
});
