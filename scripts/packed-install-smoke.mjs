/**
 * Packs every package the way `npm publish` would, unpacks the tarballs into an empty app
 * outside the repo (so nothing resolves by hoisting), then type-checks, builds and runs it.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGES = ["shared", "security", "core", "dom", "compat", "compiler"];
const work = mkdtempSync(join(tmpdir(), "graftdom-pack-"));
const app = join(work, "app");
const run = (command, args, cwd) =>
  execFileSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

const APP_TSX = `
import { useState, createElement } from "@graftdom/core";
import * as React from "@graftdom/compat";
import { createRoot, flushSync } from "@graftdom/dom/client";
import { renderToString } from "@graftdom/dom/server";
import { createSecuritySink } from "@graftdom/security";

let bump: () => void = () => {};
function Counter({ start }: { start: number }) {
  const [n, setN] = useState(start);
  bump = () => setN((value: number) => value + 1);
  return <button className="c" onClick={(e: MouseEvent) => e.preventDefault()}>count {String(n)}</button>;
}

function blocksScriptUrl(): boolean {
  try {
    createSecuritySink().sanitizeUrl("javascript:alert(1)", "href");
    return false;
  } catch {
    return true;
  }
}

export function run(host: Element) {
  const html = renderToString(<Counter start={1} />);
  const root = createRoot(host);
  flushSync(() => root.render(<Counter start={1} />));
  flushSync(bump);
  const client = host.innerHTML;
  root.unmount();
  return {
    html,
    client,
    blocked: blocksScriptUrl(),
    compat: typeof React.createElement === "function" && typeof createElement === "function",
  };
}
`;

try {
  run(join(ROOT, "node_modules/.bin/tsc"), ["-b", "tsconfig.json", "--force"], ROOT);
  mkdirSync(app);
  for (const name of PACKAGES) {
    const [{ filename, files }] = JSON.parse(
      run("npm", ["pack", "--json", "--pack-destination", work], join(ROOT, "packages", name)),
    );
    const paths = files.map((file) => file.path);
    assert.ok(paths.includes("LICENSE"), `${name}: tarball has no LICENSE`);
    assert.deepEqual(
      paths.filter((path) => /\.test\.|^src\//.test(path)),
      [],
      `${name}: tarball ships tests or sources`,
    );
    const manifest = JSON.parse(readFileSync(join(ROOT, "packages", name, "package.json"), "utf8"));
    for (const [dependency, range] of Object.entries(manifest.dependencies ?? {})) {
      assert.notEqual(range, "*", `${name}: unpinned dependency ${dependency}`);
    }
    assert.ok(filename.endsWith(".tgz"));
  }

  writeFileSync(
    join(app, "package.json"),
    '{ "name": "smoke", "private": true, "type": "module" }',
  );
  for (const name of PACKAGES) {
    const target = join(app, "node_modules/@graftdom", name);
    mkdirSync(target, { recursive: true });
    const tarball = join(work, `graftdom-${name}-0.0.1.tgz`);
    run("tar", ["-xzf", tarball, "-C", target, "--strip-components=1"], work);
  }
  // Third-party dependencies are copied from the repo's install, so no network is needed.
  // Only what the manifests declare gets copied, so a missing declaration still fails.
  const pending = PACKAGES.map((name) => join(app, "node_modules/@graftdom", name));
  while (pending.length > 0) {
    const manifest = JSON.parse(readFileSync(join(pending.pop(), "package.json"), "utf8"));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
      const target = join(app, "node_modules", dependency);
      if (existsSync(target)) continue;
      cpSync(join(ROOT, "node_modules", dependency), target, { recursive: true });
      pending.push(target);
    }
  }

  writeFileSync(join(app, "app.tsx"), APP_TSX);
  writeFileSync(
    join(app, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "es2022",
        module: "nodenext",
        strict: true,
        jsx: "react-jsx",
        jsxImportSource: "@graftdom/core",
        lib: ["es2022", "dom"],
        types: [],
        outDir: "out",
      },
      files: ["app.tsx"],
    }),
  );
  run(join(ROOT, "node_modules/.bin/tsc"), ["-p", "tsconfig.json"], app);

  writeFileSync(
    join(app, "compile.mjs"),
    `import { compileAllFastPaths } from "@graftdom/compiler";
const source = "export function A() { return <p>{String(1)}</p>; }";
const out = compileAllFastPaths(source, { filename: "a.jsx", dev: false, optimizeNodeModules: false });
if (out.blocks.length !== 1) throw new Error("compiler did nothing");`,
  );
  run("node", ["compile.mjs"], app);

  const { Window } = createRequire(join(ROOT, "package.json"))("happy-dom");
  writeFileSync(join(app, "main.mjs"), 'export { run } from "./out/app.js";');
  const { build } = createRequire(join(ROOT, "package.json"))("esbuild");
  const bundle = await build({
    entryPoints: [join(app, "main.mjs")],
    bundle: true,
    format: "iife",
    globalName: "App",
    platform: "browser",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const window = new Window();
  for (const key of ["window", "document", "Node", "Element", "HTMLElement", "Event"]) {
    globalThis[key] = key === "window" ? window : window[key];
  }
  const result = new Function(`${bundle.outputFiles[0].text}\nreturn App;`)().run(
    window.document.createElement("div"),
  );
  await window.happyDOM.close();

  assert.equal(result.html, '<button class="c">count <!-- -->1</button>');
  assert.equal(result.client.replace(/<!--.*?-->/g, ""), '<button class="c">count 2</button>');
  assert.ok(result.blocked, "sanitizeUrl let a script URL through");
  assert.equal(result.compat, true);
  console.log("Packed install OK: 6 tarballs installed, type-checked, compiled, built and run.");
} catch (error) {
  console.error(error.stdout ?? "", error.stderr ?? "");
  throw error;
} finally {
  rmSync(work, { recursive: true, force: true });
}
