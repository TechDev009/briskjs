import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { join } from "node:path";

const NEXT_DIR = process.env["REACTANT_NEXT_DIR"] ?? "/tmp/reactant-next-e2e";
const PW_DIR = process.env["REACTANT_PW_DIR"] ?? "/tmp/reactant-playwright";
const PORT_ENV = process.env["PORT"];

function loadPlaywright() {
  const pkgPath = join(PW_DIR, "package.json");
  if (!existsSync(pkgPath) || !existsSync(join(PW_DIR, "node_modules/playwright"))) {
    console.error(
      `Playwright not found at ${PW_DIR}. Install it in isolation first:\n` +
        `  mkdir -p ${PW_DIR} && cd ${PW_DIR} && npm init -y && npm install playwright && npx playwright install chromium`,
    );
    process.exit(1);
  }
  const req = createRequire(pkgPath);
  return req("playwright");
}

function getFreePort() {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.unref();
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (addr && typeof addr === "object") {
        const port = addr.port;
        srv.close(() => res(port));
      } else {
        srv.close(() => rej(new Error("Could not allocate free port")));
      }
    });
  });
}

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // Server not ready yet.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for Next.js server at ${url}`);
}

if (!existsSync(join(NEXT_DIR, ".next"))) {
  console.error(
    `Next.js build not found at ${NEXT_DIR}/.next. Run Tier 2.5 first:\n  node scripts/tier2-nextjs-e2e.mjs`,
  );
  process.exit(1);
}

const { chromium } = loadPlaywright();
const port = PORT_ENV ? Number(PORT_ENV) : await getFreePort();
const host = "127.0.0.1";
const baseUrl = `http://${host}:${port}`;

const server = spawn(
  join(NEXT_DIR, "node_modules/.bin/next"),
  ["start", "-H", host, "-p", String(port)],
  {
    cwd: NEXT_DIR,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
  },
);

let serverStderr = "";
server.stderr.on("data", (chunk) => {
  serverStderr += chunk.toString();
});

const checks = [];
const pageErrors = [];
const consoleErrors = [];
let browser;

try {
  await waitForServer(baseUrl);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.addInitScript(() => {
    window.addEventListener("error", (ev) => {
      console.error(
        "[WIN_ERROR]",
        ev.message,
        ev.filename,
        ev.lineno,
        ev.colno,
        ev.error && (ev.error.stack || String(ev.error)),
      );
    });
    window.addEventListener("unhandledrejection", (ev) => {
      const r = ev.reason;
      console.error(
        "[UNHANDLED_REJECTION]",
        typeof r,
        r && typeof r === "object" ? Object.keys(r).join(",") : "",
        r?.stack ? r.stack : String(r),
      );
    });
  });

  page.on("pageerror", (err) => pageErrors.push(err?.stack ? String(err.stack) : String(err)));
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  // 1. Initial SSR + hydration on /
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  const heading = await page.locator("h1").textContent();
  checks.push({
    Check: "SSR + hydration (h1 on /)",
    Pass: heading?.includes("Reactant + Next.js App Router") ?? false,
    Detail: heading ?? "",
  });

  // Check initial interactive readout after mount effect runs
  await page.waitForTimeout(100);
  const initialCounts = (await page.locator("#counts").textContent()) ?? "";
  checks.push({
    Check: "useEffect mount ran after hydration",
    Pass: /effects=[1-9]/.test(initialCounts),
    Detail: initialCounts.trim(),
  });

  // 2. startTransition + useOptimistic + setState
  await page.locator("#inc-btn").click();
  await page.waitForFunction(
    () => (document.querySelector("#counts")?.textContent ?? "").includes("count=1 opt=1"),
    undefined,
    { timeout: 5000 },
  );
  const afterInc = (await page.locator("#counts").textContent()) ?? "";
  checks.push({
    Check: "startTransition + useOptimistic increment",
    Pass: afterInc.includes("count=1 opt=1"),
    Detail: afterInc.trim(),
  });

  // 3. useActionState async action
  await page.locator("#act-btn").click();
  await page.waitForFunction(
    () => (document.querySelector("#counts")?.textContent ?? "").includes("action=1"),
    undefined,
    { timeout: 5000 },
  );
  const afterAct = (await page.locator("#counts").textContent()) ?? "";
  checks.push({
    Check: "useActionState async dispatch",
    Pass: afterAct.includes("action=1"),
    Detail: afterAct.trim(),
  });

  // 4. addTransitionType + <ViewTransition> + <Activity> toggle
  const vtStyle = await page
    .locator('[style*="view-transition-name"]')
    .first()
    .getAttribute("style");
  await page.locator("#tab-btn").click();
  await page.waitForFunction(
    () => {
      const panelB = document.querySelector("#panel-b");
      const panelA = document.querySelector("#panel-a");
      return (
        panelB !== null &&
        panelB.offsetParent !== null &&
        (panelA === null || panelA.offsetParent === null)
      );
    },
    undefined,
    { timeout: 5000 },
  );
  const afterTab = (await page.locator("#counts").textContent()) ?? "";
  checks.push({
    Check: "<ViewTransition> + <Activity> switch + addTransitionType",
    Pass: (vtStyle?.includes("demo-panel") ?? false) && /effects=[2-9]/.test(afterTab),
    Detail: `vt=${vtStyle ?? "none"} | ${afterTab.trim()}`,
  });

  // 5. Client-side App Router navigation to /dashboard (cache())
  await page.locator('a[href="/dashboard"]').click();
  await page.waitForURL("**/dashboard", { timeout: 5000 });
  const dashHeading = (await page.locator("h2").textContent()) ?? "";
  checks.push({
    Check: "App Router client nav to /dashboard (cache())",
    Pass: dashHeading.includes("Dashboard loaded via Next.js App Router"),
    Detail: dashHeading,
  });

  // 6. Navigate back home
  await page.locator('a[href="/"]').click();
  await page.waitForURL(`${baseUrl}/`, { timeout: 5000 });
  const backHeading = (await page.locator("h1").textContent()) ?? "";
  checks.push({
    Check: "App Router client nav back to /",
    Pass: backHeading.includes("Reactant + Next.js App Router"),
    Detail: backHeading,
  });
} catch (err) {
  checks.push({
    Check: "Runner exception",
    Pass: false,
    Detail: String(err instanceof Error ? err.message : err),
  });
} finally {
  if (browser) await browser.close();
  server.kill("SIGTERM");
}

console.log("\n=== Tier 2.5 Live Next.js 16.5.3 + @reactant Chromium Smoke Test ===");
console.table(checks);

const failedChecks = checks.filter((c) => !c.Pass).length;
if (pageErrors.length > 0) console.error("\n[PAGE ERRORS]", pageErrors);
if (consoleErrors.length > 0) console.error("\n[CONSOLE ERRORS]", consoleErrors);
if (serverStderr.trim()) console.error("\n[NEXT SERVER STDERR]", serverStderr.trim());

console.log(
  `${checks.length - failedChecks}/${checks.length} live checks passed (${pageErrors.length} page errors, ${consoleErrors.length} console errors).`,
);
process.exit(failedChecks > 0 || pageErrors.length > 0 ? 1 : 0);
