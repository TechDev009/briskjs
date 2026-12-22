import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NIFRA_ROOT = process.env["NIFRA_ROOT"] ?? resolve(ROOT, "../nifra");
const WEB_REACT_SRC = join(NIFRA_ROOT, "packages/web-react/src");

if (!existsSync(WEB_REACT_SRC)) {
  console.error(
    `nifra web-react source not found at ${WEB_REACT_SRC}. Set NIFRA_ROOT to your local nifra checkout.`,
  );
  process.exit(1);
}

const ENGINE_ALIAS = new Map([
  ["react/jsx-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react/jsx-dev-runtime", join(ROOT, "packages/core/src/jsx-runtime.ts")],
  ["react", join(ROOT, "packages/compat/src/index.ts")],
  ["react-dom/client", join(ROOT, "packages/dom/src/client.ts")],
  ["react-dom/server", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.edge", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom/server.browser", join(ROOT, "packages/dom/src/server.ts")],
  ["react-dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@reactant/shared", join(ROOT, "packages/shared/src/index.ts")],
  ["@reactant/security", join(ROOT, "packages/security/src/index.ts")],
  ["@reactant/core", join(ROOT, "packages/core/src/index.ts")],
  ["@reactant/dom", join(ROOT, "packages/dom/src/index.ts")],
  ["@reactant/compat", join(ROOT, "packages/compat/src/index.ts")],
]);

const engineAliasPlugin = {
  name: "engine-react-alias",
  setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => {
      const target = ENGINE_ALIAS.get(args.path);
      if (target) return { path: target };
      // Keep non-React workspace/peer packages external during shadow bundle check
      if (args.path.startsWith("@nifrajs/")) {
        return { path: args.path, external: true };
      }
      return null;
    });
  },
};

const MODULES = [
  "index.ts",
  "client.ts",
  "router.ts",
  "query.ts",
  "keep-alive.ts",
  "ppr.ts",
  "await.ts",
  "error.ts",
  "fetcher.ts",
  "fn.ts",
  "i18n.ts",
  "island.ts",
  "image.ts",
  "content.ts",
  "compose.ts",
  "memo-chain.ts",
  "page-visibility.ts",
  "route-slot.ts",
  "slot.ts",
  "react-dom-server.ts",
];

const results = [];
let failed = 0;

for (const mod of MODULES) {
  const entry = join(WEB_REACT_SRC, mod);
  const platform = mod === "react-dom-server.ts" || mod === "index.ts" ? "node" : "browser";
  try {
    const out = await build({
      entryPoints: [entry],
      bundle: true,
      format: "esm",
      platform,
      target: "es2022",
      write: false,
      logLevel: "silent",
      plugins: [engineAliasPlugin],
    });
    const bytes = out.outputFiles[0]?.contents.byteLength ?? 0;
    const warnings = out.warnings.length;
    results.push({
      Module: mod,
      Platform: platform,
      Bytes: bytes,
      Warnings: warnings,
      Status: "PASS",
    });
  } catch (err) {
    failed += 1;
    const msg =
      err && typeof err === "object" && "errors" in err && Array.isArray(err.errors)
        ? err.errors.map((e) => e.text).join(" | ")
        : String(err);
    results.push({ Module: mod, Platform: platform, Bytes: 0, Warnings: 0, Status: "FAIL" });
    console.error(`\n[FAIL] ${mod}: ${msg}`);
  }
}

console.log(
  "\n=== Read-Only Shadow Bundle Check: @nifrajs/web-react (unmodified) on @reactant ===",
);
console.table(results);
console.log(
  `${results.length - failed}/${results.length} modules bundled cleanly against @reactant.`,
);

if (failed > 0) {
  process.exit(1);
}
