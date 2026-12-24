# Graftdom

**A drop-in runtime for React 18 and 19 apps. Keep your code, swap the engine.**

Point your bundler's `react` and `react-dom` aliases at Graftdom. The gzipped browser client is **2.7x smaller** than React 19's.

> **Pre-release (0.0.1).** The packages are not on npm yet. Run your own test suite before you ship it.

## Measured

Apple M3 Max (16 cores), Node 26.15.1, React 19.3.1, Preact 11.3.0, on 2026-12-24. The machine was busy (load average 23 to 47), so treat small differences as noise.

### Size (gzipped browser client)

| React 19 | Graftdom | Preact |
| ---: | ---: | ---: |
| 67.32 KB | 25.01 KB | 4.56 KB |

The full DOM barrel is 28.06 KB. Preact is far smaller than both.

### Headless Chromium, median of 9 runs

"Noise" means the two ranges of samples overlap.

| Operation | Graftdom | React 19 | Result |
| --- | ---: | ---: | --- |
| Swap 2 of 1,000 rows | 1.10 ms | 11.1 ms | **10.1x faster** |
| Create 10,000 rows | 122.9 ms | 339.6 ms | **2.8x faster** |
| Remove a row | 0.90 ms | 1.00 ms | 1.11x faster (noise) |
| Clear 1,000 rows | 1.80 ms | 1.90 ms | 1.06x faster (noise) |
| Append 1,000 rows | 12.8 ms | 13.2 ms | 1.03x faster (noise) |
| Replace 1,000 rows | 14.7 ms | 15.1 ms | 1.03x faster (noise) |
| Update every 10th row | 2.90 ms | 2.90 ms | even |
| Select a row | 0.30 ms | 0.30 ms | even |
| Create 1,000 rows | 12.1 ms | 11.7 ms | 1.03x slower (noise) |

Heap grew 66 KB over 2,000 mount and unmount cycles, with no leaked DOM nodes or listeners.

### Simulated DOM (happy-dom), 1,000 rows, median of 9 runs

This isolates script cost and says nothing about layout or paint. "Block" needs the compiled block API; aliasing alone gives you the "Graftdom" column.

| Operation (ms) | React 19 | Preact | Graftdom | Graftdom Block |
| --- | ---: | ---: | ---: | ---: |
| Create | 32.5 | 26.8 | 28.1 | 22.0 |
| Update every 10th row | 0.90 | 2.40 | 1.24 | 0.25 |
| Swap 2 rows | 8.55 | 2.05 | 1.27 | 0.38 |
| Clear | 8.11 | 3.09 | 2.94 | 2.43 |
| `renderToString` | 0.95 | 0.59 | 0.76 | - |

Reproduce both timing tables (needs the baseline install under [Development](#development)):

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
- **React's own `react-dom` tests:** 764 pass, 34 fail. See [`CONFORMANCE.md`](CONFORMANCE.md).
- **22 of 22 npm libraries pass one interactive flow each, unpatched:** `framer-motion`, `@radix-ui/react-dialog`, `@radix-ui/react-tabs`, `@radix-ui/react-accordion`, `@radix-ui/react-toast`, `@ariakit/react`, `react-aria-components`, `zustand`, `@tanstack/react-store`, `@xstate/react`, `@preact/signals-react`, `@legendapp/state`, `jotai`, `react-hook-form`, `cmdk`, `input-otp`, `react-call`, `react-zoom-pan-pinch`, `@tanstack/react-query`, `lucide-react`, `use-stick-to-bottom`, `react-confetti`.

### Known gaps

Not every failing upstream test has been read, so this list is not complete.

- Development warnings are not emitted.
- Hydration does not yield in the middle of a render.
- An invalid hook call inside a reducer does not throw during server rendering.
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
