// @vitest-environment happy-dom
import { Profiler } from "@graftdom/compat";
import { createElement } from "@graftdom/core";
import { createRoot } from "@graftdom/dom/client";
import { describe, expect, it } from "vitest";

describe("Profiler commit-phase integration", () => {
  it("reports mount and update phases from commit-phase timing", () => {
    const phases: string[] = [];
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    root.render(
      createElement(
        Profiler,
        {
          id: "test-prof",
          onRender: (_id: string, phase: string) => phases.push(phase),
        },
        createElement("em", null, "1"),
      ),
    );
    expect(phases).toEqual(["mount"]);

    root.render(
      createElement(
        Profiler,
        {
          id: "test-prof",
          onRender: (_id: string, phase: string) => phases.push(phase),
        },
        createElement("em", null, "2"),
      ),
    );
    expect(phases).toEqual(["mount", "update"]);
    root.unmount();
  });
});
