// Runs the unit suite and React's own react-dom tests, and records every case for site/tests.html.
//   npm run typecheck && REACT_UPSTREAM_DIR=<react checkout> node scripts/collect-tests.mjs
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scratch = mkdtempSync(join(tmpdir(), "graftdom-tests-"));

/** Runs a suite that writes a JSON report. A failing test is a result here, not a crash. */
function report(command, args, file, env = {}) {
  spawnSync(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore" });
  return JSON.parse(readFileSync(file, "utf8"));
}

const unitFile = join(scratch, "unit.json");
const unit = report(
  "npx",
  ["vitest", "run", "--reporter=json", `--outputFile=${unitFile}`],
  unitFile,
).testResults.flatMap((file) =>
  file.assertionResults.map((test) => ({
    file: relative(ROOT, file.name),
    group: test.ancestorTitles.join(" > "),
    name: test.title,
    status: test.status === "passed" ? "pass" : test.status === "failed" ? "fail" : "skip",
    ...(test.status === "failed" ? { note: test.failureMessages[0]?.split("\n")[0] } : {}),
  })),
);

const upstreamFile = join(scratch, "upstream.json");
const upstream = report("node", ["scripts/conformance-upstream.mjs"], upstreamFile, {
  CONFORMANCE_JSON: upstreamFile,
  CONFORMANCE_WIDTH: "300",
}).flatMap((file) => file.cases.map((test) => ({ file: file.filename, ...test })));
rmSync(scratch, { recursive: true, force: true });

const suites = [
  { id: "upstream", label: "React's react-dom tests", cases: upstream },
  { id: "unit", label: "Graftdom's own tests", cases: unit },
];
const count = (cases, status) => cases.filter((c) => c.status === status).length;
// Top level, so the front page can import the totals without bundling every case.
const totals = Object.fromEntries(
  suites.map((s) => [
    s.id,
    { pass: count(s.cases, "pass"), fail: count(s.cases, "fail"), all: s.cases.length },
  ]),
);
writeFileSync(
  join(ROOT, "site/tests.json"),
  `${JSON.stringify({ date: new Date().toISOString().slice(0, 10), totals, suites })}\n`,
);
for (const { label, cases } of suites) {
  console.log(
    `${label}: ${count(cases, "pass")} pass, ${count(cases, "fail")} fail, ${count(cases, "skip")} skipped`,
  );
}
