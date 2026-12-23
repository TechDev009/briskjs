/**
 * Stand-ins for the test helpers React's repo has and this one does not. Each does only what
 * the upstream `react-dom` tests use.
 */
import vm from "node:vm";

/** `jsdom`, over happy-dom. */
export function createJsdomShim(Window, timers) {
  return {
    JSDOM: class {
      constructor(html = "") {
        this.window = new Window({ url: "http://localhost/" });
        if (timers !== undefined) {
          this.window.setTimeout = timers.setTimeout;
          this.window.clearTimeout = timers.clearTimeout;
        }
        this.window.document.write(html);
      }
    },
  };
}

const scriptContexts = new WeakMap();

/** Streamed boundaries arrive as inline scripts; run them in one scope per document. */
function runScript(document, code) {
  let context = scriptContexts.get(document);
  if (context === undefined) {
    const view = document.defaultView;
    const ctxObj = {
      document,
      setTimeout: (cb, ms, ...args) => (view?.setTimeout ?? setTimeout)(cb, ms, ...args),
      clearTimeout: (id) => (view?.clearTimeout ?? clearTimeout)(id),
      requestAnimationFrame: (cb) =>
        view?.requestAnimationFrame ? view.requestAnimationFrame(cb) : cb(),
      get performance() {
        return view?.performance ?? performance;
      },
    };
    ctxObj.window = ctxObj;
    context = vm.createContext(ctxObj);
    scriptContexts.set(document, context);
  }
  vm.runInContext(code, context);
}

/** What a reader sees: no scripts, templates, comments or hidden nodes. */
function describeVisible(React, node) {
  const children = [];
  for (const child of node.childNodes) {
    if (child.nodeType === 3) {
      children.push(child.nodeValue);
    } else if (child.nodeType === 1) {
      const tag = child.localName;
      if (tag === "script" || tag === "template" || child.hasAttribute("hidden")) continue;
      if (child.style?.display === "none") continue;
      const props = {};
      for (const { name, value } of child.attributes) {
        if (name.startsWith("data-") && name !== "data-testid") continue;
        props[name === "class" ? "className" : name] = value;
      }
      const inner = describeVisible(React, child);
      if (inner !== undefined) props.children = inner;
      children.push(React.createElement(tag, props));
    }
  }
  if (children.length === 0) return undefined;
  return children.length === 1 ? children[0] : children;
}

export function createFizzTestUtils(React) {
  return {
    async insertNodesAndExecuteScripts(source, target) {
      const document = target.ownerDocument;
      for (const node of [...source.childNodes]) {
        if (node.nodeName === "SCRIPT") runScript(document, node.textContent);
        else target.appendChild(node);
      }
    },
    getVisibleChildren: (element) => describeVisible(React, element),
    mergeOptions: (options, extra) => ({ ...extra, ...options }),
    stripExternalRuntimeInNodes: (nodes) => nodes,
    withLoadingReadyState: (callback) => callback(),
  };
}

const EVENT_ALIASES = {
  virtualclick: "click",
  pointerenter: "pointerover",
  pointerexit: "pointerout",
};

/** `dom-event-testing-library`: `createEventTarget(node).pointerdown()`. */
export const eventTestingLibrary = {
  createEventTarget: (node) =>
    new Proxy(
      { node },
      {
        get:
          (_target, method) =>
          (init = {}) => {
            const type = EVENT_ALIASES[method] ?? String(method);
            const view = node.ownerDocument.defaultView;
            const Type = /key/.test(type) ? view.KeyboardEvent : view.MouseEvent;
            node.dispatchEvent(new Type(type, { bubbles: true, cancelable: true, ...init }));
          },
      },
    ),
};

export const reconcilerConstants = {
  DiscreteEventPriority: 2,
  ContinuousEventPriority: 8,
  DefaultEventPriority: 32,
  IdleEventPriority: 268435456,
};
