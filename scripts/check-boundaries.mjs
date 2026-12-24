import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGES_DIR = join(ROOT, "packages");

/**
 * Strict acyclic package DAG.
 * Any workspace import not listed here fails CI immediately.
 */
const ALLOWED_PACKAGE_DEPS = {
  shared: [],
  security: ["@graftdom/shared"],
  core: ["@graftdom/shared", "@graftdom/security"],
  dom: ["@graftdom/shared", "@graftdom/security", "@graftdom/core"],
  compat: ["@graftdom/shared", "@graftdom/security", "@graftdom/core"],
  compiler: ["@graftdom/shared", "@graftdom/core"],
};

const FORBIDDEN_ESCAPE_PATTERNS = [
  { regex: /@ts-ignore\b/, label: "@ts-ignore" },
  { regex: /@ts-expect-error\b/, label: "@ts-expect-error" },
  { regex: /\bas\s+unknown\s+as\b/, label: "as unknown as" },
];

const IMPORT_RE =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

function walkTsFiles(dir, results = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkTsFiles(full, results);
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

function extractImports(source) {
  const specs = [];
  for (const match of source.matchAll(IMPORT_RE)) {
    const spec = match[1] ?? match[2];
    if (spec) specs.push(spec);
  }
  return specs;
}

function resolveLocalFile(fromFile, spec) {
  if (!spec.startsWith(".")) return null;
  const base = resolve(dirname(fromFile), spec);
  const candidates = [
    base,
    base.replace(/\.js$/, ".ts"),
    base.replace(/\.js$/, ".tsx"),
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
  ];
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // candidate does not exist
    }
  }
  return null;
}

const errors = [];
const graph = new Map();

for (const pkgName of Object.keys(ALLOWED_PACKAGE_DEPS)) {
  const pkgSrcDir = join(PACKAGES_DIR, pkgName, "src");
  const files = walkTsFiles(pkgSrcDir);
  const allowedDeps = new Set(ALLOWED_PACKAGE_DEPS[pkgName]);

  for (const file of files) {
    const relPath = relative(ROOT, file);
    const source = readFileSync(file, "utf8");
    const isUnsafeBoundary = file.endsWith("/unsafe.ts");

    if (!isUnsafeBoundary) {
      for (const { regex, label } of FORBIDDEN_ESCAPE_PATTERNS) {
        if (regex.test(source)) {
          errors.push(`[escape-hatch] ${relPath} uses forbidden "${label}" outside unsafe.ts`);
        }
      }
    }

    const edges = [];
    for (const spec of extractImports(source)) {
      if (spec.startsWith("@graftdom/")) {
        const targetPkg = spec.split("/").slice(0, 2).join("/");
        if (!allowedDeps.has(targetPkg)) {
          errors.push(
            `[dag-violation] ${relPath} imports "${targetPkg}", which is disallowed for @graftdom/${pkgName}`,
          );
        }
      } else if (spec.startsWith(".")) {
        const resolved = resolveLocalFile(file, spec);
        if (resolved) edges.push(resolved);
      }
    }
    graph.set(file, edges);
  }
}

// Detect intra-package circular imports via 3-color DFS
const state = new Map(); // 0 = unvisited, 1 = visiting, 2 = done
const stack = [];

function dfs(node) {
  state.set(node, 1);
  stack.push(node);
  for (const next of graph.get(node) ?? []) {
    const nextState = state.get(next) ?? 0;
    if (nextState === 1) {
      const cycleStart = stack.indexOf(next);
      const cycle = [...stack.slice(cycleStart), next].map((p) => relative(ROOT, p)).join(" -> ");
      errors.push(`[circular-import] ${cycle}`);
    } else if (nextState === 0 && graph.has(next)) {
      dfs(next);
    }
  }
  stack.pop();
  state.set(node, 2);
}

for (const node of graph.keys()) {
  if ((state.get(node) ?? 0) === 0) dfs(node);
}

if (errors.length > 0) {
  console.error(`Boundary checks failed:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
}

console.log(`Boundary checks passed (${graph.size} source files, 0 DAG violations, 0 cycles).`);
