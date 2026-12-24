// @vitest-environment happy-dom
import {
  Activity,
  createElement,
  useLayoutEffect,
  useMemo,
  useReducer,
  useState,
} from "@graftdom/core";
import { createDomCompiledBlockListFactory } from "@graftdom/dom";
import { createRoot, flushSync } from "@graftdom/dom/client";
import { renderToString } from "@graftdom/dom/server";
import { afterEach, describe, expect, it } from "vitest";

interface Row {
  readonly id: number;
  readonly label: string;
  readonly active: boolean;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function mutateRows(rows: readonly Row[], rng: () => number, nextId: () => number): Row[] {
  const next = rows.slice();
  const op = randomInt(rng, 0, 7);
  if (op === 0 || next.length === 0) {
    // Insert 1..3 rows at random positions
    const count = randomInt(rng, 1, 3);
    for (let i = 0; i < count; i += 1) {
      const id = nextId();
      const pos = randomInt(rng, 0, next.length);
      next.splice(pos, 0, { id, label: `R${id}`, active: rng() > 0.5 });
    }
  } else if (op === 1) {
    // Delete 1..2 rows
    const count = Math.min(next.length, randomInt(rng, 1, 2));
    for (let i = 0; i < count; i += 1) {
      next.splice(randomInt(rng, 0, next.length - 1), 1);
    }
  } else if (op === 2 && next.length >= 2) {
    // Swap two arbitrary positions
    const a = randomInt(rng, 0, next.length - 1);
    const b = randomInt(rng, 0, next.length - 1);
    const tmp = next[a] as Row;
    next[a] = next[b] as Row;
    next[b] = tmp;
  } else if (op === 3 && next.length >= 2) {
    // Reverse entire list
    next.reverse();
  } else if (op === 4 && next.length >= 3) {
    // Fisher-Yates shuffle
    for (let i = next.length - 1; i > 0; i -= 1) {
      const j = randomInt(rng, 0, i);
      const tmp = next[i] as Row;
      next[i] = next[j] as Row;
      next[j] = tmp;
    }
  } else if (op === 5) {
    // Update random row payload in place
    const idx = randomInt(rng, 0, next.length - 1);
    const row = next[idx] as Row;
    next[idx] = { id: row.id, label: `${row.label}!`, active: !row.active };
  } else if (op === 6) {
    // Clear list completely
    return [];
  } else if (next.length >= 2) {
    // Swap first and last
    const last = next.length - 1;
    const tmp = next[0] as Row;
    next[0] = next[last] as Row;
    next[last] = tmp;
  }
  return next;
}

function readDomSnapshot(container: Element): { keys: string[]; texts: string[]; cls: string[] } {
  const keys: string[] = [];
  const texts: string[] = [];
  const cls: string[] = [];
  for (let i = 0; i < container.children.length; i += 1) {
    const el = container.children[i] as Element;
    keys.push(el.getAttribute("data-key") ?? "");
    texts.push(el.textContent ?? "");
    cls.push(el.className);
  }
  return { keys, texts, cls };
}

describe("Property-based reconciler & Direct List fuzzing", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("keeps VDOM and Direct List identical across 500 seeded random mutations and preserves surviving nodes", () => {
    const rng = createRng(0x5eed1234);
    let seq = 1;
    const nextId = (): number => seq++;

    const vdomHost = document.createElement("ul");
    const listHost = document.createElement("ul");
    document.body.append(vdomHost, listHost);

    const vdomRoot = createRoot(vdomHost);
    const createList = createDomCompiledBlockListFactory<Row>(
      '<li data-key="" class=""> </li>',
      [
        { kind: "attr", path: [], attrName: "data-key" },
        { kind: "attr", path: [], attrName: "className" },
        { kind: "text", path: [0] },
      ],
      (r) => r.id,
      (r) => [String(r.id), r.active ? "on" : "off", r.label],
    );
    const listCtrl = createList(listHost);

    let rows: Row[] = [
      { id: nextId(), label: "init-1", active: false },
      { id: nextId(), label: "init-2", active: true },
    ];

    for (let step = 0; step < 500; step += 1) {
      rows = mutateRows(rows, rng, nextId);
      const prevNodeByKey = new Map<string, Element>();
      for (let i = 0; i < listHost.children.length; i += 1) {
        const el = listHost.children[i] as Element;
        prevNodeByKey.set(el.getAttribute("data-key") ?? "", el);
      }

      vdomRoot.render(
        createElement(
          "fragment",
          null,
          rows.map((r) =>
            createElement(
              "li",
              { key: r.id, "data-key": String(r.id), className: r.active ? "on" : "off" },
              r.label,
            ),
          ),
        ),
      );
      listCtrl.update(rows);

      const expectedKeys = rows.map((r) => String(r.id));
      const expectedTexts = rows.map((r) => r.label);
      const expectedCls = rows.map((r) => (r.active ? "on" : "off"));

      const vdomSnap = readDomSnapshot(vdomHost.firstElementChild as Element);
      const listSnap = readDomSnapshot(listHost);

      expect(vdomSnap.keys).toEqual(expectedKeys);
      expect(vdomSnap.texts).toEqual(expectedTexts);
      expect(vdomSnap.cls).toEqual(expectedCls);

      expect(listSnap).toEqual(vdomSnap);

      // Verify surviving keys reuse the exact same DOM Element instance
      for (let i = 0; i < listHost.children.length; i += 1) {
        const el = listHost.children[i] as Element;
        const key = el.getAttribute("data-key") ?? "";
        const prevEl = prevNodeByKey.get(key);
        if (prevEl !== undefined) {
          expect(el).toBe(prevEl);
        }
      }
    }

    listCtrl.dispose();
    vdomRoot.unmount();
    expect(listHost.children.length).toBe(0);
    expect(vdomHost.children.length).toBe(0);
  });

  it("maintains hook state, memoization, effect cleanup symmetry, and Activity preservation across 200 random steps", async () => {
    const rng = createRng(0xcafebabe);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    let activeEffects = 0;
    let totalMounts = 0;
    let totalCleanups = 0;
    let expectedCount = 0;
    let dispatchCount!: (delta: number) => void;
    let setNote!: (s: string) => void;

    function StatefulWidget(props: { readonly tag: number }): unknown {
      const [count, dispatch] = useReducer((s: number, delta: number) => s + delta, 0);
      const [note, updateNote] = useState("a");
      dispatchCount = dispatch;
      setNote = updateNote;
      const doubled = useMemo(() => count * 2, [count]);

      useLayoutEffect(() => {
        activeEffects += 1;
        totalMounts += 1;
        return () => {
          activeEffects -= 1;
          totalCleanups += 1;
        };
      }, [props.tag]);

      return createElement("span", { id: "out" }, `${count}:${doubled}:${note}:${props.tag}`);
    }

    let mode: "visible" | "hidden" = "visible";
    let tag = 0;
    let note = "a";

    root.render(createElement(Activity, { mode }, createElement(StatefulWidget, { tag })));

    for (let i = 0; i < 200; i += 1) {
      const action = randomInt(rng, 0, 3);
      if (action === 0) {
        const delta = randomInt(rng, -5, 5);
        expectedCount += delta;
        dispatchCount(delta);
        flushSync();
      } else if (action === 1) {
        note = `n${i}`;
        setNote(note);
        flushSync();
      } else if (action === 2) {
        mode = mode === "visible" ? "hidden" : "visible";
        root.render(createElement(Activity, { mode }, createElement(StatefulWidget, { tag })));
      } else {
        tag += 1;
        root.render(createElement(Activity, { mode }, createElement(StatefulWidget, { tag })));
      }

      // Hidden content renders in a later task, as in React.
      if (mode === "hidden") await new Promise((resolve) => setTimeout(resolve, 1));

      expect(container.querySelector("#out")?.textContent).toBe(
        `${expectedCount}:${expectedCount * 2}:${note}:${tag}`,
      );
      expect(activeEffects).toBe(mode === "visible" ? 1 : 0);
    }

    root.unmount();
    expect(activeEffects).toBe(0);
    expect(totalCleanups).toBe(totalMounts);
  });

  it("matches SSR renderToString output and mounted DOM text across 200 randomized trees", () => {
    const rng = createRng(0xbadf00d);
    const specialChars = ["<", ">", "&", '"', "'", "ok", "α", "β", " "];
    const tags = ["div", "span", "p", "section", "em"] as const;

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    for (let i = 0; i < 200; i += 1) {
      const tag = tags[randomInt(rng, 0, tags.length - 1)] as string;
      const textParts: string[] = [];
      const partCount = randomInt(rng, 1, 5);
      for (let p = 0; p < partCount; p += 1) {
        textParts.push(specialChars[randomInt(rng, 0, specialChars.length - 1)] as string);
      }
      const rawText = textParts.join("");
      const cls = rng() > 0.5 ? `c-${i}` : undefined;
      const vnode = createElement(tag, cls !== undefined ? { className: cls } : null, rawText);

      const html = renderToString(vnode);
      const parsed = document.createElement("div");
      parsed.innerHTML = html;

      root.render(vnode);
      expect(container.firstElementChild?.tagName).toBe(parsed.firstElementChild?.tagName);
      expect(container.firstElementChild?.className).toBe(parsed.firstElementChild?.className);
      expect(container.firstElementChild?.textContent).toBe(rawText);
      expect(parsed.firstElementChild?.textContent).toBe(rawText);
    }

    root.unmount();
  });
});
