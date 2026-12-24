# Graftdom

**A drop-in runtime for React 18 and 19 apps. Keep your code, swap the engine.**

Point your bundler's `react` and `react-dom` aliases at Graftdom. The gzipped browser client is **2.6x smaller** than React 19's.

> **Pre-release (0.0.1).** The packages are not on npm yet. Run your own test suite before you ship it.

## Measured

Apple M3 Max (16 cores), Node 26.15.1, React 19.3.1, Preact 11.3.0, on 2026-12-24. The machine was busy (load average 23 to 47), so treat small differences as noise.

### Size (gzipped browser client)

| React 19 | Graftdom | Preact |
| ---: | ---: | ---: |
| 67.32 KB | 28.24 KB | 4.56 KB |

The full DOM barrel is 31.54 KB. Preact is far smaller than both.

### Compatibility

The website has two pages for this, both generated from recorded runs:

- **Libraries:** one demo per library, running live on React 19 and on Graftdom side by side. `node scripts/gallery-check.mjs` compares DOM, title, page errors and screenshots in Chromium and Firefox.
- **Tests:** every test by name, with the message for each failure. `node scripts/collect-tests.mjs` records them.

### Real browsers: Chromium 161 and Firefox 162

Ordinary React components, the same source for all three libraries, and the same DOM checked for each. Times are ms for script plus layout (no paint), median of 7 fresh pages, headless, at load average 8 to 26. "Noise" means the two ranges overlap.

- Chromium: 6 clearly faster than React, 0 clearly slower, 10 within noise.
- Firefox: 13 clearly faster than React, 0 clearly slower, 3 within noise.

| Operation | Chromium: Graftdom | React | Preact | vs React | Firefox: Graftdom | React | Preact | vs React |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Create 1,000 rows | 10.5 | 11.1 | 11.8 | 1.05x faster (noise) | 14.7 | 20.4 | 21.1 | **1.39x faster** |
| Replace 1,000 rows | 14.3 | 14.1 | 16.2 | 1.01x slower (noise) | 19.8 | 24.4 | 24.5 | **1.23x faster** |
| Update every 10th row | 2.70 | 2.91 | 2.77 | 1.08x faster (noise) | 3.28 | 4.02 | 3.66 | **1.23x faster** |
| Select row | 0.25 | 0.29 | 0.39 | 1.14x faster (noise) | 0.22 | 0.62 | 0.60 | **2.82x faster** |
| Swap 2 rows | 0.95 | 9.62 | 1.00 | **10.13x faster** | 1.60 | 15.1 | 1.78 | **9.46x faster** |
| Remove row | 0.81 | 0.84 | 0.96 | 1.04x faster (noise) | 1.38 | 2.02 | 1.78 | **1.46x faster** |
| Reverse 1,000 rows | 8.52 | 10.0 | 11.5 | **1.17x faster** | 11.8 | 15.0 | 13.8 | **1.27x faster** |
| Prepend 1,000 rows | 12.0 | 12.7 | 15.7 | 1.06x faster (noise) | 16.0 | 23.1 | 24.0 | **1.44x faster** |
| Append 1,000 rows | 11.8 | 12.6 | 13.6 | 1.06x faster (noise) | 15.9 | 23.7 | 23.3 | **1.49x faster** |
| Create 10,000 rows | 117.7 | 230.9 | 131.9 | **1.96x faster** | 168.7 | 392.9 | 210.3 | **2.33x faster** |
| Clear 1,000 rows | 1.51 | 1.74 | 1.20 | **1.15x faster** | 2.42 | 4.74 | 2.40 | **1.96x faster** |
| One leaf updates among 1,000 | 0.14 | 0.23 | 0.14 | **1.68x faster** | 0.08 | 0.26 | 0.10 | **3.25x faster** |
| Context change, 1,000 consumers | 2.24 | 2.14 | 2.59 | 1.04x slower (noise) | 2.92 | 3.02 | 3.56 | 1.03x faster (noise) |
| Mount 1,000 with effects | 4.65 | 5.44 | 4.90 | **1.17x faster** | 6.26 | 8.82 | 6.76 | **1.41x faster** |
| Show a 1,000-item subtree | 5.37 | 5.29 | 5.82 | 1.01x slower (noise) | 7.48 | 8.12 | 8.40 | 1.09x faster (noise) |
| Type in input above 1,000 memo items | 0.25 | 0.23 | 0.33 | 1.09x slower (noise) | 0.44 | 0.44 | 0.36 | 1.00x faster (noise) |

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
- **React 18 APIs that React 19 removed:** `ReactDOM.render`, `hydrate`, `unmountComponentAtNode`, `findDOMNode`, `createFactory`, legacy context and string refs.
- **React's own `react-dom` tests:** 771 pass, 27 fail. See [`CONFORMANCE.md`](CONFORMANCE.md).
- **22 of 22 npm libraries pass one interactive flow each, unpatched:** `framer-motion`, `@radix-ui/react-dialog`, `@radix-ui/react-tabs`, `@radix-ui/react-accordion`, `@radix-ui/react-toast`, `@ariakit/react`, `react-aria-components`, `zustand`, `@tanstack/react-store`, `@xstate/react`, `@preact/signals-react`, `@legendapp/state`, `jotai`, `react-hook-form`, `cmdk`, `input-otp`, `react-call`, `react-zoom-pan-pinch`, `@tanstack/react-query`, `lucide-react`, `use-stick-to-bottom`, `react-confetti`.

### Known gaps

Every remaining upstream test failure is triaged in [`CONFORMANCE.md`](CONFORMANCE.md).

- Development warnings are not emitted.
- A `<Suspense>` boundary the server failed to render is client-rendered without reporting an error.
- Hydration pauses between `<Suspense>` boundaries, not inside one: [split very large lists](COMPATIBILITY.md) into several.
- After a failed render only the component that threw is retried; React redoes the whole tree.
- Under `ReactDOM.render`, `setState` in a timeout or promise is batched; React 18 applies it at once.
- A `<Suspense>` fallback shown over existing content does not run that content's layout effect cleanups or class lifecycles.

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
- Only `javascript:` URLs are blocked, as in React: the URL is replaced and rendering goes on. To allow just `http`, `https`, `mailto` and `tel`, [opt in to the strict policy](SECURITY.md#restricting-url-schemes).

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
