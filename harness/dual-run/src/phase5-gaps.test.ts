import {
  Component,
  Suspense,
  createContext,
  createElement,
  useActionState,
  useEffect,
  useEffectEvent,
  useOptimistic,
  useState,
} from "@graftdom/core";
import { useFormStatus } from "@graftdom/dom";
import { createRoot, flushSync, hydrateRoot } from "@graftdom/dom/client";
import { renderToReadableStream, renderToStaticMarkup, renderToString } from "@graftdom/dom/server";
import { STRICT_SECURITY_POLICY } from "@graftdom/security";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";

function setupDom(): {
  win: Window;
  doc: Document;
  container: HTMLElement;
  cleanup: () => void;
} {
  const win = new Window();
  const doc = win.document as unknown as Document;
  const container = doc.createElement("div");
  doc.body.appendChild(container);
  return {
    win,
    doc,
    container,
    cleanup: () => {
      win.close();
    },
  };
}

describe("Phase 5: React 19 hooks, true in-place hydration, form actions & contextType", () => {
  it("hydrateRoot adopts existing SSR DOM nodes in place and attaches delegated events", () => {
    const { container, cleanup } = setupDom();
    try {
      function Counter() {
        const [count, setCount] = useState(5);
        return createElement(
          "section",
          { className: "counter-box" },
          createElement("span", { id: "val" }, `Count: ${count}`),
          createElement(
            "button",
            {
              id: "inc",
              type: "button",
              onClick: () => setCount((n) => n + 1),
            },
            "Add",
          ),
        );
      }

      container.innerHTML = renderToString(createElement(Counter, null));
      const sectionBefore = container.querySelector("section");
      const spanBefore = container.querySelector("#val");
      const btnBefore = container.querySelector("#inc");
      expect(sectionBefore).not.toBeNull();
      expect(spanBefore?.textContent).toBe("Count: 5");

      const errors: unknown[] = [];
      const root = hydrateRoot(container, createElement(Counter, null), {
        onRecoverableError: (err) => errors.push(err),
      });

      expect(errors).toHaveLength(0);
      // True in-place adoption: exact same DOM node references preserved
      expect(container.querySelector("section")).toBe(sectionBefore);
      expect(container.querySelector("#val")).toBe(spanBefore);
      expect(container.querySelector("#inc")).toBe(btnBefore);

      // Delegated events are live on the adopted button
      (btnBefore as HTMLButtonElement).click();
      flushSync();
      expect(spanBefore?.textContent).toBe("Count: 6");
      expect(container.querySelector("#val")).toBe(spanBefore);

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("hydrateRoot recovers from DOM mismatch via onRecoverableError and enforces URL security", () => {
    const { container, cleanup } = setupDom();
    try {
      // The strict policy throws on a javascript: URL during hydration
      container.innerHTML = '<a id="strict" href="javascript:alert(1)">Bad</a>';
      expect(() => {
        hydrateRoot(
          container,
          createElement("a", { id: "strict", href: "javascript:alert(1)" }, "Bad"),
          { securityPolicy: STRICT_SECURITY_POLICY },
        );
        flushSync();
      }).toThrow(/Blocked disallowed URL scheme/);

      // Mismatched server markup + non-throwing sanitization policy
      container.innerHTML =
        '<div id="wrap"><p>wrong tag</p><a id="lnk" href="javascript:alert(1)">Link</a><i>extra</i></div>';

      const wrapBefore = container.querySelector("#wrap");
      const errors: unknown[] = [];

      const root = hydrateRoot(
        container,
        createElement(
          "div",
          { id: "wrap" },
          createElement("span", { id: "ok" }, "fixed"),
          createElement("a", { id: "lnk", href: "javascript:alert(1)" }, "Link"),
        ),
        {
          securityPolicy: { ...STRICT_SECURITY_POLICY, strictThrowOnViolation: false },
          onRecoverableError: (err) => errors.push(err),
        },
      );
      flushSync();

      expect(errors.length).toBeGreaterThan(0);
      // Outer matching wrapper was still adopted in place
      expect(container.querySelector("#wrap")).toBe(wrapBefore);
      // Mismatched child was repaired and trailing extra node removed
      expect(container.querySelector("#ok")?.textContent).toBe("fixed");
      expect(container.querySelector("i")).toBeNull();
      // Security sink sanitized javascript: URL during hydration
      expect(container.querySelector("#lnk")?.getAttribute("href")).toBe("about:blank");

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("useEffectEvent keeps a stable function identity while reading the latest state", () => {
    const { container, cleanup } = setupDom();
    try {
      const seenRefs: Array<() => string> = [];
      let effectRuns = 0;
      let latestRead = "";
      const handles: {
        triggerEvent?: () => string;
        setTheme?: (t: string) => void;
      } = {};

      function Panel() {
        const [theme, setTheme] = useState("light");
        handles.setTheme = setTheme;

        const onLog = useEffectEvent(() => `theme:${theme}`);
        seenRefs.push(onLog);
        handles.triggerEvent = onLog;

        useEffect(() => {
          effectRuns += 1;
          latestRead = onLog();
        }, []);

        return createElement("div", null, theme);
      }

      const root = createRoot(container);
      root.render(createElement(Panel, null));
      flushSync();
      expect(effectRuns).toBe(1);
      expect(latestRead).toBe("theme:light");

      handles.setTheme?.("dark");
      flushSync();
      expect(effectRuns).toBe(1);
      expect(seenRefs[0]).toBe(seenRefs[1]);
      expect(handles.triggerEvent?.()).toBe("theme:dark");

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("useOptimistic reflects immediate optimistic updates and resets when passthrough changes", () => {
    const { container, cleanup } = setupDom();
    try {
      const handles: {
        addOpt?: (item: string) => void;
        commitItems?: (items: string[]) => void;
      } = {};

      function TodoList() {
        const [items, setItems] = useState<string[]>(["A"]);
        handles.commitItems = setItems;
        const [optimisticItems, addOptimistic] = useOptimistic(items, (cur, next: string) => [
          ...cur,
          `${next} (sending)`,
        ]);
        handles.addOpt = addOptimistic;
        return createElement("p", { id: "list" }, optimisticItems.join(","));
      }

      const root = createRoot(container);
      root.render(createElement(TodoList, null));
      expect(container.querySelector("#list")?.textContent).toBe("A");

      handles.addOpt?.("B");
      flushSync();
      expect(container.querySelector("#list")?.textContent).toBe("A,B (sending)");

      // Server confirms -> passthrough changes -> optimistic overlay resets automatically
      handles.commitItems?.(["A", "B"]);
      flushSync();
      expect(container.querySelector("#list")?.textContent).toBe("A,B");

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("useActionState handles async actions, pending state, and <form action={fn}> FormData", async () => {
    const { win, container, cleanup } = setupDom();
    try {
      const handles: { resolveAction?: () => void } = {};

      function SignupForm() {
        const [status, formAction, isPending] = useActionState(
          async (_prev: string, fd: FormData) => {
            const name = String(fd.get("username") ?? "");
            return new Promise<string>((resolve) => {
              handles.resolveAction = () => resolve(`saved:${name}`);
            });
          },
          "idle",
        );

        return createElement(
          "form",
          { id: "signup", action: formAction },
          createElement("input", { name: "username", value: "ada" }),
          createElement("span", { id: "status" }, `${status}|${isPending ? "pending" : "ready"}`),
        );
      }

      const root = createRoot(container);
      root.render(createElement(SignupForm, null));
      expect(container.querySelector("#status")?.textContent).toBe("idle|ready");

      const form = container.querySelector("#signup") as HTMLFormElement;
      const submitEvent = new win.Event("submit", { bubbles: true, cancelable: true });
      form.dispatchEvent(submitEvent as unknown as Event);
      flushSync();

      expect(submitEvent.defaultPrevented).toBe(true);
      expect(container.querySelector("#status")?.textContent).toBe("idle|pending");

      handles.resolveAction?.();
      await new Promise((r) => setTimeout(r, 0));
      flushSync();
      expect(container.querySelector("#status")?.textContent).toBe("saved:ada|ready");

      // A string javascript: form action is replaced, as React does
      root.render(createElement("form", { id: "bad", action: "javascript:alert(1)" }));
      flushSync();
      expect(container.querySelector("#bad")?.getAttribute("action")).toContain(
        "React has blocked a javascript: URL",
      );

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("supports static contextType on class components and updates when Provider changes", () => {
    const { container, cleanup } = setupDom();
    try {
      const ThemeCtx = createContext("default-light");

      class ThemeReader extends Component<Record<string, unknown>, Record<string, unknown>> {
        static contextType = ThemeCtx;
        override render() {
          return createElement("div", { id: "ctx" }, String(this.context));
        }
      }

      const root = createRoot(container);
      root.render(createElement(ThemeReader, null));
      expect(container.querySelector("#ctx")?.textContent).toBe("default-light");

      root.render(
        createElement(ThemeCtx.Provider, { value: "midnight" }, createElement(ThemeReader, null)),
      );
      expect(container.querySelector("#ctx")?.textContent).toBe("midnight");

      root.render(
        createElement(ThemeCtx.Provider, { value: "solarized" }, createElement(ThemeReader, null)),
      );
      expect(container.querySelector("#ctx")?.textContent).toBe("solarized");

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("renderToStaticMarkup produces clean, XSS-safe static HTML", () => {
    const vnode = createElement(
      "article",
      { className: "post" },
      createElement("a", { href: "javascript:evil()" }, "<script>alert(1)</script>"),
    );
    expect(() => renderToStaticMarkup(vnode, { securityPolicy: STRICT_SECURITY_POLICY })).toThrow(
      /Blocked disallowed URL scheme/,
    );
    const html = renderToStaticMarkup(vnode, {
      securityPolicy: { ...STRICT_SECURITY_POLICY, strictThrowOnViolation: false },
    });
    expect(html).toBe(
      '<article class="post"><a href="about:blank">&lt;script&gt;alert(1)&lt;/script&gt;</a></article>',
    );
  });

  it("creates SVG and MathML elements with proper XML namespaces and resets inside foreignObject", () => {
    const { container, cleanup } = setupDom();
    try {
      const root = createRoot(container);
      root.render(
        createElement(
          "div",
          null,
          createElement(
            "svg",
            { id: "icon", viewBox: "0 0 24 24" },
            createElement("circle", { id: "dot", cx: "12", cy: "12", r: "10" }),
            createElement(
              "foreignObject",
              { id: "fo" },
              createElement("p", { id: "inside-fo" }, "HTML"),
            ),
          ),
          createElement("math", { id: "eq" }, createElement("mi", { id: "var" }, "x")),
        ),
      );

      const svg = container.querySelector("#icon");
      const circle = container.querySelector("#dot");
      const fo = container.querySelector("#fo");
      const insideFo = container.querySelector("#inside-fo");
      const math = container.querySelector("#eq");
      const mi = container.querySelector("#var");

      expect(svg?.namespaceURI).toBe("http://www.w3.org/2000/svg");
      expect(circle?.namespaceURI).toBe("http://www.w3.org/2000/svg");
      expect(fo?.namespaceURI).toBe("http://www.w3.org/2000/svg");
      expect(insideFo?.namespaceURI).toBe("http://www.w3.org/1999/xhtml");
      expect(math?.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");
      expect(mi?.namespaceURI).toBe("http://www.w3.org/1998/Math/MathML");

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("useFormStatus tracks pending state and FormData for nested submit buttons", async () => {
    const { win, container, cleanup } = setupDom();
    try {
      const handles: { finish?: () => void } = {};

      function SubmitButton() {
        const status = useFormStatus();
        const user = status.data ? String(status.data.get("user") ?? "") : "";
        return createElement(
          "button",
          { id: "btn", type: "submit", disabled: status.pending },
          status.pending ? `Saving ${user}...` : "Save",
        );
      }

      function ProfileForm() {
        const action = () =>
          new Promise<void>((resolve) => {
            handles.finish = resolve;
          });
        return createElement(
          "form",
          { id: "profile", method: "post", action },
          createElement("input", { name: "user", value: "grace" }),
          createElement(SubmitButton, null),
        );
      }

      const root = createRoot(container);
      root.render(createElement(ProfileForm, null));
      flushSync();
      expect(container.querySelector("#btn")?.textContent).toBe("Save");

      const form = container.querySelector("#profile") as HTMLFormElement;
      const submitEvent = new win.Event("submit", { bubbles: true, cancelable: true });
      form.dispatchEvent(submitEvent as unknown as Event);
      flushSync();
      expect(container.querySelector("#btn")?.textContent).toBe("Saving grace...");

      handles.finish?.();
      await new Promise((r) => setTimeout(r, 0));
      flushSync();
      expect(container.querySelector("#btn")?.textContent).toBe("Save");

      root.unmount();
    } finally {
      cleanup();
    }
  });

  it("renderToReadableStream streams Suspense fallback first and out-of-order resolved chunk with nonce", async () => {
    let resolved = false;
    let release: (() => void) | undefined;
    const pending = new Promise<void>((r) => {
      release = () => {
        resolved = true;
        r();
      };
    });

    function AsyncPanel() {
      if (!resolved) throw pending;
      return createElement("section", { id: "loaded" }, "Streamed Content");
    }

    const stream = await renderToReadableStream(
      createElement(
        "main",
        null,
        createElement(
          Suspense,
          { fallback: createElement("span", null, "Loading...") },
          createElement(AsyncPanel, null),
        ),
      ),
      { nonce: "sec-nonce-42" },
    );

    const reader = stream.getReader();
    const decoder = new TextDecoder();

    const first = await reader.read();
    const shell = decoder.decode(first.value);
    expect(shell).toContain('<template id="B:0"></template><span>Loading...</span>');

    release?.();
    let rest = "";
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      rest += decoder.decode(next.value);
    }
    await stream.allReady;

    expect(rest).toContain('nonce="sec-nonce-42"');
    expect(rest).toContain(
      '<div hidden id="S:0"><section id="loaded">Streamed Content</section></div>',
    );
    expect(rest).toContain('$RC("B:0","S:0")');
  });
});
