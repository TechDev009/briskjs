/**
 * Drives the same app with real mouse and keyboard input, once on stock React and once on this
 * engine, and compares which handlers ran. Synthetic `dispatchEvent` cannot show this: only a
 * browser sends the whole native sequence (`pointerover` and `pointerenter`, `beforeinput`
 * and `textInput`, ...). Needs `REACT_BASELINE_DIR` (default /tmp/react-bench-baseline).
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { withPage } from "./lib/chromium.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = process.env["REACT_BASELINE_DIR"] ?? "/tmp/react-bench-baseline";

if (!existsSync(join(BASELINE, "node_modules/react-dom"))) {
  console.log(`Skipped: no stock React at ${BASELINE}.`);
  process.exit(0);
}

const APP = `
import * as React from "react";
import { createRoot } from "react-dom/client";
import { createPortal, flushSync } from "react-dom";
const h = React.createElement;
const log = [];
window.__log = log;

const NAMES = [
  "PointerEnter", "PointerLeave", "PointerOver", "PointerOut", "PointerDown", "PointerUp",
  "MouseEnter", "MouseLeave", "MouseOver", "MouseOut", "MouseDown", "MouseUp",
  "Click", "DoubleClick", "ContextMenu", "Focus", "Blur", "KeyDown", "KeyUp",
  "BeforeInput", "Input", "Change", "Select", "Submit", "Reset",
];
const listen = (id) =>
  Object.fromEntries(
    NAMES.map((name) => [
      "on" + name,
      (event) => {
        if (name === "Submit") event.preventDefault();
        log.push(name + "@" + id + (event.target.id ? " from " + event.target.id : ""));
      },
    ]),
  );
const box = (id, x, y, width, height) => ({
  id,
  style: { position: "absolute", left: x, top: y, width, height, margin: 0, padding: 0 },
});

function App() {
  const [text, setText] = React.useState("");
  return h("div", null,
    h("div", { ...box("outer", 0, 0, 200, 100), ...listen("outer") },
      h("button", { ...box("inner", 20, 20, 60, 30), ...listen("inner") }, "a"),
      h("button", { ...box("sibling", 100, 20, 60, 30), ...listen("sibling") }, "b"),
    ),
    h("form", { ...box("form", 0, 120, 400, 100), ...listen("form") },
      h("input", {
        ...box("field", 10, 10, 150, 30), ...listen("field"),
        value: text, onChange: (e) => { log.push("Change@field=" + e.target.value); setText(e.target.value); },
      }),
      h("input", { ...box("check", 180, 10, 20, 20), ...listen("check"), type: "checkbox" }),
      h("textarea", { ...box("area", 220, 10, 100, 40), ...listen("area") }),
    ),
    h("div", { ...box("host", 0, 240, 100, 40), ...listen("host") },
      createPortal(h("button", { ...box("portal", 200, 240, 60, 30), ...listen("portal") }, "p"), document.body),
    ),
  );
}
const root = createRoot(document.getElementById("root"));
flushSync(() => root.render(h(App)));
`;

const move = (x, y) => [
  { method: "Input.dispatchMouseEvent", params: { type: "mouseMoved", x, y } },
];
const press = (x, y, button = "left", clickCount = 1) =>
  ["mousePressed", "mouseReleased"].map((type) => ({
    method: "Input.dispatchMouseEvent",
    params: { type, x, y, button, clickCount },
  }));
const key = (name, code, keyCode, text, modifiers = 0) => [
  {
    method: "Input.dispatchKeyEvent",
    params: {
      type: text ? "keyDown" : "rawKeyDown",
      key: name,
      code,
      windowsVirtualKeyCode: keyCode,
      modifiers,
      ...(text ? { text } : {}),
    },
  },
  {
    method: "Input.dispatchKeyEvent",
    params: { type: "keyUp", key: name, code, windowsVirtualKeyCode: keyCode, modifiers },
  },
];

const STEPS = [
  ["hover into a child from outside", move(50, 35)],
  ["move to its parent", move(90, 80)],
  ["move to a sibling", move(130, 35)],
  ["leave everything", move(380, 90)],
  ["click a button", press(50, 35)],
  ["double click", [...press(130, 35, "left", 1), ...press(130, 35, "left", 2)]],
  ["right click", press(50, 35, "right")],
  ["focus the text field", press(80, 145)],
  ["type a letter", key("a", "KeyA", 65, "a")],
  ["type another", key("b", "KeyB", 66, "b")],
  ["move the caret", key("ArrowLeft", "ArrowLeft", 37)],
  ["extend the selection", key("ArrowLeft", "ArrowLeft", 37, undefined, 8)],
  ["delete", key("Backspace", "Backspace", 8)],
  ["submit with Enter", key("Enter", "Enter", 13, "\r")],
  ["tick a checkbox", press(190, 135)],
  ["type in a textarea", [...press(260, 145), ...key("c", "KeyC", 67, "c")]],
  ["hover a portal", move(230, 255)],
  ["leave the portal", move(380, 90)],
];

async function bundle(alias, nodePaths) {
  const result = await build({
    stdin: { contents: APP, resolveDir: ROOT, loader: "js" },
    bundle: true,
    format: "iife",
    platform: "browser",
    write: false,
    nodePaths,
    alias,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "silent",
  });
  return result.outputFiles[0].text;
}

const source = (name) => join(ROOT, `packages/${name}/src/index.ts`);
const engine = await bundle(
  {
    react: source("compat"),
    "react-dom/client": join(ROOT, "packages/dom/src/client.ts"),
    "react-dom": source("dom"),
    "@graftdom/shared": source("shared"),
    "@graftdom/security": source("security"),
    "@graftdom/core": source("core"),
    "@graftdom/dom": source("dom"),
  },
  [],
);
const stock = await bundle({}, [join(BASELINE, "node_modules")]);

async function play(page, script) {
  await page.send("Page.enable", {});
  await page.send("Page.navigate", { url: "about:blank" });
  await page.evaluate(
    `document.body.innerHTML = '<div id="root"></div>'; document.body.style.margin = 0;`,
  );
  await page.evaluate(script);
  const steps = [];
  for (const [name, inputs] of STEPS) {
    await page.evaluate("window.__log.length = 0");
    for (const input of inputs) await page.send(input.method, input.params);
    await page.evaluate("new Promise((done) => setTimeout(done, 30))");
    steps.push([name, await page.evaluate("window.__log.slice()")]);
  }
  return steps;
}

/**
 * Two differences are accepted. React repeats enter handlers when a portal container is
 * `document.body`. And it reports a checkbox's `onChange` from the click, ahead of `onInput`.
 */
function normalize(step, entries) {
  // The extra pair comes first, so the later one is kept.
  const once = entries.filter(
    (entry, index) => !entry.includes("Enter@") || entries.lastIndexOf(entry) === index,
  );
  return step === "tick a checkbox" ? [...once].sort() : once;
}

const expected = await withPage((page) => play(page, stock));
const actual = await withPage((page) => play(page, engine));

let failures = 0;
let handled = 0;
for (const [index, [name, react]] of expected.entries()) {
  const comparable = (entries) => normalize(name, entries);
  const ours = actual[index][1];
  handled += react.length;
  if (JSON.stringify(comparable(react)) === JSON.stringify(comparable(ours))) continue;
  failures += 1;
  console.log(`\nDIFF: ${name}\n  react : ${react.join(", ")}\n  engine: ${ours.join(", ")}`);
}
console.log(
  `\n${STEPS.length - failures}/${STEPS.length} input steps match stock React (${handled} handler calls).`,
);
process.exit(failures > 0 || handled === 0 ? 1 : 0);
