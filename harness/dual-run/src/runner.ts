export interface DomBehaviorSnapshot {
  readonly html: string;
  readonly activeElementId: string | null;
  readonly ariaAttributes: Readonly<Record<string, string>>;
  readonly eventLog: readonly string[];
}

export interface DualRunMismatch {
  readonly field: keyof DomBehaviorSnapshot;
  readonly reactValue: unknown;
  readonly engineValue: unknown;
}

export interface DualRunReport {
  readonly caseName: string;
  readonly matched: boolean;
  readonly mismatches: readonly DualRunMismatch[];
}

export interface DualRunAdapter {
  readonly name: string;
  runCase(caseName: string): Promise<DomBehaviorSnapshot>;
}

function recordsEqual(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || a[key] !== b[key]) return false;
  }
  return true;
}

function arraysEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function compareSnapshots(
  caseName: string,
  reactSnap: DomBehaviorSnapshot,
  engineSnap: DomBehaviorSnapshot,
): DualRunReport {
  const mismatches: DualRunMismatch[] = [];

  if (reactSnap.html !== engineSnap.html) {
    mismatches.push({ field: "html", reactValue: reactSnap.html, engineValue: engineSnap.html });
  }
  if (reactSnap.activeElementId !== engineSnap.activeElementId) {
    mismatches.push({
      field: "activeElementId",
      reactValue: reactSnap.activeElementId,
      engineValue: engineSnap.activeElementId,
    });
  }
  if (!recordsEqual(reactSnap.ariaAttributes, engineSnap.ariaAttributes)) {
    mismatches.push({
      field: "ariaAttributes",
      reactValue: reactSnap.ariaAttributes,
      engineValue: engineSnap.ariaAttributes,
    });
  }
  if (!arraysEqual(reactSnap.eventLog, engineSnap.eventLog)) {
    mismatches.push({
      field: "eventLog",
      reactValue: reactSnap.eventLog,
      engineValue: engineSnap.eventLog,
    });
  }

  return {
    caseName,
    matched: mismatches.length === 0,
    mismatches,
  };
}
