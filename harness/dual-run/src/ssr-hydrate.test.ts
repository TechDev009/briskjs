// @vitest-environment happy-dom
/** Server render, then hydrate: any recoverable error, replaced node or changed id fails. */
import {
  Activity,
  Suspense,
  ViewTransition,
  createContext,
  createElement,
  use,
  useContext,
  useId,
  useState,
} from "@briskjs/core";
import { createRoot, flushSync, hydrateRoot } from "@briskjs/dom/client";
import { renderToReadableStream, renderToString } from "@briskjs/dom/server";
import { afterEach, describe, expect, it } from "vitest";

afterEach(() => {
  document.body.innerHTML = "";
});

const Theme = createContext("light");
const Field = ({ label }: { label: string }): unknown => {
  const id = useId();
  return createElement(
    "p",
    null,
    createElement("label", { htmlFor: id }, label),
    createElement("input", { id, defaultValue: label }),
  );
};
const Themed = (): unknown => createElement("em", null, useContext(Theme));

let bump: () => void = () => {};
function App(): unknown {
  const [n, setN] = useState(0);
  bump = () => setN((value) => value + 1);
  return createElement(
    Theme.Provider,
    { value: "dark" },
    createElement(
      "form",
      null,
      createElement(Field, { label: "name" }),
      ["a", "b"].map((label) => createElement(Field, { key: label, label })),
      createElement("textarea", { defaultValue: "\nnotes" }),
      createElement("textarea", { value: "fixed", onChange() {} }),
      createElement(
        "select",
        { defaultValue: "b" },
        createElement("option", { value: "a" }, "A"),
        createElement("option", { value: "b" }, "B"),
      ),
      createElement("input", { type: "checkbox", defaultChecked: true }),
    ),
    createElement(Themed, null),
    createElement(Theme.Consumer, null, (value: string) => createElement("strong", null, value)),
    createElement("p", null, "", "a", "b", n, "", createElement("br", null), "tail"),
    createElement(
      Suspense,
      { fallback: "…" },
      createElement(Field, { label: "inside" }),
      createElement(Suspense, { fallback: "…" }, createElement("i", null, "nested")),
    ),
  );
}

/** Boundaries hydrate in later tasks, one or more. Counting turns holds on a loaded machine. */
async function laterTasks(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 1));
}

const snapshot = (root: ParentNode): string[] =>
  [...root.querySelectorAll("*")].map((el) => `${el.tagName}#${el.id}`);

function hydrate(host: Element, element: unknown, identifierPrefix?: string): unknown[] {
  const errors: unknown[] = [];
  hydrateRoot(host, element, {
    ...(identifierPrefix === undefined ? {} : { identifierPrefix }),
    onRecoverableError: (error) => errors.push(error),
  });
  flushSync();
  return errors;
}

describe("hydrating a page with several boundaries", () => {
  it("hands the page back between them, and a click hydrates the one it hits", async () => {
    const hydrated: string[] = [];
    const clicks: string[] = [];
    let slow = false;
    let atPause: string[] = [];
    const host = document.createElement("div");
    const Part = ({ name }: { name: string }): unknown => {
      if (slow) {
        // Longer than a slice.
        const end = performance.now() + 8;
        while (performance.now() < end);
        if (hydrated.length === 0) {
          queueMicrotask(() => {
            atPause = [...hydrated];
            host.querySelectorAll("button")[2]?.click();
          });
        }
        hydrated.push(name);
      }
      return createElement("button", { onClick: () => clicks.push(name) }, name);
    };
    const element = createElement(
      "main",
      null,
      ["a", "b", "c"].map((name) =>
        createElement(Suspense, { key: name, fallback: null }, createElement(Part, { name })),
      ),
    );
    document.body.appendChild(host);
    host.innerHTML = renderToString(element);
    slow = true;
    expect(hydrate(host, element)).toEqual([]);
    await laterTasks();
    expect(atPause).toEqual(["a"]);
    expect(clicks).toEqual(["c"]);
    expect(hydrated).toEqual(["a", "c", "b"]);
  });
});

describe("updates inside a hydrated wrapper", () => {
  /** Hydrates `<main>{render(state)}</main>` and returns a state setter that commits at once. */
  async function hydrateState<S>(initial: S, render: (state: S) => unknown) {
    let set: (state: S) => void = () => {};
    const Inner = (): unknown => {
      const [state, setState] = useState(initial);
      set = setState;
      return render(state);
    };
    const element = createElement("main", null, createElement(Inner, null));
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.innerHTML = renderToString(element);
    expect(hydrate(host, element)).toEqual([]);
    // Suspense boundaries hydrate in a later task.
    await laterTasks();
    return {
      main: host.firstElementChild as HTMLElement,
      set: (state: S) => {
        set(state);
        flushSync();
      },
    };
  }

  const i = (text: string): unknown => createElement("i", null, text);
  const b = createElement("b", { key: "b" }, "b");
  const shown = (main: HTMLElement): string[] =>
    [...main.querySelectorAll<HTMLElement>("i, b")]
      .filter((el) => el.closest("[hidden]") === null && el.style.display !== "none")
      .map((el) => el.textContent ?? "");

  it("shows a hidden Activity nested in a visible one", async () => {
    const { main, set } = await hydrateState<"hidden" | "visible">("hidden", (mode) =>
      createElement(Activity, null, createElement(Activity, { mode }, i("y"))),
    );
    expect(shown(main)).toEqual([]);
    set("visible");
    expect(shown(main)).toEqual(["y"]);
  });

  for (const [name, wrapper] of [
    ["Activity", Activity],
    ["ViewTransition", ViewTransition],
  ] as const) {
    it(`adds and removes content directly inside <${name}>`, async () => {
      const { main, set } = await hydrateState(false, (more) => [
        createElement(
          wrapper,
          { key: "w", name: "w" },
          i("y"),
          more ? i("z") : null,
          more ? "text" : null,
        ),
        b,
      ]);
      const y = main.querySelector("i");
      set(true);
      expect(shown(main)).toEqual(["y", "z", "b"]);
      expect(main.textContent).toBe("yztextb");
      expect(main.querySelector("i")).toBe(y);
      set(false);
      expect(main.textContent).toBe("yb");
    });
  }

  const names = (main: HTMLElement): string[] =>
    [...main.children].map(
      (el) => `${el.tagName}:${(el as HTMLElement).style.getPropertyValue("view-transition-name")}`,
    );

  it("names the elements of a hydrated <ViewTransition>, including ones a child swaps in", async () => {
    let swap: () => void = () => {};
    const Swaps = (): unknown => {
      const [swapped, setSwapped] = useState(false);
      swap = () => setSwapped(true);
      return createElement(swapped ? "em" : "u", null, "c");
    };
    const { main, set } = await hydrateState(false, (more) =>
      createElement(
        ViewTransition,
        { name: "hero" },
        i("y"),
        createElement(Swaps, null),
        createElement(ViewTransition, { name: "inner" }, b),
        more ? i("z") : null,
      ),
    );
    expect(names(main)).toEqual(["I:hero", "U:hero_1", "B:inner"]);
    set(true);
    swap();
    flushSync();
    expect(names(main)).toEqual(["I:hero", "EM:hero_1", "B:inner", "I:hero_2"]);
  });

  type Mode = "hidden" | "visible";
  let grow: (more: boolean) => void = () => {};
  const Grow = (): unknown => {
    const [more, setMore] = useState(false);
    grow = setMore;
    return more ? i("z") : null;
  };

  it("hides content in place, including what a child adds on its own, then restores it", async () => {
    const { main, set } = await hydrateState<Mode>("visible", (mode) =>
      createElement(Activity, { mode }, i("y"), "text", createElement(Grow, null)),
    );
    const y = main.querySelector("i");
    for (const round of [1, 2]) {
      set("hidden");
      expect(shown(main), `round ${round}`).toEqual([]);
      expect(main.textContent).not.toContain("text");
      grow(round === 1);
      flushSync();
      expect(shown(main)).toEqual([]);

      set("visible");
      expect(shown(main)).toEqual(round === 1 ? ["y", "z"] : ["y"]);
      expect(main.textContent).toBe(round === 1 ? "ytextz" : "ytext");
      expect(main.querySelector("i")).toBe(y);
    }
  });

  it("keeps an inner hidden Activity hidden when the outer one is shown again", async () => {
    const { main, set } = await hydrateState<[Mode, Mode]>(
      ["visible", "visible"],
      ([outer, inner]) =>
        createElement(
          Activity,
          { mode: outer },
          createElement(Activity, { mode: inner }, i("y")),
          i("w"),
        ),
    );
    set(["visible", "hidden"]);
    set(["hidden", "hidden"]);
    set(["visible", "hidden"]);
    expect(shown(main)).toEqual(["w"]);
    set(["visible", "visible"]);
    expect(shown(main)).toEqual(["y", "w"]);
  });

  it("shows content that was hidden and shown again before it hydrated", async () => {
    let set: (mode: Mode) => void = () => {};
    const Inner = (): unknown => {
      const [mode, setMode] = useState<Mode>("visible");
      set = setMode;
      return createElement(Activity, { mode }, i("y"), "text");
    };
    const element = createElement("main", null, createElement(Inner, null));
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.innerHTML = renderToString(element);
    expect(hydrate(host, element)).toEqual([]);
    for (const mode of ["hidden", "visible"] as const) {
      set(mode);
      flushSync();
    }
    await laterTasks();
    const main = host.firstElementChild as HTMLElement;
    expect(shown(main)).toEqual(["y"]);
    expect(main.textContent).toBe("ytext");
  });
});

describe("SSR then hydrate", () => {
  for (const identifierPrefix of [undefined, "app-"]) {
    it(`adopts the server DOM with matching ids (prefix: ${identifierPrefix})`, () => {
      const host = document.createElement("div");
      document.body.appendChild(host);
      const element = createElement(App, null);
      host.innerHTML = renderToString(
        element,
        identifierPrefix === undefined ? {} : { identifierPrefix },
      );
      // A browser drops the first newline while parsing; happy-dom keeps it, so drop it here.
      // (scripts/browser-security-e2e.mjs checks the same thing in a real browser.)
      const notes = host.querySelector("textarea") as HTMLTextAreaElement;
      expect(notes.textContent).toBe("\n\nnotes");
      notes.textContent = "\nnotes";
      const nodes = [...host.querySelectorAll("*")];
      const before = snapshot(host);

      expect(hydrate(host, element, identifierPrefix)).toEqual([]);
      expect(snapshot(host)).toEqual(before);
      expect([...host.querySelectorAll("*")]).toEqual(nodes);
      expect([...host.querySelectorAll("textarea")].map((el) => el.value)).toEqual([
        "\nnotes",
        "fixed",
      ]);
      expect(host.querySelector("select")?.value).toBe("b");

      flushSync(bump);
      expect(host.querySelector("p:has(br)")?.textContent).toBe("ab1tail");
      expect(snapshot(host)).toEqual(before);
    });
  }

  it("matches what a client-only render produces", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToString(createElement(App, null));
    const clientHost = document.createElement("div");
    createRoot(clientHost).render(createElement(App, null));
    const shape = (root: Element): string[] =>
      [...root.querySelectorAll("*")].map((el) => el.tagName);
    expect(shape(host)).toEqual(shape(clientHost));
  });

  it("hydrates content streamed into Suspense boundaries", async () => {
    const data = new Map<string, Promise<string>>();
    const load = (key: string): string => {
      let promise = data.get(key);
      if (promise === undefined) {
        promise = new Promise((resolve) => setTimeout(() => resolve(key), 1));
        data.set(key, promise);
      }
      return use(promise);
    };
    const Late = ({ name }: { name: string }): unknown =>
      createElement("b", { id: useId() }, load(name));
    const element = createElement(
      "main",
      null,
      createElement(
        Suspense,
        { fallback: createElement(Suspense, { fallback: "x" }, "outer fallback") },
        createElement(Late, { name: "one" }),
        createElement(
          Suspense,
          { fallback: "inner fallback" },
          createElement(Late, { name: "two" }),
        ),
      ),
    );

    const stream = await renderToReadableStream(element, { unstable_suspenseThrottle: 0 });
    let html = "";
    const decoder = new TextDecoder();
    for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
      html += decoder.decode(chunk, { stream: true });
    }

    // Run the streamed scripts the way a browser would, in order.
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.innerHTML = html;
    const scripts = [...host.querySelectorAll("script")].map((script) => {
      script.remove();
      return script.textContent;
    });
    new Function(`${scripts.join(";\n")}`)();
    expect(host.querySelector("main")?.textContent).toBe("onetwo");
    const before = snapshot(host);

    // The client has the same data by the time it hydrates.
    for (const [key, promise] of data) {
      Object.assign(promise, { status: "fulfilled", value: key });
    }
    expect(hydrate(host, element)).toEqual([]);
    expect(snapshot(host)).toEqual(before);
  });

  const hidden = (text: string): unknown =>
    createElement(Activity, { mode: "hidden" }, createElement("i", null, text));
  const boundary = (...children: unknown[]): unknown =>
    createElement(Suspense, { fallback: null }, ...children);
  const b = createElement("b", null, "b");

  for (const [name, children] of [
    ["an element", [hidden("h"), b]],
    ["text", [hidden("h"), "tail"]],
    ["a Suspense boundary", [hidden("h"), boundary(b)]],
    ["a boundary holding another", [hidden("h"), boundary(hidden("i"))]],
    ["the end of its boundary", [boundary(hidden("h")), b]],
  ] as const) {
    it(`hydrates a hidden Activity followed by ${name}`, async () => {
      const element = createElement("main", null, createElement("p", null, "p"), ...children);
      const host = document.createElement("div");
      document.body.appendChild(host);
      host.innerHTML = renderToString(element);
      const nodes = [...host.querySelectorAll("*")];

      const errors = hydrate(host, element);
      // Suspense boundaries hydrate in a later task.
      await laterTasks();
      expect(errors).toEqual([]);
      expect(nodes.every((node) => host.contains(node))).toBe(true);

      const client = document.createElement("div");
      createRoot(client).render(element);
      flushSync();
      await laterTasks();
      const shape = (root: Element): string[] =>
        [...root.querySelectorAll("*")].map((el) => `${el.tagName}:${el.textContent}`);
      expect(shape(host)).toEqual(shape(client));
    });
  }

  it("hydrates a hidden Activity between a visible one and an element", async () => {
    const element = createElement(
      "main",
      null,
      createElement(Activity, null, createElement("p", null, "p")),
      hidden("h"),
      b,
    );
    const host = document.createElement("div");
    document.body.appendChild(host);
    host.innerHTML = renderToString(element);

    const errors = hydrate(host, element);
    await laterTasks();
    expect(errors).toEqual([]);
    expect([...(host.firstElementChild?.children ?? [])].map((el) => el.textContent)).toEqual([
      "p",
      "h",
      "b",
    ]);
  });
});

describe("hydrating a shell that suspends outside every boundary", () => {
  it("runs no handler until hydration finishes, as in React", async () => {
    const log: string[] = [];
    let resolve: () => void = () => {};
    const ready = new Promise<void>((done) => {
      resolve = done;
    });
    let suspend = false;
    const Wait = (): unknown => {
      if (suspend) use(ready);
      return createElement("button", { onClick: () => log.push("late") }, "late");
    };
    const element = createElement(
      "div",
      { onClick: () => log.push("div"), onMouseEnter: () => log.push("enter") },
      createElement("button", { onClick: () => log.push("early") }, "early"),
      createElement(Wait, null),
    );
    const host = document.createElement("div");
    host.innerHTML = renderToString(element);
    document.body.append(host);
    const [early, late] = host.querySelectorAll("button");
    const poke = (): void => {
      early?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      early?.click();
      late?.click();
    };

    suspend = true;
    const errors = hydrate(host, element);
    await laterTasks();
    poke();
    poke();
    await laterTasks();
    expect(log).toEqual([]);

    resolve();
    await laterTasks();
    // The last hover is replayed; the clicks are dropped.
    expect(log).toEqual(["enter"]);
    log.length = 0;
    poke();
    expect(log).toEqual(["enter", "early", "div", "late", "div"]);
    expect(errors).toEqual([]);
  });
});
