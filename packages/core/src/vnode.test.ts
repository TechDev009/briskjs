import {
  REACT_FRAGMENT_SYMBOL,
  REACT_TRANSITIONAL_ELEMENT_SYMBOL,
  VNodeFlag,
} from "@graftdom/shared";
import { describe, expect, it } from "vitest";
import { createVNode, isVerifiedVNode } from "./vnode.ts";

describe("createVNode", () => {
  it("creates monomorphic element VNodes with React transitional symbol", () => {
    const vnode = createVNode("button", { type: "submit" }, "btn-1");
    expect(vnode.$$typeof).toBe(REACT_TRANSITIONAL_ELEMENT_SYMBOL);
    expect(vnode.flags).toBe(VNodeFlag.Element);
    expect(vnode.key).toBe("btn-1");
    expect(vnode.ref).toBeNull();
    expect(Object.keys(vnode)).toEqual(["$$typeof", "flags", "type", "props", "key", "ref"]);
    expect(isVerifiedVNode(vnode)).toBe(true);
  });

  it("assigns distinct bitmask flags for function components and fragments", () => {
    const fnNode = createVNode(() => null, null);
    const fragNode = createVNode(REACT_FRAGMENT_SYMBOL, null);
    expect(fnNode.flags).toBe(VNodeFlag.FunctionComponent);
    expect(fragNode.flags).toBe(VNodeFlag.Fragment);
  });

  it("rejects forged plain JSON objects lacking the Symbol tag", () => {
    const forged = JSON.parse('{"type":"div","props":{},"key":null,"ref":null}');
    expect(isVerifiedVNode(forged)).toBe(false);
  });

  it("cooperatively processes chunked work via scheduleChunked and honors cancel", async () => {
    const { createMicrotaskScheduler, scheduleChunked } = await import("./scheduler.ts");
    const scheduler = createMicrotaskScheduler();
    const seen: number[] = [];
    let completed = false;
    scheduleChunked(scheduler, [1, 2, 3, 4, 5], (n) => seen.push(n), {
      chunkSize: 2,
      onComplete: () => {
        completed = true;
      },
    });
    scheduler.flushSync();
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    expect(completed).toBe(true);

    const canceledSeen: number[] = [];
    const task = scheduleChunked(scheduler, [10, 20, 30], (n) => canceledSeen.push(n), {
      chunkSize: 1,
    });
    task.cancel();
    scheduler.flushSync();
    expect(canceledSeen).toEqual([]);
  });
});
