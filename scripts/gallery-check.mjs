// Drives every gallery demo on React 19 and on Graftdom with the same real input, then compares
// DOM, document title, page errors and pixels. Writes site/gallery/results.json.
//   GRAFTDOM_PW_DIR=<playwright install> node scripts/gallery-check.mjs [library ...]
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { loadavg } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CATEGORIES, buildGallery } from "../site/gallery/build.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "docs/gallery");
const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";
const pw = createRequire(join(process.env["GRAFTDOM_PW_DIR"] ?? ROOT, "package.json"))(
  "playwright",
);

await buildGallery(OUT, BASELINE);

const TYPES = { ".html": "text/html", ".js": "text/javascript" };
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  try {
    const body = readFileSync(join(OUT, path));
    res.writeHead(200, { "content-type": TYPES[path.slice(path.lastIndexOf("."))] ?? "" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const base = `http://127.0.0.1:${server.address().port}/frame.html`;

/** The page as text: ids renumbered by position, since React and Graftdom spell `useId` apart. */
function snapshot() {
  const ids = new Map();
  for (const el of document.body.querySelectorAll("[id]")) {
    if (el.id !== "root" && !ids.has(el.id)) ids.set(el.id, `#${ids.size}`);
  }
  const known = [...ids.keys()].sort((a, b) => b.length - a.length);
  const plain = (value) => {
    let out = value;
    for (const id of known) if (id.length > 2) out = out.replaceAll(id, ids.get(id));
    // useId: React's `_r_0_`, Graftdom's `:c0:`.
    return out.replace(/(_r_[0-9a-z]+_|«r[0-9a-z]+»|:[a-z][0-9a-z]*:)/gi, "#?");
  };
  const lines = [`title: ${document.title}`];
  // Adjacent text is joined here, not with `normalize()`: that would detach nodes a runtime
  // still holds and turn later updates into false differences.
  const walk = (node, depth) => {
    const pad = "  ".repeat(depth);
    if (node.nodeType === 3) return;
    if (node.nodeType !== 1 || node.tagName === "SCRIPT") return;
    const attrs = [...node.attributes]
      .map((a) => `${a.name}=${plain(a.value)}`)
      .sort()
      .join(" ");
    const field = /^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName)
      ? ` value:${node.value} checked:${node.checked === true}`
      : "";
    // An SVG tag created as HTML looks identical here and never paints, so the namespace counts.
    const ns = node.namespaceURI.split("/").pop();
    lines.push(
      `${pad}<${node.tagName.toLowerCase()} ${attrs}>${field}${ns === "xhtml" ? "" : ` ${ns}`}`,
    );
    let text = "";
    const flush = () => {
      if (text.trim()) lines.push(`${pad}  "${plain(text)}"`);
      text = "";
    };
    for (const child of node.childNodes) {
      if (child.nodeType === 3) text += child.data;
      else if (child.nodeType === 1) {
        flush();
        walk(child, depth + 1);
      }
    }
    flush();
  };
  walk(document.body, 0);
  return lines.join("\n");
}

async function act(page, [kind, target, text]) {
  const options = { timeout: 2000 };
  if (kind === "press") await page.keyboard.press(target);
  else if (kind === "click") await page.click(target, options);
  else if (kind === "rightclick") await page.click(target, { ...options, button: "right" });
  else if (kind === "hover") await page.hover(target, options);
  else if (kind === "focus") await page.focus(target, options);
  else await page.locator(target).pressSequentially(text, { ...options, delay: 15 });
}

async function drive(context, impl, category, lib) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  let dom = "";
  let shot = Buffer.alloc(0);
  try {
    await page.goto(`${base}?impl=${impl}&c=${category}&d=${encodeURIComponent(lib)}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 10_000 });
    await page.waitForTimeout(400);
    const first = await page.evaluate(snapshot);
    for (const step of await page.evaluate(() => window.__steps ?? [])) {
      await act(page, step);
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(500);
    dom = `${first}\n--- after input\n${await page.evaluate(snapshot)}`;
    shot = await page.screenshot({ animations: "disabled", caret: "hide" });
    errors.push(...(await page.evaluate(() => window.__errors)));
  } catch (error) {
    errors.push(String(error.message).split("\n")[0]);
  }
  await page.close();
  return { dom, shot, errors: [...new Set(errors)] };
}

function firstDifference(a, b) {
  const left = a.split("\n");
  const right = b.split("\n");
  const at = left.findIndex((line, i) => line !== right[i]);
  const i = at === -1 ? left.length : at;
  return `React: ${(left[i] ?? "(nothing)").trim().slice(0, 160)}\nGraftdom: ${(right[i] ?? "(nothing)").trim().slice(0, 160)}`;
}

function compare(react, ours) {
  if (react.errors.length > 0) return { status: "react-error", detail: react.errors[0] };
  if (ours.errors.length > 0) return { status: "error", detail: ours.errors[0].slice(0, 300) };
  if (react.dom !== ours.dom)
    return { status: "dom", detail: firstDifference(react.dom, ours.dom) };
  if (!react.shot.equals(ours.shot)) return { status: "pixels", detail: "Same DOM, pixels differ" };
  return { status: "same" };
}

const only = process.argv.slice(2);
const report = { date: new Date().toISOString().slice(0, 10), browsers: {}, results: [] };
const rows = new Map();
for (const engine of ["chromium", "firefox"]) {
  const browser = await pw[engine].launch();
  report.browsers[engine] = browser.version();
  const context = await browser.newContext({
    viewport: { width: 420, height: 300 },
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
  });
  await context.addInitScript(() => {
    let seed = 1;
    Math.random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
  });
  const lister = await context.newPage();
  await lister.goto(`${base}?impl=react&c=radix&d=none`);
  for (const category of CATEGORIES) {
    const libs = await lister.evaluate(
      (c) => import(`./react/${c}.js`).then((m) => m.demos.map((d) => d.lib)),
      category,
    );
    for (const lib of libs) {
      if (only.length > 0 && !only.includes(lib)) continue;
      const react = await drive(context, "react", category, lib);
      const ours = await drive(context, "graftdom", category, lib);
      let row = rows.get(lib);
      if (!row) {
        const manifest = join(ROOT, "node_modules", lib, "package.json");
        row = { lib, category, version: JSON.parse(readFileSync(manifest, "utf8")).version };
        rows.set(lib, row);
      }
      row[engine] = compare(react, ours);
      if (row[engine].status !== "same") {
        console.log(`${engine} ${lib}: ${row[engine].status}\n${row[engine].detail}\n`);
      }
    }
  }
  await browser.close();
}
server.close();

report.results = [...rows.values()];
for (const engine of ["chromium", "firefox"]) {
  const tally = {};
  for (const row of report.results) {
    tally[row[engine].status] = (tally[row[engine].status] ?? 0) + 1;
  }
  console.log(engine, report.results.length, "libraries", JSON.stringify(tally));
}
console.log("load", loadavg()[0].toFixed(0));
if (only.length === 0) {
  writeFileSync(join(ROOT, "site/gallery/results.json"), `${JSON.stringify(report, null, 1)}\n`);
}
