<div align="center">

<br>

<a href="https://techdev009.github.io/briskjs/"><img src=".github/assets/logo.svg" alt="BriskJS" width="72" height="72"></a>

<h1>BriskJS</h1>

<p><strong>React, without the weight.</strong><br>
A drop-in runtime for React 18 and 19 apps. Alias <code>react</code> and <code>react-dom</code>, keep your components,<br>
and ship a client runtime that is 2.3&times; smaller.</p>

<p>
  <a href="https://github.com/TechDev009/briskjs/actions/workflows/ci.yml"><img src="https://github.com/TechDev009/briskjs/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/TechDev009/briskjs/actions/workflows/codeql.yml"><img src="https://github.com/TechDev009/briskjs/actions/workflows/codeql.yml/badge.svg" alt="CodeQL status"></a>
  <a href="https://techdev009.github.io/briskjs/"><img src="https://img.shields.io/badge/website-techdev009.github.io-1c1c1f?style=flat-square" alt="Website"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-343437?style=flat-square" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/React-18%20%7C%2019-343437?style=flat-square" alt="React 18 and 19">
  <img src="https://img.shields.io/badge/Node-%3E%3D22-343437?style=flat-square" alt="Node 22 or newer">
</p>

<p>
  <a href="https://techdev009.github.io/briskjs/"><strong>Website</strong></a> &nbsp;&middot;&nbsp;
  <a href="https://techdev009.github.io/briskjs/gallery.html">Live demos</a> &nbsp;&middot;&nbsp;
  <a href="#quick-start">Quick start</a> &nbsp;&middot;&nbsp;
  <a href="#performance">Performance</a> &nbsp;&middot;&nbsp;
  <a href="#compatibility">Compatibility</a> &nbsp;&middot;&nbsp;
  <a href="#security">Security</a> &nbsp;&middot;&nbsp;
  <a href="#packages">Packages</a> &nbsp;&middot;&nbsp;
  <a href="#contributing">Contributing</a>
</p>

<br>

<a href="https://techdev009.github.io/briskjs/">
  <img src=".github/assets/website.png" alt="The BriskJS website: a switch between React 19 and BriskJS showing the alias configuration, bundle size and benchmark times" width="100%">
</a>

</div>

<br>

| | | | |
| :---: | :---: | :---: | :---: |
| **2.3&times;**<br><sub>Smaller gzipped client than React 19</sub> | **130 / 130**<br><sub>Library demos identical to React</sub> | **771 / 798**<br><sub>React's own DOM tests pass</sub> | **10.1&times;**<br><sub>Faster row swap (Chromium)</sub> |

<p align="center"><sub>Recorded on 2026-12-24. Method and full results under <a href="#performance">Performance</a> and <a href="#compatibility">Compatibility</a>.</sub></p>

> [!IMPORTANT]
> BriskJS is a pre-release (`0.0.1`) and is **not published to npm yet**. Install it from source as shown below, and run your own test suite before you ship it.

---

## Why BriskJS

- **Drop-in.** Your bundler resolves React's package names to BriskJS. Application code does not change.
- **Small.** 29.68 KB gzipped for the browser client, against 67.32 KB for React 19.
- **Fast where it shows.** No operation in the browser benchmark is clearly slower than React 19.
- **Both React generations.** React 19 APIs, plus the React 18 APIs that React 19 removed.
- **Server rendering included.** String and streaming renderers, hydration and server-component helpers.
- **Reversible.** Remove the alias and you are back on React.

## Quick start

Requires Node.js 22 or newer and npm.

### 1. Build the packages

```bash
git clone https://github.com/TechDev009/briskjs.git
cd briskjs
npm ci
npm run typecheck
mkdir -p tarballs
npm pack --workspace packages --pack-destination tarballs
```

### 2. Install them into your app

From your app's directory, next to the `briskjs` checkout:

```bash
npm install ../briskjs/tarballs/briskjs-*.tgz
```

Keep `react` and `react-dom` installed: libraries declare them as peer dependencies.

### 3. Point your bundler at BriskJS

#### Vite

```ts
import { createVitePlugin } from "@briskjs/compiler";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [createVitePlugin()],
});
```

The plugin adds every alias, including `react-dom/server` and the server-component entry points.

<details>
<summary><strong>Vite without the plugin</strong></summary>

<br>

Vite uses the first alias that matches, so subpaths come before their package.

```ts
import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "react/jsx-runtime": "@briskjs/core/jsx-runtime",
      "react/jsx-dev-runtime": "@briskjs/core/jsx-dev-runtime",
      react: "@briskjs/compat",
      "react-dom/client": "@briskjs/dom/client",
      "react-dom/server.edge": "@briskjs/dom/server.edge",
      "react-dom/server.browser": "@briskjs/dom/server.browser",
      "react-dom/server": "@briskjs/dom/server",
      "react-dom": "@briskjs/dom",
    },
  },
});
```

</details>

<details>
<summary><strong>esbuild</strong></summary>

<br>

```js
import { build } from "esbuild";

await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  jsx: "automatic",
  jsxImportSource: "@briskjs/core",
  alias: {
    "react/jsx-runtime": "@briskjs/core/jsx-runtime",
    "react/jsx-dev-runtime": "@briskjs/core/jsx-dev-runtime",
    react: "@briskjs/compat",
    "react-dom": "@briskjs/dom",
    "react-dom/client": "@briskjs/dom/client",
    "react-dom/server": "@briskjs/dom/server",
  },
});
```

</details>

<details>
<summary><strong>TypeScript: check your app against BriskJS types</strong></summary>

<br>

```json
{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "@briskjs/core",
    "paths": {
      "react": ["./node_modules/@briskjs/compat/dist/index.d.ts"],
      "react-dom": ["./node_modules/@briskjs/dom/dist/index.d.ts"],
      "react-dom/client": ["./node_modules/@briskjs/dom/dist/client.d.ts"],
      "react-dom/server": ["./node_modules/@briskjs/dom/dist/server.d.ts"]
    }
  }
}
```

</details>

### 4. Run your own tests

Your test suite is the judge. To go back to React, remove the plugin or aliases.

### Compiled blocks (optional)

`createVitePlugin({ optimize: true })` lowers JSX that is provably safe to compile into cloned DOM templates. It is off by default and applies to client rendering only; anything it cannot compile renders as usual. Server builds are left uncompiled, and calling a server renderer on compiled code throws.

## Compatibility

### React APIs

| Area | Supported |
| :--- | :--- |
| React 19 and 19.2 | `<Context value={x}>`, `useActionState`, `useOptimistic`, `<Activity>`, `<ViewTransition>`, `addTransitionType`, `cacheSignal` |
| Removed in React 19 | `ReactDOM.render`, `hydrate`, `unmountComponentAtNode`, `findDOMNode`, `createFactory`, legacy context, string refs |
| Server | `renderToString`, streaming rendering, `hydrateRoot`, server-component helpers in `@briskjs/compat/rsc` |

### Evidence

| Check | Result |
| :--- | :--- |
| React's own `react-dom` tests | 771 pass, 27 fail, each failure triaged in [`CONFORMANCE.md`](CONFORMANCE.md) |
| Library demos compared with React 19 in Chromium and Firefox | [130 of 130 identical](https://techdev009.github.io/briskjs/gallery.html): DOM, title, page errors and screenshot |
| Interactive flows on unpatched npm libraries | 22 of 22 pass |
| Project test suite | 444 tests |

<details>
<summary><strong>The 22 libraries with an interactive flow</strong></summary>

<br>

`framer-motion`, `@radix-ui/react-dialog`, `@radix-ui/react-tabs`, `@radix-ui/react-accordion`, `@radix-ui/react-toast`, `@ariakit/react`, `react-aria-components`, `zustand`, `@tanstack/react-store`, `@xstate/react`, `@preact/signals-react`, `@legendapp/state`, `jotai`, `react-hook-form`, `cmdk`, `input-otp`, `react-call`, `react-zoom-pan-pinch`, `@tanstack/react-query`, `lucide-react`, `use-stick-to-bottom`, `react-confetti`

</details>

Every test is listed by name on the [tests page](https://techdev009.github.io/briskjs/tests.html).

### Known differences from React

- Development warnings are not emitted.
- A `<Suspense>` boundary the server failed to render is client-rendered without reporting an error.
- Hydration pauses between `<Suspense>` boundaries, not inside one: [split very large lists](COMPATIBILITY.md) into several.
- After a failed render only the component that threw is retried; React redoes the whole tree.
- Under `ReactDOM.render`, `setState` in a timeout or promise is batched; React 18 applies it at once.
- A `<Suspense>` fallback shown over existing content does not run that content's layout effect cleanups or class lifecycles.

## Performance

Apple M3 Max (16 cores), Node 26.15.1, React 19.3.1, Preact 11.3.0, on 2026-12-24. The machine was busy, so treat small differences as noise.

### Size, gzipped browser client

| React 19 | BriskJS | Preact |
| ---: | ---: | ---: |
| 67.32 KB | **29.68 KB** | 4.56 KB |

The full DOM entry point is 33.77 KB. Preact is far smaller than both.

### Real browsers

The same React components for all three libraries, with the same DOM checked for each. Times are milliseconds of script plus layout (no paint), median of 7 fresh pages, headless. "Noise" means the two ranges overlap.

- **Chromium 161:** 6 operations clearly faster than React, 0 clearly slower, 10 within noise.
- **Firefox 162:** 13 operations clearly faster than React, 0 clearly slower, 3 within noise.

<details>
<summary><strong>All 16 operations in both browsers</strong></summary>

<br>

| Operation | Chromium: BriskJS | React | Preact | vs React | Firefox: BriskJS | React | Preact | vs React |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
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

</details>

<details>
<summary><strong>Script cost alone, simulated DOM (happy-dom)</strong></summary>

<br>

1,000 rows, median of 9 runs. This says nothing about layout or paint. "Block" uses the compiled block API; aliasing alone gives you the "BriskJS" column.

| Operation (ms) | React 19 | Preact | BriskJS | BriskJS Block |
| :--- | ---: | ---: | ---: | ---: |
| Create | 31.8 | 26.7 | 27.6 | 21.0 |
| Update every 10th row | 0.91 | 2.06 | 0.93 | 0.22 |
| Swap 2 rows | 8.12 | 1.89 | 0.97 | 0.38 |
| Clear | 6.65 | 3.06 | 2.80 | 2.15 |
| `renderToString` | 0.95 | 0.59 | 0.76 | - |

</details>

<details>
<summary><strong>Reproduce the numbers</strong></summary>

<br>

The baselines are installed outside the workspace:

```bash
npm install --prefix /tmp/react-bench-baseline react react-dom preact preact-render-to-string
```

```bash
node site/measure.mjs 9
```

The browser benchmark also needs Playwright with `chromium` and `firefox` installed in the directory named by `BRISKJS_PW_DIR`:

```bash
BRISKJS_PW_DIR=/tmp/briskjs-playwright node scripts/browser-bench.mjs 7
```

</details>

## Security

| Sink | Default |
| :--- | :--- |
| `javascript:` URLs | Blocked on client render, server render and hydration. The URL is replaced and rendering goes on. |
| `<style>` content | Written as text, never parsed as HTML. |
| `dangerouslySetInnerHTML` | **Raw, as in React.** Never pass it untrusted input unless you lock it down. |

Reject raw HTML, or restrict URL schemes, with a policy:

```ts
import { DEFAULT_SECURITY_POLICY, STRICT_SECURITY_POLICY } from "@briskjs/security";

// Every raw HTML string throws.
createRoot(container, { securityPolicy: { ...DEFAULT_SECURITY_POLICY, allowRawHtml: false } });

// Only http, https, mailto, tel, relative URLs and data:image on <img>.
renderToString(element, { securityPolicy: STRICT_SECURITY_POLICY });
```

Pass the policy to each root and each server render. Details and reporting instructions are in [`SECURITY.md`](SECURITY.md); please report vulnerabilities privately.

## Packages

```mermaid
graph LR
  shared["@briskjs/shared"] --> security["@briskjs/security"]
  security --> core["@briskjs/core"]
  core --> dom["@briskjs/dom"]
  core --> compat["@briskjs/compat"]
  core --> compiler["@briskjs/compiler"]
```

| Package | Entry points | Role |
| :--- | :--- | :--- |
| `@briskjs/shared` | `.` | Shared symbols, prop classifiers, event metadata |
| `@briskjs/security` | `.` | HTML sink policy, URL sanitization, safe text sinks |
| `@briskjs/core` | `.`, `./jsx-runtime`, `./jsx-dev-runtime` | DOM-free reconciler, hooks, Suspense |
| `@briskjs/dom` | `.`, `./client`, `./server`, `./server.edge`, `./server.browser` | DOM renderer, events, hydration, SSR |
| `@briskjs/compat` | `.`, `./rsc` | React public API surface and server-component helpers |
| `@briskjs/compiler` | `.` | Vite plugin and JSX block compiler |

The dependency graph is acyclic and enforced in CI, and `@briskjs/core` never touches the DOM.

## Development

```bash
npm run check
```

| Command | Does |
| :--- | :--- |
| `npm run check` | Type check, lint, boundary and clone checks, tests, size budgets |
| `npm test` | Test suite |
| `npm run test:conformance` | React's `react-dom` tests; set `REACT_UPSTREAM_DIR` to a `facebook/react` checkout |
| `npm run test:pack` | Installs, type-checks, builds and runs the packed tarballs |
| `npm run check:size` | Gzipped size budgets |
| `npm run bench` | Simulated-DOM benchmark |
| `node site/build.mjs` | Builds the website into `docs/` |

```text
packages/   the six published packages
harness/    differential tests against React
scripts/    benchmarks, conformance, size and boundary checks
site/       website source
docs/       built website, served by GitHub Pages
```

Continuous integration runs the checks above, React's conformance suite and a package dry run, alongside OSV dependency scanning, CodeQL, zizmor and OpenSSF Scorecard. Actions are pinned by commit.

## Documentation

| Document | Contents |
| :--- | :--- |
| [`COMPATIBILITY.md`](COMPATIBILITY.md) | Compatibility report |
| [`CONFORMANCE.md`](CONFORMANCE.md) | Triage of every failing React test |
| [`SECURITY.md`](SECURITY.md) | Protections, hardening and vulnerability reporting |
| [`CHANGELOG.md`](CHANGELOG.md) | Release notes |

## Contributing

Issues and pull requests are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) first.

## License

[MIT](LICENSE)

---

<div align="center">
<sub>BriskJS is an independent project and is not affiliated with or endorsed by Meta. React is a trademark of its owner.</sub>
<br><br>
<a href="https://techdev009.github.io/briskjs/"><strong>techdev009.github.io/briskjs</strong></a>
</div>
