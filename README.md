# Graftdom

**A drop-in runtime for React 18 and 19 apps. Keep your code, swap the engine.**

Point your bundler's `react` and `react-dom` aliases at Graftdom. The gzipped browser client is **2.6x smaller** than React 19's.

> **Pre-release (0.0.1).** The packages are not on npm yet. Run your own test suite before you ship it.

## Measured

Apple M3 Max (16 cores), Node 26.15.1, React 19.3.1, Preact 11.3.0, on 2026-12-24. The machine was busy (load average 23 to 47), so treat small differences as noise.

### Size (gzipped browser client)

| React 19 | Graftdom | Preact |
| ---: | ---: | ---: |
| 67.32 KB | 26.53 KB | 4.56 KB |

The full DOM barrel is 29.54 KB. Preact is far smaller than both.

### Compatibility

The website has two pages for this, both generated from recorded runs:

- **Libraries:** one demo per library, running live on React 19 and on Graftdom side by side. `node scripts/gallery-check.mjs` compares DOM, title, page errors and screenshots in Chromium and Firefox.
- **Tests:** every test by name, with the message for each failure. `node scripts/collect-tests.mjs` records them.

### Real browsers: Chromium 161 and Firefox 162

Ordinary React components, the same source for all three libraries, and the same DOM checked for each. Times are ms for script plus layout (no paint), median of 7 fresh pages, headless, at load average 9 to 20. "Noise" means the two ranges overlap.

- Chromium: 5 clearly faster than React, 0 clearly slower, 11 within noise.
- Firefox: 12 clearly faster than React, 0 clearly slower, 4 within noise.

| Operation | Chromium: Graftdom | React | Preact | vs React | Firefox: Graftdom | React | Preact | vs React |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 10.6 | 10.4 | 11.8 | 1.02x slower (noise) | 15.1 | 20.2 | 20.7 | **1.34x faster** |
| Replace 1,000 rows | 14.7 | 13.9 | 16.3 | 1.06x slower (noise) | 17.6 | 23.9 | 24.5 | **1.36x faster** |
| Update every 10th row | 2.64 | 2.87 | 2.81 | 1.09x faster (noise) | 3.14 | 3.66 | 3.48 | 1.17x faster (noise) |
| Select row | 0.25 | 0.23 | 0.38 | 1.11x slower (noise) | 0.22 | 0.50 | 0.54 | **2.27x faster** |
| Swap 2 rows | 0.93 | 9.10 | 0.97 | **9.78x faster** | 1.54 | 13.8 | 1.86 | **8.97x faster** |
| Remove row | 0.80 | 0.78 | 0.92 | 1.03x slower (noise) | 1.36 | 1.86 | 1.70 | **1.37x faster** |
| Reverse 1,000 rows | 8.85 | 9.50 | 11.0 | 1.07x faster (noise) | 11.7 | 14.3 | 13.7 | **1.22x faster** |
| Prepend 1,000 rows | 11.8 | 12.5 | 14.8 | 1.05x faster (noise) | 15.4 | 22.8 | 22.9 | **1.47x faster** |
| Append 1,000 rows | 12.0 | 12.0 | 13.1 | 1.00x slower (noise) | 15.2 | 22.4 | 22.1 | **1.47x faster** |
| Create 10,000 rows | 115.9 | 225.5 | 132.3 | **1.95x faster** | 167.8 | 384.2 | 207.2 | **2.29x faster** |
| Clear 1,000 rows | 1.53 | 1.75 | 1.20 | **1.14x faster** | 2.40 | 5.18 | 2.30 | **2.16x faster** |
| One leaf updates among 1,000 | 0.13 | 0.20 | 0.14 | **1.64x faster** | 0.08 | 0.34 | 0.08 | **4.25x faster** |
| Context change, 1,000 consumers | 2.15 | 2.12 | 2.67 | 1.01x slower (noise) | 2.66 | 2.82 | 3.48 | 1.06x faster (noise) |
| Mount 1,000 with effects | 4.43 | 5.32 | 4.84 | **1.20x faster** | 5.80 | 8.72 | 6.42 | **1.50x faster** |
| Show a 1,000-item subtree | 5.19 | 5.20 | 5.87 | 1.00x faster (noise) | 7.02 | 7.60 | 8.48 | 1.08x faster (noise) |
| Type in input above 1,000 memo items | 0.24 | 0.18 | 0.33 | 1.27x slower (noise) | 0.36 | 0.40 | 0.34 | 1.11x faster (noise) |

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
