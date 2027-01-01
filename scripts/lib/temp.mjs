import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Private and unpredictable: a guessable name in the shared temp directory can be planted first.
export const TEMP_DIR = mkdtempSync(join(tmpdir(), "briskjs-"));
process.on("exit", () => rmSync(TEMP_DIR, { recursive: true, force: true }));
