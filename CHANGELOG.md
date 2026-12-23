# Changelog

All notable changes to `@reactant/*` are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.0.1] — Initial Public Release

### Added
- Six publishable ESM packages (`@reactant/shared`, `@reactant/security`, `@reactant/core`, `@reactant/dom`, `@reactant/compat`, `@reactant/compiler`) with strict acyclic DAG boundaries and compiled `dist/` entrypoints.
- Drop-in React 18/19 compatibility exports including `react`, `react/jsx-runtime`, `react/jsx-dev-runtime`, `react-dom`, `react-dom/client`, `react-dom/server`, `react-dom/server.edge`, `react-dom/server.browser`, and `@reactant/compat/rsc`.
- Modern React 19 / 19.2 APIs: direct `<Context value={x}>`, `useActionState`, `useOptimistic` (with async-transition auto-revert), `<Activity>` (effect pause/resume preserving DOM and state), `<ViewTransition>`, `addTransitionType`, and scoped `cacheSignal` / `runWithCacheSignal`.
- Security-by-default runtime via `@reactant/security`: opt-in `dangerouslySetInnerHTML` lockdown (raw HTML is allowed by default, as in React), safe `<style>` text sink, and URL sanitization across render and hydration.
- Dual rendering modes: React-compatible VDOM reconciliation and fast Block/List rendering paths.
- CI pipeline (`.github/workflows/ci.yml`) running typecheck, Biome lint/format, architecture DAG boundaries, clone checks (`0` production clones), Vitest, bundle-size budgets, benchmarks, upstream React DOM conformance regression floors, and dry-run `npm pack`.
- Automated npm publishing workflow (`.github/workflows/publish.yml`) with provenance on `v*` tags and manual dry-run support.
- GitHub Pages documentation site (`docs/` and `.github/workflows/pages.yml`).

### Verified
- **42/42** Vitest files, **365/365** tests passing.
- **756** passing tests in the upstream `facebook/react` DOM conformance suite (regression-gated in CI).
- **10/10** `nifra/site` routes passing real-Chromium `hydrateRoot` E2E (`8/10` byte-for-byte SSR match with React 19.3.1).
- **18/18** real-Chromium public OSS component flows (`excalidraw`, `calcom`, `shadcn/ui` v4).
- **22/22** unpatched npm libraries passing real-Chromium E2E (`framer-motion`, Radix UI, `@ariakit/react`, `react-aria-components`, `zustand`, `jotai`, `react-hook-form`, `@tanstack/react-query`, `cmdk`, and more).
- **0** production code clones across `packages/`.
