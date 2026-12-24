# Graftdom

**A drop-in runtime for React 18 and 19 apps. Keep your code, swap the engine.**

Point your bundler's `react` and `react-dom` aliases at Graftdom. The gzipped browser client is **2.6x smaller** than React 19's.

> **Pre-release (0.0.1).** The packages are not on npm yet. Run your own test suite before you ship it.

## Measured

Apple M3 Max (16 cores), Node 26.15.1, React 19.3.1, Preact 11.3.0, on 2026-12-24. The machine was busy (load average 23 to 47), so treat small differences as noise.

### Size (gzipped browser client)

| React 19 | Graftdom | Preact |
| ---: | ---: | ---: |
| 67.32 KB | 25.71 KB | 4.56 KB |

The full DOM barrel is 28.68 KB. Preact is far smaller than both.

### Real browsers: Chromium 161 and Firefox 162

Ordinary React components, the same source for all three libraries, and the same DOM checked for each. Times are ms for script plus layout (no paint), median of 7 fresh pages, headless, at load average 10 to 24. "Noise" means the two ranges overlap.

- Chromium: 9 clearly faster than React, 0 clearly slower, 7 within noise.
- Firefox: 13 clearly faster than React, 0 clearly slower, 3 within noise.

| Operation | Chromium: Graftdom | React | Preact | vs React | Firefox: Graftdom | React | Preact | vs React |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 9.91 | 10.4 | 11.6 | **1.05x faster** | 14.4 | 20.5 | 20.7 | **1.42x faster** |
| Replace 1,000 rows | 14.0 | 13.5 | 16.1 | 1.04x slower (noise) | 17.6 | 24.0 | 24.4 | **1.36x faster** |
| Update every 10th row | 2.42 | 2.61 | 2.77 | 1.08x faster (noise) | 2.96 | 3.72 | 3.54 | **1.26x faster** |
| Select row | 0.24 | 0.24 | 0.37 | 1.00x faster (noise) | 0.18 | 0.52 | 0.56 | **2.89x faster** |
| Swap 2 rows | 0.86 | 9.38 | 0.94 | **10.97x faster** | 1.50 | 14.0 | 1.74 | **9.35x faster** |
| Remove row | 0.78 | 0.79 | 0.91 | 1.01x faster (noise) | 1.32 | 1.76 | 1.76 | **1.33x faster** |
| Reverse 1,000 rows | 8.35 | 9.59 | 10.9 | **1.15x faster** | 11.4 | 14.5 | 13.5 | **1.27x faster** |
| Prepend 1,000 rows | 11.6 | 12.1 | 15.2 | **1.04x faster** | 14.8 | 22.7 | 23.4 | **1.53x faster** |
| Append 1,000 rows | 11.5 | 12.3 | 13.2 | **1.06x faster** | 15.2 | 22.7 | 22.9 | **1.49x faster** |
| Create 10,000 rows | 113.8 | 221.6 | 129.0 | **1.95x faster** | 165.5 | 388.9 | 207.7 | **2.35x faster** |
| Clear 1,000 rows | 1.38 | 1.76 | 1.16 | **1.28x faster** | 2.34 | 5.12 | 2.28 | **2.19x faster** |
| One leaf updates among 1,000 | 0.12 | 0.22 | 0.14 | **1.76x faster** | 0.08 | 0.26 | 0.06 | **3.25x faster** |
| Context change, 1,000 consumers | 2.11 | 2.07 | 2.62 | 1.02x slower (noise) | 2.64 | 2.82 | 3.58 | 1.07x faster (noise) |
| Mount 1,000 with effects | 4.43 | 5.19 | 4.72 | **1.17x faster** | 5.76 | 8.12 | 6.42 | **1.41x faster** |
| Show a 1,000-item subtree | 5.10 | 5.11 | 5.75 | 1.00x faster (noise) | 6.86 | 7.62 | 8.20 | 1.11x faster (noise) |
| Type in input above 1,000 memo items | 0.20 | 0.17 | 0.29 | 1.21x slower (noise) | 0.28 | 0.40 | 0.32 | 1.43x faster (noise) |

Heap grew 66 KB over 2,000 mount and unmount cycles in Chromium, with no leaked DOM nodes or listeners.

```bash
GRAFTDOM_PW_DIR=/tmp/graftdom-playwright node scripts/browser-bench.mjs 7
```

It needs React and Preact from [Development](#development), plus Playwright with `chromium` and `firefox` in `GRAFTDOM_PW_DIR`.

### Simulated DOM (happy-dom), 1,000 rows, median of 9 runs

This isolates script cost and says nothing about layout or paint. "Block" needs the compiled block API; aliasing alone gives you the "Graftdom" column.

| Operation (ms) | React 19 | Preact | Graftdom | Graftdom Block |
| --- | ---: | ---: | ---: | ---: |
| Create | 31.8 | 26.7 | 27.6 | 21.0 |
| Update every 10th row | 0.91 | 2.06 | 0.93 | 0.22 |
| Swap 2 rows | 8.12 | 1.89 | 0.97 | 0.38 |
| Clear | 6.65 | 3.06 | 2.80 | 2.15 |
| `renderToString` | 0.95 | 0.59 | 0.76 | - |

Reproduce this table (needs the baseline install under [Development](#development)):

```bash
node site/measure.mjs 9
```

## Quick start

Build from source:

```bash
npm ci
npm run typecheck
```

Then alias React in your bundler. Your application code does not change.

### Vite (`vite.config.ts`)

Vite uses the first alias that matches, so subpaths come before their package.

```ts
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "react/jsx-runtime": "@graftdom/core/jsx-runtime",
      "react/jsx-dev-runtime": "@graftdom/core/jsx-dev-runtime",
      react: "@graftdom/compat",
      "react-dom/client": "@graftdom/dom/client",
      "react-dom/server.edge": "@graftdom/dom/server.edge",
      "react-dom/server.browser": "@graftdom/dom/server.browser",
      "react-dom/server": "@graftdom/dom/server",
      "react-dom": "@graftdom/dom",
    },
  },
});
```

### esbuild

```js
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  jsx: "automatic",
  jsxImportSource: "@graftdom/core",
  alias: {
    "react/jsx-runtime": "@graftdom/core/jsx-runtime",
    "react/jsx-dev-runtime": "@graftdom/core/jsx-dev-runtime",
    react: "@graftdom/compat",
    "react-dom": "@graftdom/dom",
    "react-dom/client": "@graftdom/dom/client",
    "react-dom/server": "@graftdom/dom/server",
  },
});
```

### TypeScript (`tsconfig.json`)

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@graftdom/core",
    "paths": {
      "react": ["./node_modules/@graftdom/compat"],
      "react-dom": ["./node_modules/@graftdom/dom"],
      "react-dom/client": ["./node_modules/@graftdom/dom/client"],
      "react-dom/server": ["./node_modules/@graftdom/dom/server"]
    }
  }
}
```

## Compatibility

- **React 19 and 19.2 APIs:** `<Context value={x}>`, `useActionState`, `useOptimistic`, `<Activity>`, `<ViewTransition>`, `addTransitionType`, `cacheSignal`.
- **React's own `react-dom` tests:** 765 pass, 33 fail. See [`CONFORMANCE.md`](CONFORMANCE.md).
- **22 of 22 npm libraries pass one interactive flow each, unpatched:** `framer-motion`, `@radix-ui/react-dialog`, `@radix-ui/react-tabs`, `@radix-ui/react-accordion`, `@radix-ui/react-toast`, `@ariakit/react`, `react-aria-components`, `zustand`, `@tanstack/react-store`, `@xstate/react`, `@preact/signals-react`, `@legendapp/state`, `jotai`, `react-hook-form`, `cmdk`, `input-otp`, `react-call`, `react-zoom-pan-pinch`, `@tanstack/react-query`, `lucide-react`, `use-stick-to-bottom`, `react-confetti`.

### Known gaps

Every remaining upstream test failure is triaged in [`CONFORMANCE.md`](CONFORMANCE.md).

- Development warnings are not emitted.
- Hydration does not yield in the middle of a render.
- The legacy `findDOMNode` API is not provided.

## Packages

| Package | Exports | Role |
| --- | --- | --- |
| `@graftdom/shared` | `.` | Shared symbols, prop classifiers, event metadata |
| `@graftdom/security` | `.` | HTML sink policy, URL sanitization, safe text sinks |
| `@graftdom/core` | `.`, `./jsx-runtime`, `./jsx-dev-runtime` | DOM-free reconciler, hooks, Suspense |
| `@graftdom/dom` | `.`, `./client`, `./server`, `./server.edge`, `./server.browser` | DOM renderer, events, hydration, SSR |
| `@graftdom/compat` | `.`, `./rsc` | React public API surface and RSC helpers |
| `@graftdom/compiler` | `.` | Compiler utilities |

## Security

- `dangerouslySetInnerHTML` is raw by default, as in React, so never pass it untrusted input. Set `allowRawHtml: false` or `trustedHtmlSanitizer` to [lock it down](SECURITY.md#locking-down-raw-html).
- `<style>` content is written as text, never parsed as HTML.
- `javascript:` URLs are neutralised on client render and on hydration.

Report vulnerabilities as described in [`SECURITY.md`](SECURITY.md).

## Development

```bash
npm run check
```

That runs typecheck, lint, boundary and clone checks, unit tests and the size budget.

| Command | Does |
| --- | --- |
| `npm run test:conformance` | React's `react-dom` tests; set `REACT_UPSTREAM_DIR` to a `facebook/react` checkout |
| `npm run bench` | Simulated-DOM benchmark |
| `npm run check:size` | Gzipped size budgets |
| `npm run test:pack` | Install and build the packed tarballs |

The benchmarks compare against React and Preact installed outside the workspace:

```bash
npm install --prefix /tmp/react-bench-baseline react react-dom preact preact-render-to-string
```

## Contributing and license

See [`CONTRIBUTING.md`](CONTRIBUTING.md). MIT licensed, see [`LICENSE`](LICENSE).
