// @vitest-environment happy-dom
import { Activity, createElement, createPortal, useState } from "@graftdom/core";
import { SecurityViolationError } from "@graftdom/security";
import { afterEach, describe, expect, it } from "vitest";
import { createRoot, flushSync } from "./client.ts";

describe("@graftdom/dom Phase 1 browser integration", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("renders elements, normalizes className/style/boolean attrs, and handles delegated clicks", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function Counter(): unknown {
      const [count, setCount] = useState(0);
      return createElement(
        "button",
        {
          id: "inc",
          className: count > 0 ? "active" : "idle",
          disabled: count >= 2,
          style: { color: count > 0 ? "green" : "red", paddingTop: "4px" },
          onClick: () => setCount((c) => c + 1),
        },
        `Count: ${count}`,
      );
    }

    root.render(createElement(Counter, null));
    const btn = container.querySelector("#inc") as HTMLButtonElement;
    expect(btn.getAttribute("class")).toBe("idle");
    expect(btn.hasAttribute("disabled")).toBe(false);
    expect(btn.style.color).toBe("red");
    expect(btn.textContent).toBe("Count: 0");

    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(btn.getAttribute("class")).toBe("active");
    expect(btn.style.color).toBe("green");
    expect(btn.textContent).toBe("Count: 1");

    root.unmount();
    expect(container.innerHTML).toBe("");
  });

  it("bubbles Portal events through the React parent tree and honors stopPropagation", () => {
    const appHost = document.createElement("div");
    const modalHost = document.createElement("div");
    document.body.appendChild(appHost);
    document.body.appendChild(modalHost);

    const root = createRoot(appHost);
    const log: string[] = [];

    function App(): unknown {
      return createElement(
        "div",
        {
          id: "react-parent",
          onClickCapture: () => log.push("parent:capture"),
          onClick: () => log.push("parent:bubble"),
        },
        createPortal(
          createElement(
            "button",
            {
              id: "portal-btn",
              onClick: () => log.push("portal:btn"),
            },
            "Close",
          ),
          modalHost,
        ),
      );
    }

    root.render(createElement(App, null));
    const portalBtn = modalHost.querySelector("#portal-btn") as HTMLButtonElement;
    expect(portalBtn).not.toBeNull();

    portalBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(log).toEqual(["parent:capture", "portal:btn", "parent:bubble"]);

    // Verify stopPropagation inside portal prevents React parent bubble handler
    log.length = 0;
    function StoppingApp(): unknown {
      return createElement(
        "div",
        { onClick: () => log.push("parent:should-not-run") },
        createPortal(
          createElement(
            "button",
            {
              id: "stop-btn",
              onClick: (e: Event) => {
                log.push("portal:stopped");
                e.stopPropagation();
              },
            },
            "Stop",
          ),
          modalHost,
        ),
      );
    }

    root.render(createElement(StoppingApp, null));
    const stopBtn = modalHost.querySelector("#stop-btn") as HTMLButtonElement;
    stopBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(log).toEqual(["portal:stopped"]);

    root.unmount();
  });

  it("normalizes controlled input onChange and preserves selection cursor on focus", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    function ControlledInput(): unknown {
      const [val, setVal] = useState("hello");
      return createElement("input", {
        id: "field",
        type: "text",
        value: val,
        onChange: (e: Event) => {
          setVal((e.target as HTMLInputElement).value.toUpperCase());
        },
      });
    }

    root.render(createElement(ControlledInput, null));
    const input = container.querySelector("#field") as HTMLInputElement;
    input.focus();
    input.value = "heXllo";
    input.setSelectionRange(3, 3);

    input.dispatchEvent(new Event("input", { bubbles: true }));
    flushSync();

    expect(input.value).toBe("HEXLLO");
    expect(input.selectionStart).toBe(3);
    expect(input.selectionEnd).toBe(3);

    root.unmount();
  });

  it("replaces javascript: hrefs in DOM rendering via SecuritySink", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(createElement("a", { href: "javascript:alert(1)" }, "bad"));
    expect(container.querySelector("a")?.getAttribute("href")).toContain(
      "React has blocked a javascript: URL",
    );
  });

  it("mounts, updates, swaps, reorders, and clears keyed rows via createDomCompiledBlockListFactory", async () => {
    const { createDomCompiledBlockListFactory } = await import("./block.ts");
    const tbody = document.createElement("tbody");
    const createList = createDomCompiledBlockListFactory<{
      id: number;
      label: string;
      selected: boolean;
    }>(
      '<tr class=""><td class="col-md-1"> </td><td class="col-md-4"><a> </a></td></tr>',
      [
        { kind: "attr", path: [], attrName: "className" },
        { kind: "text", path: [0, 0] },
        { kind: "text", path: [1, 0, 0] },
      ],
      (r) => r.id,
      (r) => [r.selected ? "danger" : "", String(r.id), r.label],
    );

    const list = createList(tbody);
    const r0 = { id: 1, label: "One", selected: false };
    const r1 = { id: 2, label: "Two", selected: false };
    const r2 = { id: 3, label: "Three", selected: true };
    const r3 = { id: 4, label: "Four", selected: false };
    list.update([r0, r1, r2, r3]);
    expect(tbody.children.length).toBe(4);
    expect(tbody.children[2]?.className).toBe("danger");
    expect(tbody.children[1]?.querySelector("a")?.textContent).toBe("Two");

    // Partial update
    list.update([r0, { id: 2, label: "Two!", selected: false }, r2, r3]);
    expect(tbody.children[1]?.querySelector("a")?.textContent).toBe("Two!");

    // End swap (indices 1 <-> 2)
    list.update([r0, r2, r1, r3]);
    expect(tbody.children[1]?.querySelector("a")?.textContent).toBe("Three");
    expect(tbody.children[2]?.querySelector("a")?.textContent).toBe("Two");

    // Clear
    list.update([]);
    expect(tbody.children.length).toBe(0);
  });

  it("delegates row events in createDomCompiledBlockListFactory and disposes cleanly", async () => {
    const { createDomCompiledBlockListFactory } = await import("./block.ts");
    const ul = document.createElement("ul");
    document.body.appendChild(ul);
    const clicked: number[] = [];
    const createList = createDomCompiledBlockListFactory<{ id: number; label: string }>(
      "<li><button> </button></li>",
      [
        { kind: "event", path: [0], eventName: "click" },
        { kind: "text", path: [0, 0] },
      ],
      (r) => r.id,
      (r) => [() => clicked.push(r.id), r.label],
    );

    const list = createList(ul);
    const r1 = { id: 1, label: "A" };
    const r2 = { id: 2, label: "B" };
    list.update([r1, r2]);
    (ul.children[0]?.firstChild as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    (ul.children[1]?.firstChild as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(clicked).toEqual([1, 2]);

    // Swap and verify delegated handlers follow their swapped rows
    list.update([r2, r1]);
    (ul.children[0]?.firstChild as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(clicked).toEqual([1, 2, 2]);

    // Repeated mount/unmount cycles leave zero lingering DOM nodes
    for (let i = 0; i < 10; i += 1) {
      list.update([r1, r2]);
      list.clear();
      expect(ul.children.length).toBe(0);
    }
    list.dispose();
  });

  it("replaces javascript: URLs and rejects __proto__ keys inside compiled block factories", async () => {
    const { createDomCompiledBlockFactory } = await import("./block.ts");
    expect(() =>
      createDomCompiledBlockFactory('<a href="">link</a>', [
        { kind: "attr", path: [], attrName: "__proto__" },
      ]),
    ).toThrow(SecurityViolationError);

    const factory = createDomCompiledBlockFactory('<a href="">link</a>', [
      { kind: "attr", path: [], attrName: "href" },
    ]);
    const container = document.createElement("div");
    const block = factory(["javascript:alert(1)"]);
    block.mount(container, null);
    expect(container.innerHTML).toContain("React has blocked a javascript: URL");
  });

  it("hoists <title>, <meta>, and <link> into head in renderToStringWithHead", async () => {
    const { renderToStringWithHead } = await import("./server.ts");
    const el = createElement(
      "div",
      null,
      createElement("title", null, "My App"),
      createElement("meta", { name: "description", content: "Fast" }),
      createElement("link", { rel: "stylesheet", href: "/app.css" }),
      createElement("p", null, "Body content"),
    );
    const { html, head } = renderToStringWithHead(el);
    expect(head).toContain("<title>My App</title>");
    expect(head).toContain('<meta name="description" content="Fast"/>');
    expect(head).toContain('<link rel="stylesheet" href="/app.css"/>');
    expect(html).toBe("<div><p>Body content</p></div>");
  });

  it("hoists client <title>, <meta>, <link> into document.head with stylesheet precedence ordering", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    document.head.innerHTML = "";
    const root = createRoot(container);

    root.render(
      createElement(
        "div",
        null,
        createElement("title", null, "Live Title"),
        createElement("meta", { name: "theme-color", content: "#000" }),
        createElement("link", { rel: "stylesheet", href: "/a.css", precedence: "high" }),
        createElement("link", { rel: "stylesheet", href: "/b.css", precedence: "low" }),
        createElement("link", { rel: "stylesheet", href: "/c.css", precedence: "high" }),
        createElement("p", null, "Visible"),
      ),
    );

    expect(container.querySelector("title")).toBeNull();
    expect(container.querySelector("p")?.textContent).toBe("Visible");
    expect(document.head.querySelector("title")?.textContent).toBe("Live Title");
    expect(document.head.querySelector('meta[name="theme-color"]')?.getAttribute("content")).toBe(
      "#000",
    );
    const sheets = Array.from(document.head.querySelectorAll('link[rel="stylesheet"]')).map((el) =>
      el.getAttribute("href"),
    );
    expect(sheets).toEqual(["/a.css", "/c.css", "/b.css"]);

    root.unmount();
    expect(document.head.querySelector("title")).toBeNull();
  });

  it("supports button/input formAction functions and blocks dangerous formAction URLs", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let capturedName: FormDataEntryValue | null = null;

    root.render(
      createElement(
        "form",
        null,
        createElement("input", { name: "user", value: "alice" }),
        createElement(
          "button",
          {
            id: "save-btn",
            formAction: async (fd: FormData) => {
              capturedName = fd.get("user");
            },
          },
          "Save",
        ),
      ),
    );

    const btn = container.querySelector("#save-btn") as HTMLButtonElement;
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await Promise.resolve();
    expect(capturedName).toBe("alice");

    root.render(createElement("button", { formAction: "javascript:alert(1)" }, "Bad"));
    flushSync();
    expect(container.querySelector("button")?.getAttribute("formaction")).toContain(
      "React has blocked a javascript: URL",
    );

    root.unmount();
  });

  it("provides deduplicated, XSS-safe React 19 resource preloading APIs", async () => {
    const { preconnect, prefetchDNS, preinit, preinitModule, preload, preloadModule } =
      await import("./resources.ts");
    document.head.innerHTML = "";

    prefetchDNS("https://cdn.example.com", document);
    prefetchDNS("https://cdn.example.com", document);
    preconnect("https://api.example.com", { crossOrigin: "anonymous" }, document);
    preload("/font.woff2", { as: "font", crossOrigin: "anonymous" }, document);
    preloadModule("/chunk.js", undefined, document);
    preinit("/styles.css", { as: "style", precedence: "high" }, document);
    preinitModule("/entry.js", undefined, document);

    expect(document.head.querySelectorAll('link[rel="dns-prefetch"]').length).toBe(1);
    expect(document.head.querySelector('link[rel="preconnect"]')?.getAttribute("crossorigin")).toBe(
      "anonymous",
    );
    expect(document.head.querySelector('link[rel="preload"]')?.getAttribute("as")).toBe("font");
    expect(document.head.querySelector('link[rel="modulepreload"]')?.getAttribute("href")).toBe(
      "/chunk.js",
    );
    expect(
      document.head.querySelector('link[rel="stylesheet"]')?.getAttribute("data-precedence"),
    ).toBe("high");
    expect(document.head.querySelector('script[type="module"]')?.getAttribute("src")).toBe(
      "/entry.js",
    );

    preload("javascript:alert(1)", { as: "script" }, document);
    expect(
      document.head.querySelector('link[rel="preload"][as="script"]')?.getAttribute("href"),
    ).toContain("React has blocked a javascript: URL");
  });

  it("tracks overlapping async useTransition actions and React 19 useDeferredValue initialValue", async () => {
    const { SuspenseList, useDeferredValue, useTransition } = await import("@graftdom/core");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    let startFn!: (scope: (() => void) | (() => PromiseLike<unknown>)) => void;
    let resolveA!: () => void;
    let resolveB!: () => void;
    const pA = new Promise<void>((r) => {
      resolveA = r;
    });
    const pB = new Promise<void>((r) => {
      resolveB = r;
    });
    const seenDeferred: string[] = [];

    function App(): unknown {
      const [pending, start] = useTransition();
      startFn = start;
      const deferred = useDeferredValue("live", "initial");
      seenDeferred.push(deferred);
      return createElement(
        SuspenseList,
        { revealOrder: "forwards" },
        createElement("div", { id: "status" }, pending ? "pending" : "idle"),
        createElement("div", { id: "def" }, deferred),
      );
    }

    root.render(createElement(App, null));
    expect(seenDeferred[0]).toBe("initial");
    expect(container.querySelector("#status")?.textContent).toBe("idle");

    await Promise.resolve();
    flushSync();
    expect(container.querySelector("#def")?.textContent).toBe("live");

    startFn(() => pA);
    startFn(() => pB);
    flushSync();
    expect(container.querySelector("#status")?.textContent).toBe("pending");

    resolveA();
    await pA;
    await Promise.resolve();
    flushSync();
    // Still pending because pB is active
    expect(container.querySelector("#status")?.textContent).toBe("pending");

    resolveB();
    await pB;
    await Promise.resolve();
    flushSync();
    expect(container.querySelector("#status")?.textContent).toBe("idle");

    root.unmount();
  });

  it("captures and replays discrete events arriving before hydration completes", async () => {
    const { createHydrationEventQueue } = await import("./hydrate.ts");
    const container = document.createElement("div");
    const btn = document.createElement("button");
    btn.id = "replay-btn";
    container.appendChild(btn);
    document.body.appendChild(container);

    const queue = createHydrationEventQueue(container);
    let clicks = 0;
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toBe(0);

    btn.addEventListener("click", () => {
      clicks += 1;
    });
    queue.replay();
    expect(clicks).toBe(1);

    // Subsequent clicks should not be double-captured after replay detaches listeners
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(clicks).toBe(2);
  });

  it("normalizes onDoubleClick, nativeEvent, per-node currentTarget, and capture-only scroll", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const seen: string[] = [];
    let hadNativeEvent = false;
    let scrolled = false;

    root.render(
      createElement(
        "div",
        {
          id: "outer",
          onClick: (e: Event & { nativeEvent?: Event }) => {
            seen.push(`outer:${(e.currentTarget as Element | null)?.id}`);
            hadNativeEvent = e.nativeEvent instanceof Event;
          },
          onScroll: () => {
            scrolled = true;
          },
        },
        createElement(
          "button",
          {
            id: "inner",
            onClick: (e: Event) => {
              seen.push(`inner:${(e.currentTarget as Element | null)?.id}`);
            },
            onDoubleClick: () => {
              seen.push("dblclick");
            },
          },
          "Go",
        ),
      ),
    );

    const inner = container.querySelector("#inner") as HTMLButtonElement;
    const outer = container.querySelector("#outer") as HTMLDivElement;

    const clickEv = new MouseEvent("click", { bubbles: true });
    inner.dispatchEvent(clickEv);
    expect(seen).toEqual(["inner:inner", "outer:outer"]);
    expect(hadNativeEvent).toBe(true);
    expect(clickEv.currentTarget).toBeNull();

    inner.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    expect(seen).toContain("dblclick");

    outer.dispatchEvent(new Event("scroll", { bubbles: false }));
    expect(scrolled).toBe(true);

    root.unmount();
  });

  it("reports read-only root lifecycle and commit timings to __REACT_DEVTOOLS_GLOBAL_HOOK__", () => {
    const events: string[] = [];
    let lastCommitCount = 0;
    let lastDuration = -1;
    const g = globalThis as {
      __REACT_DEVTOOLS_GLOBAL_HOOK__?: {
        inject: (r: { rendererPackageName: string; version: string }) => number;
        onEngineRootMounted: (entry: { id: number }) => void;
        onCommitFiberRoot: (
          rendererId: number,
          root: { commitCount: number; lastCommitDurationMs: number },
        ) => void;
        onEngineRootUnmounted: (id: number) => void;
      };
    };

    const prevHook = g.__REACT_DEVTOOLS_GLOBAL_HOOK__;
    g.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      inject: (r) => {
        events.push(`inject:${r.rendererPackageName}`);
        return 7;
      },
      onEngineRootMounted: () => events.push("mounted"),
      onCommitFiberRoot: (rid, entry) => {
        events.push(`commit:${rid}`);
        lastCommitCount = entry.commitCount;
        lastDuration = entry.lastCommitDurationMs;
      },
      onEngineRootUnmounted: () => events.push("unmounted"),
    };

    try {
      const container = document.createElement("div");
      document.body.appendChild(container);
      const root = createRoot(container);
      root.render(createElement("p", null, "one"));
      root.render(createElement("p", null, "two"));
      root.unmount();

      expect(events).toEqual([
        "inject:@graftdom/dom",
        "mounted",
        "commit:7",
        "commit:7",
        "unmounted",
      ]);
      expect(lastCommitCount).toBe(2);
      expect(lastDuration).toBeGreaterThanOrEqual(0);
    } finally {
      if (prevHook === undefined) {
        Reflect.deleteProperty(g, "__REACT_DEVTOOLS_GLOBAL_HOOK__");
      } else {
        g.__REACT_DEVTOOLS_GLOBAL_HOOK__ = prevHook;
      }
    }
  });

  it("streams SSR via renderToPipeableStream with hoistHead metadata extraction", async () => {
    const { renderToPipeableStream } = await import("./server.ts");
    const chunks: string[] = [];
    const decoder = new TextDecoder();
    let shellReady = false;
    let allReady = false;

    const done = new Promise<void>((resolve) => {
      const stream = renderToPipeableStream(
        createElement(
          "main",
          null,
          createElement("title", null, "Streamed Title"),
          createElement("meta", { name: "robots", content: "index" }),
          createElement("p", null, "Stream body"),
        ),
        {
          hoistHead: true,
          onShellReady: () => {
            shellReady = true;
          },
          onAllReady: () => {
            allReady = true;
          },
        },
      );
      stream.pipe({
        write(chunk: Uint8Array | string): boolean {
          chunks.push(typeof chunk === "string" ? chunk : decoder.decode(chunk));
          return true;
        },
        end(): void {
          resolve();
        },
      });
    });

    await done;
    expect(shellReady).toBe(true);
    expect(allReady).toBe(true);
    const full = chunks.join("");
    expect(
      full.startsWith('<title>Streamed Title</title><meta name="robots" content="index"/>'),
    ).toBe(true);
    expect(full.endsWith("<main><p>Stream body</p></main>")).toBe(true);
  });

  it("syncs <select multiple> array values and filters mouseenter relatedTarget inside subtree", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let enterCount = 0;

    root.render(
      createElement(
        "div",
        null,
        createElement(
          "select",
          { id: "multi", multiple: true, value: ["a", "c"] },
          createElement("option", { value: "a" }, "A"),
          createElement("option", { value: "b" }, "B"),
          createElement("option", { value: "c" }, "C"),
        ),
        createElement(
          "div",
          {
            id: "hover-box",
            onMouseEnter: () => {
              enterCount += 1;
            },
          },
          createElement("span", { id: "hover-child" }, "hi"),
        ),
      ),
    );

    const select = container.querySelector("#multi") as HTMLSelectElement;
    expect(select.options[0]?.selected).toBe(true);
    expect(select.options[1]?.selected).toBe(false);
    expect(select.options[2]?.selected).toBe(true);

    const box = container.querySelector("#hover-box") as HTMLDivElement;
    const child = container.querySelector("#hover-child") as HTMLSpanElement;
    // Moving from child into box should be ignored
    // As in React, enter comes from `mouseover`; the native `mouseenter` alone does nothing.
    box.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
    box.dispatchEvent(new MouseEvent("mouseover", { relatedTarget: child, bubbles: true }));
    expect(enterCount).toBe(0);
    // Moving from outside into box should fire
    box.dispatchEvent(new MouseEvent("mouseover", { relatedTarget: document.body, bubbles: true }));
    expect(enterCount).toBe(1);

    root.unmount();
  });

  it("buffers controlled input updates during IME composition and respects defaultValue/defaultChecked", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const renderForm = (val: string, defVal: string, defChk: boolean) =>
      createElement(
        "div",
        null,
        createElement("input", { id: "ime", type: "text", value: val, onChange: () => {} }),
        createElement("input", { id: "def-txt", type: "text", defaultValue: defVal }),
        createElement("input", { id: "def-chk", type: "checkbox", defaultChecked: defChk }),
      );

    root.render(renderForm("a", "init", true));
    const ime = container.querySelector("#ime") as HTMLInputElement;
    const defTxt = container.querySelector("#def-txt") as HTMLInputElement;
    const defChk = container.querySelector("#def-chk") as HTMLInputElement;

    expect(defTxt.value).toBe("init");
    expect(defChk.checked).toBe(true);

    // User edits uncontrolled inputs
    defTxt.value = "user-edit";
    defChk.checked = false;

    // Start IME composition on controlled input
    ime.dispatchEvent(new Event("compositionstart", { bubbles: true }));
    ime.value = "क";
    root.render(renderForm("should-not-overwrite", "ignored", true));
    expect(ime.value).toBe("क");
    expect(defTxt.value).toBe("user-edit");
    expect(defChk.checked).toBe(false);

    // End IME composition -> controlled value syncs again
    ime.dispatchEvent(new Event("compositionend", { bubbles: true }));
    root.render(renderForm("synced", "ignored", true));
    expect(ime.value).toBe("synced");

    root.unmount();
  });

  it("restores defaultValue and defaultChecked when requestFormReset resets a form", async () => {
    const { requestFormReset } = await import("./index.ts");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        "form",
        { id: "reset-form" },
        createElement("input", { id: "reset-name", type: "text", defaultValue: "Ada" }),
        createElement("input", { id: "reset-opt", type: "checkbox", defaultChecked: true }),
      ),
    );

    const form = container.querySelector("#reset-form") as HTMLFormElement;
    const nameInput = container.querySelector("#reset-name") as HTMLInputElement;
    const optInput = container.querySelector("#reset-opt") as HTMLInputElement;

    nameInput.value = "Grace";
    optInput.checked = false;

    requestFormReset(form);

    expect(nameInput.value).toBe("Ada");
    expect(optInput.checked).toBe(true);

    root.unmount();
  });

  it("forwards useDebugValue to DevTools hook and skips formatter when detached", async () => {
    const { useDebugValue } = await import("@graftdom/core");
    const debugLog: Array<{ path: string; value: unknown }> = [];
    let formatCalls = 0;
    const g = globalThis as {
      __REACT_DEVTOOLS_GLOBAL_HOOK__?: {
        onDebugValue?: (treePath: string, value: unknown) => void;
      };
    };
    const prevHook = g.__REACT_DEVTOOLS_GLOBAL_HOOK__;

    function Demo(): unknown {
      useDebugValue(42, (v) => {
        formatCalls += 1;
        return `n=${v}`;
      });
      return createElement("span", null, "ok");
    }

    try {
      // No hook attached -> formatter must NOT run
      Reflect.deleteProperty(g, "__REACT_DEVTOOLS_GLOBAL_HOOK__");
      const c1 = document.createElement("div");
      const r1 = createRoot(c1);
      r1.render(createElement(Demo, null));
      expect(formatCalls).toBe(0);
      r1.unmount();

      // Hook attached -> formatted debug value forwarded read-only
      g.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        onDebugValue: (path, value) => debugLog.push({ path, value }),
      };
      const c2 = document.createElement("div");
      const r2 = createRoot(c2);
      r2.render(createElement(Demo, null));
      expect(formatCalls).toBe(1);
      expect(debugLog[0]?.value).toBe("n=42");
      r2.unmount();
    } finally {
      if (prevHook === undefined) {
        Reflect.deleteProperty(g, "__REACT_DEVTOOLS_GLOBAL_HOOK__");
      } else {
        g.__REACT_DEVTOOLS_GLOBAL_HOOK__ = prevHook;
      }
    }
  });

  it("preserves state across <Activity mode='hidden'|'visible'> toggles", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    let bump!: () => void;

    function Counter(): unknown {
      const [n, setN] = useState(0);
      bump = () => setN((c) => c + 1);
      return createElement("span", { id: "cnt" }, String(n));
    }

    root.render(createElement(Activity, { mode: "visible" }, createElement(Counter, null)));
    expect(container.querySelector("#cnt")?.textContent).toBe("0");
    bump();
    flushSync();
    expect(container.querySelector("#cnt")?.textContent).toBe("1");

    // Hide subtree: DOM stays hidden with state preserved, and no element is added
    root.render(createElement(Activity, { mode: "hidden" }, createElement(Counter, null)));
    expect(container.innerHTML).toBe('<span id="cnt" style="display: none !important;">1</span>');

    // Show subtree again: state is still 1
    root.render(createElement(Activity, { mode: "visible" }, createElement(Counter, null)));
    expect(container.firstElementChild?.getAttribute("style") || null).toBe(null);
    expect(container.querySelector("#cnt")?.textContent).toBe("1");

    root.unmount();
  });

  it("supports StrictMode double-invoke when enabled", async () => {
    const { setStrictModeDoubleInvoke } = await import("@graftdom/core");
    let renderCalls = 0;

    function Child(props: { readonly v: number }): unknown {
      renderCalls += 1;
      return createElement("em", null, String(props.v));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(createElement(Child, { v: 1 }));
    expect(renderCalls).toBe(1);

    setStrictModeDoubleInvoke(true);
    try {
      root.render(createElement(Child, { v: 2 }));
      expect(renderCalls).toBeGreaterThanOrEqual(3);
    } finally {
      setStrictModeDoubleInvoke(false);
    }

    root.unmount();
  });

  it("emits Suspense hydration markers in renderToString when a boundary suspends", async () => {
    const { Suspense } = await import("@graftdom/core");
    const { renderToString } = await import("./server.ts");
    const never = new Promise<never>(() => {});
    function SuspendNow(): unknown {
      throw never;
    }
    const html = renderToString(
      createElement(
        Suspense,
        { fallback: createElement("span", null, "loading") },
        createElement(SuspendNow, null),
      ),
    );
    expect(html).toContain("<!--$!--><template data-msg=");
    expect(html).toContain("<span>loading</span><!--/$-->");
  });

  it("handles spread and security-gated html slots in createDomCompiledBlockFactory", async () => {
    const { createDomCompiledBlockFactory } = await import("./block.ts");
    const { createSecuritySink, DEFAULT_SECURITY_POLICY } = await import("@graftdom/security");

    // Spread slot: mounts, updates, removes stale attrs, blocks __proto__
    const spreadFactory = createDomCompiledBlockFactory("<div></div>", [
      { kind: "spread", path: [] },
    ]);
    const host = document.createElement("div");
    const spreadBlock = spreadFactory([{ id: "a", className: "one", "data-x": "1" }]);
    spreadBlock.mount(host, null);
    const el = host.firstElementChild as HTMLElement;
    expect(el.id).toBe("a");
    expect(el.className).toBe("one");
    expect(el.getAttribute("data-x")).toBe("1");

    spreadBlock.patch([{ id: "b", className: "two" }]);
    expect(el.id).toBe("b");
    expect(el.className).toBe("two");
    expect(el.hasAttribute("data-x")).toBe(false);

    // HTML slot: allowed by default (React parity), blocked when allowRawHtml is false
    const lockedSink = createSecuritySink({
      ...DEFAULT_SECURITY_POLICY,
      allowRawHtml: false,
    });
    const blockedFactory = createDomCompiledBlockFactory(
      "<div></div>",
      [{ kind: "html", path: [] }],
      lockedSink,
    );
    const blockedBlock = blockedFactory([{ __html: "<b>hi</b>" }]);
    expect(() => blockedBlock.mount(document.createElement("div"), null)).toThrow(
      SecurityViolationError,
    );

    const trustedSink = createSecuritySink({
      ...DEFAULT_SECURITY_POLICY,
      trustedHtmlSanitizer: (raw) => raw as import("@graftdom/security").TrustedHtml,
    });
    const safeFactory = createDomCompiledBlockFactory(
      "<div></div>",
      [{ kind: "html", path: [] }],
      trustedSink,
    );
    const safeHost = document.createElement("div");
    const safeBlock = safeFactory([{ __html: "<b>safe</b>" }]);
    safeBlock.mount(safeHost, null);
    expect(safeHost.firstElementChild?.innerHTML).toBe("<b>safe</b>");
  });

  it("serializes a read-only Fiber tree snapshot when DevTools hook sets supportsFiber", async () => {
    const { serializeDomTree } = await import("./devtools.ts");
    const container = document.createElement("div");
    container.innerHTML = '<section data-key="hero"><h1>Title</h1></section>';
    const snap = serializeDomTree(container);
    expect(snap.tag).toBe("HostRoot");
    expect(snap.children[0]?.tag).toBe("HostComponent");
    expect(snap.children[0]?.type).toBe("section");
    expect(snap.children[0]?.key).toBe("hero");
    expect(snap.children[0]?.children[0]?.type).toBe("h1");
    expect(snap.children[0]?.children[0]?.children[0]?.tag).toBe("HostText");
  });

  it("streams out-of-order Suspense SSR chunks with $RC replacement script and CSP nonce", async () => {
    const { Suspense } = await import("@graftdom/core");
    const { renderToReadableStream } = await import("./server.ts");
    let ready = false;
    let resolveAsync!: () => void;
    const pending = new Promise<void>((resolve) => {
      resolveAsync = () => {
        ready = true;
        resolve();
      };
    });
    function AsyncPart(): unknown {
      if (!ready) throw pending;
      return createElement("p", null, "loaded");
    }

    const stream = await renderToReadableStream(
      createElement(
        Suspense,
        { fallback: createElement("span", null, "wait") },
        createElement(AsyncPart, null),
      ),
      { nonce: "abc123" },
    );

    const reader = stream.getReader();
    const decoder = new TextDecoder();
    const shell = decoder.decode((await reader.read()).value);
    expect(shell).toBe('<!--$?--><template id="B:0"></template><span>wait</span><!--/$-->');

    resolveAsync();
    let rest = "";
    while (true) {
      const step = await reader.read();
      if (step.done) break;
      rest += decoder.decode(step.value);
    }
    expect(rest).toContain('<script nonce="abc123">var $RG=300,$RT=');
    expect(rest).toContain("function $RC(b,s,m,g)");
    expect(rest).toContain('<div hidden id="S:0"><p>loaded</p></div>');
    expect(rest).toContain('<script nonce="abc123">$RC("B:0","S:0")</script>');
  });

  it("emits <!-- --> across nested array/fragment/component text boundaries and hydrates cleanly", async () => {
    const { Fragment } = await import("@graftdom/core");
    const { renderToString } = await import("./server.ts");
    const { hydrateRoot } = await import("./client.ts");

    function DateLabel(): unknown {
      return createElement(Fragment, null, "2026-12-08", [" "]);
    }
    const el = createElement("p", null, createElement(DateLabel, null), "·", [" ", "ok"]);
    const html = renderToString(el);
    expect(html).toBe("<p>2026-12-08<!-- --> <!-- -->·<!-- --> <!-- -->ok</p>");

    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    const errors: unknown[] = [];
    const root = hydrateRoot(host, el, { onRecoverableError: (e) => errors.push(e) });
    flushSync();

    expect(errors).toEqual([]);
    expect(host.textContent).toBe("2026-12-08 · ok");
    root.unmount();
  });

  it("hydrates empty string children without false mismatch while reporting non-empty mismatches", async () => {
    const { hydrateRoot } = await import("./client.ts");

    const host = document.createElement("div");
    host.innerHTML = "<span></span>";
    document.body.appendChild(host);
    const okErrors: unknown[] = [];
    const r1 = hydrateRoot(host, createElement("span", null, ""), {
      onRecoverableError: (e) => okErrors.push(e),
    });
    flushSync();
    expect(okErrors).toEqual([]);
    r1.unmount();

    const badHost = document.createElement("div");
    badHost.innerHTML = "<span></span>";
    document.body.appendChild(badHost);
    const badErrors: unknown[] = [];
    const r2 = hydrateRoot(badHost, createElement("span", null, "missing"), {
      onRecoverableError: (e) => badErrors.push(e),
    });
    flushSync();
    expect(badErrors.length).toBe(1);
    expect(String(badErrors[0])).toContain(
      "Hydration failed because the server rendered HTML didn't match the client.",
    );
    r2.unmount();
  });

  it("skips child hydration inside adopted <noscript> when parsed as raw text", async () => {
    const { hydrateRoot } = await import("./client.ts");

    const host = document.createElement("div");
    const ns = document.createElement("noscript");
    ns.textContent = '<p class="ns">JS required</p>';
    host.appendChild(ns);
    document.body.appendChild(host);

    const errors: unknown[] = [];
    const el = createElement(
      "noscript",
      null,
      createElement("p", { className: "ns" }, "JS required"),
    );
    const root = hydrateRoot(host, el, { onRecoverableError: (e) => errors.push(e) });
    flushSync();

    expect(errors).toEqual([]);
    expect(host.firstChild).toBe(ns);
    expect(ns.textContent).toBe('<p class="ns">JS required</p>');
    root.unmount();
  });

  it("uses getServerSnapshot in useSyncExternalStore during SSR and initial hydration, then switches to client snapshot", async () => {
    const { useSyncExternalStore } = await import("@graftdom/core");
    const { renderToString } = await import("./server.ts");
    const { hydrateRoot } = await import("./client.ts");

    const subscribe = () => () => {};
    function HydratedFlag(): unknown {
      const hydrated = useSyncExternalStore(
        subscribe,
        () => true,
        () => false,
      );
      return createElement("div", null, hydrated ? "client" : "server");
    }

    const ssrHtml = renderToString(createElement(HydratedFlag, null));
    expect(ssrHtml).toBe("<div>server</div>");

    const host = document.createElement("div");
    host.innerHTML = ssrHtml;
    document.body.appendChild(host);
    const errors: unknown[] = [];
    const root = hydrateRoot(host, createElement(HydratedFlag, null), {
      onRecoverableError: (e) => errors.push(e),
    });
    flushSync();

    expect(errors).toEqual([]);
    expect(host.textContent).toBe("client");
    root.unmount();
  });

  it("cancels queued passive useEffect callbacks when a component unmounts before flush", async () => {
    const { useEffect } = await import("@graftdom/core");
    let ran = false;

    function Child(): unknown {
      useEffect(() => {
        ran = true;
      }, []);
      return createElement("span", null, "ephemeral");
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(createElement(Child, null));
    root.unmount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    flushSync();

    expect(ran).toBe(false);
  });

  it("flushes passive useEffect before follow-up re-renders scheduled by ref callbacks in the same commit", async () => {
    const { useEffect, useState } = await import("@graftdom/core");
    const order: string[] = [];
    let registered = false;

    function Collector(): unknown {
      const [node, setNode] = useState<HTMLElement | null>(null);
      useEffect(() => {
        registered = true;
        order.push("effect");
      }, []);
      if (node !== null) {
        order.push(`render:registered=${registered}`);
      }
      return createElement("div", { ref: setNode }, "item");
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(createElement(Collector, null));
    flushSync();

    expect(order).toEqual(["effect", "render:registered=true"]);
    root.unmount();
  });

  it("wires onCaughtError and onUncaughtError on createRoot", async () => {
    const { ErrorBoundary } = await import("@graftdom/core");
    const caught: unknown[] = [];
    const uncaught: unknown[] = [];

    function Boom(): unknown {
      throw new Error("boom-error");
    }

    const host1 = document.createElement("div");
    document.body.appendChild(host1);
    const r1 = createRoot(host1, {
      onCaughtError: (err) => caught.push(err),
    });
    r1.render(createElement(ErrorBoundary, { fallback: "fallback" }, createElement(Boom, null)));
    expect(host1.textContent).toBe("fallback");
    expect(caught.length).toBe(1);
    expect(String(caught[0])).toContain("boom-error");
    r1.unmount();

    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    const r2 = createRoot(host2, {
      onUncaughtError: (err) => uncaught.push(err),
    });
    r2.render(createElement(Boom, null));
    expect(uncaught.length).toBe(1);
    expect(String(uncaught[0])).toContain("boom-error");
    r2.unmount();
  });

  it("propagates useActionState sync and async errors to the nearest ErrorBoundary", async () => {
    const { ErrorBoundary, useActionState } = await import("@graftdom/core");
    let triggerSync!: () => void;
    let triggerAsync!: () => void;

    function SyncAction(): unknown {
      const [_state, dispatch] = useActionState(() => {
        throw new Error("sync-action-fail");
      }, 0);
      triggerSync = () => dispatch(undefined);
      return createElement("span", null, "ok-sync");
    }

    function AsyncAction(): unknown {
      const [_state, dispatch] = useActionState(async () => {
        throw new Error("async-action-fail");
      }, 0);
      triggerAsync = () => dispatch(undefined);
      return createElement("span", null, "ok-async");
    }

    const h1 = document.createElement("div");
    document.body.appendChild(h1);
    const r1 = createRoot(h1);
    r1.render(
      createElement(ErrorBoundary, { fallback: "caught-sync" }, createElement(SyncAction, null)),
    );
    triggerSync();
    flushSync();
    expect(h1.textContent).toBe("caught-sync");
    r1.unmount();

    const h2 = document.createElement("div");
    document.body.appendChild(h2);
    const r2 = createRoot(h2);
    r2.render(
      createElement(ErrorBoundary, { fallback: "caught-async" }, createElement(AsyncAction, null)),
    );
    triggerAsync();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(h2.textContent).toBe("caught-async");
    r2.unmount();
  });

  it("omits hydration comment markers in renderToStaticMarkup", async () => {
    const { Suspense } = await import("@graftdom/core");
    const { renderToStaticMarkup } = await import("./server.ts");

    const textHtml = renderToStaticMarkup(createElement("p", null, "a", "b"));
    expect(textHtml).toBe("<p>ab</p>");

    const never = new Promise<never>(() => {});
    function SuspendNow(): unknown {
      throw never;
    }
    const suspHtml = renderToStaticMarkup(
      createElement(
        Suspense,
        { fallback: createElement("span", null, "loading") },
        createElement(SuspendNow, null),
      ),
    );
    expect(suspHtml).toBe("<span>loading</span>");
  });

  it("bubbles onFocus and onBlur via focusin and focusout", () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const log: string[] = [];

    root.render(
      createElement(
        "div",
        {
          id: "parent",
          onFocus: () => log.push("parent:focus"),
          onBlur: () => log.push("parent:blur"),
        },
        createElement("input", {
          id: "child",
          onFocus: () => log.push("child:focus"),
          onBlur: () => log.push("child:blur"),
        }),
      ),
    );

    const child = host.querySelector("#child") as HTMLInputElement;
    child.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    child.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    expect(log).toEqual(["child:focus", "parent:focus", "child:blur", "parent:blur"]);
    root.unmount();
  });

  it("supports class getDerivedStateFromProps and getSnapshotBeforeUpdate", async () => {
    const { Component } = await import("@graftdom/core");
    let capturedSnap: unknown = null;

    class Derived extends Component<Record<string, unknown>, { readonly doubled: number }> {
      static getDerivedStateFromProps(props: Readonly<Record<string, unknown>>) {
        return { doubled: Number(props["n"]) * 2 };
      }
      override getSnapshotBeforeUpdate(prevProps: Readonly<Record<string, unknown>>) {
        return `from-${String(prevProps["n"])}`;
      }
      override componentDidUpdate(_p: unknown, _s: unknown, snapshot?: unknown) {
        capturedSnap = snapshot;
      }
      override render() {
        return createElement("span", null, String(this.state.doubled));
      }
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(createElement(Derived, { n: 3 }));
    expect(host.textContent).toBe("6");

    root.render(createElement(Derived, { n: 5 }));
    flushSync();
    expect(host.textContent).toBe("10");
    expect(capturedSnap).toBe("from-3");
    root.unmount();
  });

  it("flushes multiple mounted roots inside flushSync", () => {
    const h1 = document.createElement("div");
    const h2 = document.createElement("div");
    document.body.appendChild(h1);
    document.body.appendChild(h2);
    let set1!: (v: number) => void;
    let set2!: (v: number) => void;

    function A(): unknown {
      const [n, setN] = useState(0);
      set1 = setN;
      return createElement("span", null, `a:${n}`);
    }
    function B(): unknown {
      const [n, setN] = useState(0);
      set2 = setN;
      return createElement("span", null, `b:${n}`);
    }

    const r1 = createRoot(h1);
    const r2 = createRoot(h2);
    r1.render(createElement(A, null));
    r2.render(createElement(B, null));
    flushSync(() => {
      set1(1);
      set2(2);
    });
    expect(h1.textContent).toBe("a:1");
    expect(h2.textContent).toBe("b:2");
    r1.unmount();
    r2.unmount();
  });

  it("catches function and class ErrorBoundary throws during SSR", async () => {
    const { Component, ErrorBoundary } = await import("@graftdom/core");
    const { renderToString } = await import("./server.ts");

    function Boom(): unknown {
      throw new Error("ssr-boom");
    }

    const ebHtml = renderToString(
      createElement(
        ErrorBoundary,
        { fallback: (err: unknown) => createElement("p", null, String((err as Error).message)) },
        createElement(Boom, null),
      ),
    );
    expect(ebHtml).toBe("<p>ssr-boom</p>");

    class ClassEB extends Component<Record<string, unknown>, { readonly hasError: boolean }> {
      override state = { hasError: false };
      static getDerivedStateFromError() {
        return { hasError: true };
      }
      override render() {
        return this.state.hasError
          ? createElement("em", null, "cls-fallback")
          : createElement(Boom, null);
      }
    }
    expect(renderToString(createElement(ClassEB, null))).toBe("<em>cls-fallback</em>");
  });

  it("invokes UNSAFE_componentWillMount, UNSAFE_componentWillReceiveProps, and UNSAFE_componentWillUpdate when getDerivedStateFromProps is absent", async () => {
    const { Component } = await import("@graftdom/core");
    const calls: string[] = [];

    class Legacy extends Component<Record<string, unknown>, Record<string, unknown>> {
      override UNSAFE_componentWillMount() {
        calls.push("mount");
      }
      override UNSAFE_componentWillReceiveProps(nextProps: Readonly<Record<string, unknown>>) {
        calls.push(`recv:${String(nextProps["v"])}`);
      }
      override UNSAFE_componentWillUpdate(nextProps: Readonly<Record<string, unknown>>) {
        calls.push(`upd:${String(nextProps["v"])}`);
      }
      override render() {
        return createElement("span", null, String(this.props["v"]));
      }
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(createElement(Legacy, { v: 1 }));
    root.render(createElement(Legacy, { v: 2 }));
    flushSync();
    expect(calls).toEqual(["mount", "recv:2", "upd:2"]);
    root.unmount();
  });

  it("cleans up and resumes effects across <Activity mode='hidden'|'visible'> toggles", async () => {
    const { memo, useEffect } = await import("@graftdom/core");
    const log: string[] = [];

    const MemoChild = memo(function MemoChild(): unknown {
      useEffect(() => {
        log.push("mount");
        return () => {
          log.push("cleanup");
        };
      }, []);
      return createElement("span", null, "memo-child");
    });

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(createElement(Activity, { mode: "hidden" }, createElement(MemoChild, null)));
    flushSync();
    expect(log).toEqual([]);

    root.render(createElement(Activity, { mode: "visible" }, createElement(MemoChild, null)));
    flushSync();
    expect(log).toEqual(["mount"]);

    root.render(createElement(Activity, { mode: "hidden" }, createElement(MemoChild, null)));
    flushSync();
    expect(log).toEqual(["mount", "cleanup"]);

    root.render(createElement(Activity, { mode: "visible" }, createElement(MemoChild, null)));
    flushSync();
    expect(log).toEqual(["mount", "cleanup", "mount"]);

    root.unmount();
    expect(log).toEqual(["mount", "cleanup", "mount", "cleanup"]);
  });

  it("reverts useOptimistic when an async transition settles without changing passthrough", async () => {
    const { startTransition, useOptimistic } = await import("@graftdom/core");
    let trigger!: (action: () => Promise<void>) => void;

    function Likes(): unknown {
      const [opt, addOpt] = useOptimistic("saved");
      trigger = (fn) => {
        startTransition(async () => {
          addOpt("pending");
          await fn();
        });
      };
      return createElement("span", { id: "opt" }, opt);
    }

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(createElement(Likes, null));
    expect(host.querySelector("#opt")?.textContent).toBe("saved");

    let rejectFn!: (err: unknown) => void;
    const failing = new Promise<void>((_res, rej) => {
      rejectFn = rej;
    });
    trigger(() => failing.catch(() => {}));
    flushSync();
    expect(host.querySelector("#opt")?.textContent).toBe("pending");

    rejectFn(new Error("network"));
    await failing.catch(() => {});
    await new Promise((r) => setTimeout(r, 0));
    flushSync();
    expect(host.querySelector("#opt")?.textContent).toBe("saved");

    root.unmount();
  });

  it("mounts, updates, and exits <ViewTransition>, naming its child element when named", async () => {
    const { ViewTransition } = await import("@graftdom/core");
    const events: string[] = [];

    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);

    root.render(
      createElement(
        ViewTransition,
        {
          name: "hero",
          onEnter: (inst: { readonly name: string }) => events.push(`enter:${inst.name}`),
          onUpdate: (inst: { readonly name: string }) => events.push(`update:${inst.name}`),
          onExit: (inst: { readonly name: string }) => events.push(`exit:${inst.name}`),
        },
        createElement("span", null, "v1"),
      ),
    );
    flushSync();
    // A `display: contents` wrapper is never captured, so the name goes on the child itself.
    const child = host.firstElementChild as HTMLElement;
    expect(child.tagName).toBe("SPAN");
    expect(child.style.getPropertyValue("view-transition-name")).toBe("hero");
    expect(events).toEqual(["enter:hero"]);

    root.render(
      createElement(
        ViewTransition,
        {
          name: "hero",
          onEnter: (inst: { readonly name: string }) => events.push(`enter:${inst.name}`),
          onUpdate: (inst: { readonly name: string }) => events.push(`update:${inst.name}`),
          onExit: (inst: { readonly name: string }) => events.push(`exit:${inst.name}`),
        },
        createElement("span", null, "v2"),
      ),
    );
    flushSync();
    expect(events).toEqual(["enter:hero", "exit:hero", "update:hero"]);

    root.unmount();
    expect(events).toEqual(["enter:hero", "exit:hero", "update:hero", "exit:hero"]);
  });

  it("defers hydration when deferHydration is true and handles click intercept, flushSync, and unmount cancellation", async () => {
    const { hydrateRoot } = await import("./client.ts");

    // 1. Defers until microtask runs
    const h1 = document.createElement("div");
    h1.innerHTML = "<button>hi</button>";
    document.body.appendChild(h1);
    const log1: string[] = [];
    function App1(): unknown {
      log1.push("render");
      return createElement("button", null, "hi");
    }
    const r1 = hydrateRoot(h1, createElement(App1, null), { deferHydration: true });
    expect(log1).toEqual([]);
    await Promise.resolve();
    expect(log1).toEqual(["render"]);
    r1.unmount();

    // 2. Click before microtask hydrates synchronously via capture intercept
    const h2 = document.createElement("div");
    h2.innerHTML = "<button id='b'>tap</button>";
    document.body.appendChild(h2);
    const log2: string[] = [];
    function App2(): unknown {
      log2.push("hydrate");
      return createElement("button", { id: "b", onClick: () => log2.push("click") }, "tap");
    }
    const r2 = hydrateRoot(h2, createElement(App2, null), { deferHydration: true });
    expect(log2).toEqual([]);
    (h2.querySelector("#b") as HTMLButtonElement).dispatchEvent(
      new MouseEvent("click", { bubbles: true }),
    );
    expect(log2).toEqual(["hydrate", "click"]);
    await Promise.resolve();
    expect(log2).toEqual(["hydrate", "click"]);
    r2.unmount();

    // 3. flushSync() forces immediate hydration
    const h3 = document.createElement("div");
    h3.innerHTML = "<span>now</span>";
    document.body.appendChild(h3);
    const log3: string[] = [];
    function App3(): unknown {
      log3.push("flush");
      return createElement("span", null, "now");
    }
    const r3 = hydrateRoot(h3, createElement(App3, null), { deferHydration: true });
    expect(log3).toEqual([]);
    flushSync();
    expect(log3).toEqual(["flush"]);
    r3.unmount();

    // 4. unmount() before microtask cancels hydration cleanly
    const h4 = document.createElement("div");
    h4.innerHTML = "<span>gone</span>";
    document.body.appendChild(h4);
    const log4: string[] = [];
    function App4(): unknown {
      log4.push("should-not-run");
      return createElement("span", null, "gone");
    }
    const r4 = hydrateRoot(h4, createElement(App4, null), { deferHydration: true });
    r4.unmount();
    await Promise.resolve();
    expect(log4).toEqual([]);
  });
});
