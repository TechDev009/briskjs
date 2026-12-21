import { describe, expect, it } from "vitest";
import { type DomBehaviorSnapshot, compareSnapshots } from "./runner.ts";

describe("dual-run compareSnapshots", () => {
  const base: DomBehaviorSnapshot = {
    html: '<div role="dialog" id="modal">OK</div>',
    activeElementId: "modal",
    ariaAttributes: { "aria-modal": "true", "aria-expanded": "true" },
    eventLog: ["pointerdown:portal", "click:dialog"],
  };

  it("reports matched when React and engine snapshots are identical", () => {
    const report = compareSnapshots("radix-dialog-open", base, { ...base });
    expect(report.matched).toBe(true);
    expect(report.mismatches).toHaveLength(0);
  });

  it("reports exact field mismatches on focus or event-order divergence", () => {
    const report = compareSnapshots("radix-dialog-open", base, {
      ...base,
      activeElementId: null,
      eventLog: ["click:dialog", "pointerdown:portal"],
    });
    expect(report.matched).toBe(false);
    expect(report.mismatches.map((m) => m.field)).toEqual(["activeElementId", "eventLog"]);
  });
});
