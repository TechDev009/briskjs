# Reactant

**A fast, smaller, security-hardened drop-in replacement for React 18 & 19.**

Swap your bundler aliases — keep your components, hooks, SSR pipeline, and favorite npm packages untouched.

- **2.72× smaller** gzipped browser client bundle than React 19 (`24.72 KB` vs `67.32 KB`; full DOM barrel `27.87 KB`)
- **Up to 39× faster** row swaps (Block) and **1.54× faster** SSR `renderToString`
- **22/22 unpatched npm libraries** verified in headless Chromium (Radix UI, Framer Motion, React Hook Form, TanStack Query, Zustand, Jotai, `cmdk`, `react-aria-components`, and more)
- **18/18 public OSS component flows** verified (`excalidraw`, `calcom`, `shadcn/ui` v4) plus **10/10 `nifra/site` routes** (`8/10` byte-for-byte SSR match with React 19.3.1)
- **URL sanitization and opt-in raw HTML lockdown** built directly into `@reactant/security`
- **Zero production clones**, strict TypeScript, acyclic SOLID package DAG

> Read the interactive showcase site in [`docs/`](docs/index.html) or inspect full test parity in [`COMPATIBILITY.md`](COMPATIBILITY.md).

## Why Drop-In?

Migrating a React codebase shouldn't mean rewriting your app or abandoning the ecosystem. Reactant mirrors React 18/19's public entrypoints (`react`, `react/jsx-runtime`, `react-dom`, `react-dom/client`, `react-dom/server`, and React 19.2 additions) so existing TSX, class components, portals, Suspense boundaries, hydration output, and third-party libraries run unmodified.

### Quick Start (Alias Drop-In)

Install the core packages:

```bash
npm install @reactant/compat @reactant/core @reactant/dom
```

Then alias `react` and `react-dom` in your bundler — zero edits to your application code.

#### Vite (`vite.config.ts`)

```ts
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      react: "@reactant/compat",
      "react/jsx-runtime": "@reactant/core/jsx-runtime",
      "react/jsx-dev-runtime": "@reactant/core/jsx-dev-runtime",
      "react-dom": "@reactant/dom",
      "react-dom/client": "@reactant/dom/client",
      "react-dom/server": "@reactant/dom/server",
      "react-dom/server.edge": "@reactant/dom/server.edge",
      "react-dom/server.browser": "@reactant/dom/server.browser",
    },
  },
});
```

#### esbuild

```js
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  jsx: "automatic",
  jsxImportSource: "@reactant/core",
  alias: {
    react: "@reactant/compat",
    "react-dom": "@reactant/dom",
    "react-dom/client": "@reactant/dom/client",
    "react-dom/server": "@reactant/dom/server",
  },
});
```

#### TypeScript (`tsconfig.json`)

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@reactant/core",
    "paths": {
      "react": ["./node_modules/@reactant/compat"],
      "react-dom": ["./node_modules/@reactant/dom"],
      "react-dom/client": ["./node_modules/@reactant/dom/client"],
      "react-dom/server": ["./node_modules/@reactant/dom/server"]
    }
  }
}
```

## Benchmarks

Median of 7 runs, 1,000 rows, production minified, `happy-dom` (`npm run bench`):

| Benchmark | React 19 | Preact | Reactant VDOM | Reactant Block | vs React 19 |
| --- | ---: | ---: | ---: | ---: | --- |
| Client Bundle (gzipped) | `67.32 KB` | `4.56 KB` | `24.72 KB` | `24.72 KB` | **2.72× smaller** |
| Create 1,000 rows | `30.32 ms` | `26.38 ms` | `28.70 ms` | `20.71 ms` | **1.46× faster** |
| Update every 10th row | `0.91 ms` | `1.98 ms` | `0.92 ms` | `0.20 ms` | **4.45× faster** |
| Swap 2 rows (1 ↔ 998) | `7.31 ms` | `1.98 ms` | `0.87 ms` | `0.19 ms` | **39.30× faster** |
| Clear 1,000 rows | `7.95 ms` | `2.74 ms` | `2.54 ms` | `2.21 ms` | **3.59× faster** |
| SSR `renderToString` (1,000 rows) | `0.97 ms` | `0.63 ms` | `0.63 ms` | — | **1.54× faster** |

## Packages & Architecture

Reactant enforces a strict acyclic DAG across six publishable ESM packages (`npm run check:boundaries`):

```text
@reactant/shared
  └── @reactant/security
        └── @reactant/core       (DOM-free runtime)
              ├── @reactant/dom
              ├── @reactant/compat
              └── @reactant/compiler
```

| Package | Exports | Role |
| --- | --- | --- |
| `@reactant/shared` | `.` | Shared symbols, prop classifiers, event metadata |
| `@reactant/security` | `.` | HTML sink policy, URL sanitization, safe text sinks |
| `@reactant/core` | `.`, `./jsx-runtime`, `./jsx-dev-runtime` | DOM-free reconciler, hooks, Suspense, `<Activity>`, `<ViewTransition>` |
| `@reactant/dom` | `.`, `./client`, `./server`, `./server.edge`, `./server.browser` | DOM renderer, event delegation, hydration, SSR |
| `@reactant/compat` | `.`, `./rsc` | React 18/19 public compatibility surface & RSC helpers |
| `@reactant/compiler` | `.` | Compiler utilities & optimizations |

## Security by Default

Unlike runtimes that treat XSS safety as an external concern, `@reactant/security` protects render and hydration paths automatically:

- **`dangerouslySetInnerHTML` matches React:** Raw HTML is injected unescaped by default, so never pass it untrusted input. Set `allowRawHtml: false` or `trustedHtmlSanitizer` to [lock it down](SECURITY.md#locking-down-raw-html).
- **Safe `<style>` text sink:** Style elements never parse raw HTML strings.
- **URL sanitization:** Dangerous schemes like `javascript:` are neutralized on both client render and SSR hydration.

See [`SECURITY.md`](SECURITY.md) for details and vulnerability reporting.

## Compatibility Highlights

- **React 19 / 19.2 APIs:** Direct `<Context value={x}>`, `useActionState`, `useOptimistic` (with async-transition auto-revert), `<Activity>` (pause/resume effects while keeping DOM & state), `<ViewTransition>`, `addTransitionType`, `cacheSignal`.
- **Event & Hydration Parity:** Synthetic `mouseenter`/`mouseleave`/`pointerenter`/`pointerleave`, bubbling `focusin`/`focusout`, target-only `beforetoggle`, refcounted `selectionchange`, synthetic `beforeinput`/`select`, cross-boundary `<!-- -->` SSR text markers.
- **Upstream Conformance:** **756 passing tests** (42 failing, 0 load errors; see [`CONFORMANCE.md`](CONFORMANCE.md) for harness caveats) across 28 upstream `facebook/react` DOM test files (including 100% pass on 15 of them), enforced with CI regression floors.
- **22/22 Unpatched npm Packages:** `framer-motion`, `@radix-ui/react-dialog`, `@radix-ui/react-tabs`, `@radix-ui/react-accordion`, `@radix-ui/react-toast`, `@ariakit/react`, `react-aria-components`, `zustand`, `@tanstack/react-store`, `@xstate/react`, `@preact/signals-react`, `@legendapp/state`, `jotai`, `react-hook-form`, `cmdk`, `input-otp`, `react-call`, `react-zoom-pan-pinch`, `@tanstack/react-query`, `lucide-react`, `use-stick-to-bottom`, `react-confetti`.

Full parity matrix and intentional trade-offs are documented in [`COMPATIBILITY.md`](COMPATIBILITY.md).

## Quality Gates & Development

```bash
npm ci
npm run check              # typecheck + lint + boundaries + clones + vitest + bundle size
npm run check:clones:prod  # 0 production clones across packages/
npm run test:conformance   # upstream facebook/react DOM conformance suite
npm run pack:check         # dry-run npm tarballs for all publishable packages
npm run bench              # head-to-head benchmark vs React 19 and Preact
```

## Contributing & License

Contributions are welcome — see [`CONTRIBUTING.md`](CONTRIBUTING.md) for architecture rules, strict TypeScript standards, and PR checks.

Licensed under the [MIT License](LICENSE).
