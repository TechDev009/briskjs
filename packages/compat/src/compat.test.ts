import { createElement } from "@graftdom/core";
import { describe, expect, it } from "vitest";
import { Children, cloneElement, isValidElement } from "./index.ts";

describe("@graftdom/compat unit contracts", () => {
  it("clones elements while merging props, preserving key/ref, and replacing children", () => {
    const orig = createElement("button", { key: "k1", className: "a", id: "btn" }, "Old");
    const cloned = cloneElement(orig, { className: "b", disabled: true }, "New");

    expect(isValidElement(cloned)).toBe(true);
    expect(cloned.key).toBe("k1");
    expect(cloned.props["className"]).toBe("b");
    expect(cloned.props["id"]).toBe("btn");
    expect(cloned.props["disabled"]).toBe(true);
    expect(cloned.props["children"]).toBe("New");
  });

  it("implements Children.map, forEach, count, only, and toArray", () => {
    const el = createElement("span", null, "x");
    expect(Children.only(el)).toBe(el);
    expect(() => Children.only([el, el])).toThrow();
    expect(Children.count([el, null, false, ["a", "b"]])).toBe(5);
    expect(Children.map(["a", "b"], (c, i) => `${i}:${String(c)}`)).toEqual(["0:a", "1:b"]);

    const seen: unknown[] = [];
    Children.forEach([1, 2], (c) => seen.push(c));
    expect(seen).toEqual([1, 2]);
    expect(Children.toArray([1, [2, null, 3]])).toEqual([1, 2, 3]);
  });

  it("provides typed RSC client/server reference helpers and security-checked reply codecs", async () => {
    const { createServerReference, decodeReply, encodeReply, registerClientReference } =
      await import("./rsc.ts");
    const clientRef = registerClientReference(() => null, "app/Counter.tsx", "Counter");
    expect(clientRef.$$typeof).toBe(Symbol.for("react.client.reference"));
    expect(clientRef.$$id).toBe("app/Counter.tsx#Counter");

    const action = createServerReference(
      "action/save",
      async (id, args: readonly [string, number]) => ({
        id,
        name: args[0],
        count: args[1],
      }),
    );
    expect(action.$$typeof).toBe(Symbol.for("react.server.reference"));
    expect(action.$$id).toBe("action/save");
    await expect(action("item", 3)).resolves.toEqual({ id: "action/save", name: "item", count: 3 });

    const payload = encodeReply({ ok: true, count: 7 });
    expect(decodeReply<{ ok: boolean; count: number }>(payload)).toEqual({ ok: true, count: 7 });
  });

  it("flattens Children.map arrays and assigns deterministic keys in Children.toArray", async () => {
    const { Children, createElement, isValidElement } = await import("./index.ts");
    const mapped = Children.map(["a", "b"], (c, i) => [c, i]);
    expect(mapped).toEqual(["a", 0, "b", 1]);

    const arr = Children.toArray([
      createElement("span", null, "one"),
      createElement("span", { key: "k2" }, "two"),
    ]);
    expect(isValidElement(arr[0]) && arr[0].key).toBe(".0");
    expect(isValidElement(arr[1]) && arr[1].key).toBe(".$k2");
  });

  it("supports addTransitionType, cacheSignal/runWithCacheSignal, and ViewTransition exports", async () => {
    const {
      ViewTransition,
      addTransitionType,
      cacheSignal,
      getActiveTransitionTypes,
      runWithCacheSignal,
      startTransition,
      unstable_ViewTransition,
    } = await import("./index.ts");

    expect(ViewTransition).toBe(unstable_ViewTransition);
    expect(cacheSignal()).toBeNull();

    const controller = new AbortController();
    runWithCacheSignal(controller.signal, () => {
      expect(cacheSignal()).toBe(controller.signal);
    });
    expect(cacheSignal()).toBeNull();

    expect(getActiveTransitionTypes()).toEqual([]);
    startTransition(() => {
      addTransitionType("nav-forward");
      addTransitionType("nav-forward");
      expect(getActiveTransitionTypes()).toEqual(["nav-forward"]);
    });
    expect(getActiveTransitionTypes()).toEqual([]);
  });
});
