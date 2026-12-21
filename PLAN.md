# React-Compatible Dual-Mode Engine — Production Plan

A ground-up, drop-in React 18/19 replacement targeting **95%+ real-world ecosystem compatibility** (Radix/shadcn, MUI, Chakra, Headless UI, Framer Motion, TanStack Query, React Hook Form, Zustand, Redux Toolkit, React Router) while being **substantially faster, simpler, and secure by construction**.

## 1. Architecture: Dual-Mode Engine

A pure runtime hits the Virtual DOM performance ceiling; a pure compiler breaks on pre-compiled `node_modules` packages. This engine combines both behind a single `RenderNode` contract:

- **Compiled Fast Path (App Code):** `@reactant/compiler` lowers pure JSX components into hoisted `<template>` clones (`cloneNode(true)`) + direct reactive DOM bindings—zero VDOM allocation or diffing for static subtrees.
- **Monomorphic VDOM Fallback (Third-Party Libraries):** Pre-compiled `jsx()` / `createElement()` calls from `node_modules` run on a lean, flat-array reconciler with fixed V8/JSC hidden-class VNode shapes and integer `flags` bitmasks.
- **Drop-In Bundler Aliasing:** Apps adopt the engine with zero source edits via `resolve.alias` (`react` -> `@reactant/core`, `react-dom` -> `@reactant/dom`).

### Package DAG (Strictly Acyclic)

```text
@reactant/shared
  └── @reactant/security
        └── @reactant/core        (zero DOM lib dependency)
              ├── @reactant/dom
              ├── @reactant/compat
              └── @reactant/compiler
```

- **`@reactant/shared`**: Canonical VNode flags, bitmasks, shared DOM prop/attribute descriptor tables (single source of truth for client, hydration, and SSR), and `assertNever`.
- **`@reactant/security`**: Branded security types (`SafeUrl`, `TrustedHtml`, `VerifiedVNode`), Trusted Types integration, strict URI allowlist, and prototype-pollution-safe prop binder.
- **`@reactant/core`**: Public `react` / `react/jsx-runtime` / `react/jsx-dev-runtime` API, hook store, reconciler, Context, Suspense/Error Boundaries, and abstract `HostConfig` / `Scheduler` / `SecuritySink` contracts.
- **`@reactant/dom`**: `react-dom/client` (`createRoot`, `hydrateRoot`), `react-dom/server` (`renderToReadableStream`), native delegated event bridge, Portal manager with React-tree bubbling, and controlled-input synchronizer.
- **`@reactant/compat`**: Tree-shakeable shims for `cloneElement`, `Children`, `forwardRef`, and minimal class components (Error Boundaries and legacy UI wrappers).
- **`@reactant/compiler`**: Oxc/SWC build plugin for Vite, Rspack, and Webpack that emits `RenderNode`-compatible fast-path blocks.

## 2. The 95% Compatibility Contract

| Ecosystem Tier | Target Libraries | Required Engine Contracts |
| :--- | :--- | :--- |
| **Headless & UI Kits** | Radix UI, shadcn/ui, Headless UI, React Aria, MUI, Chakra | Portals with **React-tree event bubbling**; synchronous `useLayoutEffect` before paint; `useId` SSR/client parity; `cloneElement` + `Children` (Radix `Slot`/`asChild`); controlled `<input>` cursor preservation; React 19 ref cleanup functions. |
| **CSS-in-JS & Animation** | Emotion, styled-components, MUI, Framer Motion, React Spring | `useInsertionEffect` strictly before layout effects; stable ref forwarding; deterministic unmount timing (`AnimatePresence`). |
| **State & Data** | TanStack Query, Zustand, Redux Toolkit, Jotai | Exact `useSyncExternalStore` tearing-free snapshot semantics + `getServerSnapshot`; automatic microtask batching; Suspense promise-throwing (`use()` and thrown thenables). |
| **Forms & Routing** | React Hook Form, React Router, TanStack Router | Uncontrolled DOM node stability; `flushSync`; `startTransition`, `useTransition`, `useDeferredValue`; Error Boundaries (`getDerivedStateFromError`, `componentDidCatch`). |

**Intentional 5% Non-Goals:** `findDOMNode`, legacy string refs, legacy `childContextTypes`, IE-era SyntheticEvent pooling/polyfills, private React internals (`__CLIENT_INTERNALS...` except a minimal DevTools bridge), and full React Server Components flight protocol in v1.

## 3. Performance & Security by Design

### Performance
- **Single-pass compiled blocks** (`cloneNode(true)` + cached node slots) for user code.
- **Monomorphic VNodes** (fixed property order, integer bitmask `flags`) so V8/JSC inline caches never go megamorphic.
- **Native delegated events** with a thin Portal/input wrapper—zero SyntheticEvent object cloning.
- **Zero-cost concurrency until used:** Synchronous microtask-batched commits by default; time-sliced yielding (`scheduler.yield()` / `MessageChannel`) activates only when `startTransition` or `useDeferredValue` is invoked.

### Security
- **Hard-blocked dangerous URIs:** Reject `javascript:`, `vbscript:`, and unsafe `data:` URLs on `href`, `src`, `action`, and `formAction` at runtime.
- **Native Trusted Types:** Route `dangerouslySetInnerHTML`, `srcdoc`, and script/style sinks through Trusted Types with an opt-in strict policy.
- **Prototype-pollution immunity:** Guard all prop iteration with `Object.hasOwn`, explicitly block `__proto__`, `constructor`, and `prototype`, and validate `$$typeof: Symbol.for('react.transitional.element')` on every VNode.
- **Strict CSP compliance:** Zero `eval`, zero `new Function`, and first-class CSP `nonce` forwarding.

## 4. Hard TypeScript, SOLID & Anti-Slop Standards

### Hard TypeScript Rules
- `tsconfig.base.json` locks down: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`, `isolatedDeclarations`.
- **Zero escape hatches:** Ban `any`, `as unknown as`, `@ts-ignore`, and `@ts-expect-error` across all packages. Low-level runtime casts are permitted only inside a single audited `unsafe.ts` boundary when required for V8 monomorphism or interop.
- **Illegal states unrepresentable:** Use discriminated unions with `assertNever(x: never)` for VNode tags, hooks, and effect lanes; use **branded types** (`SafeUrl`, `TrustedHtml`, `VerifiedVNode`) so unvalidated inputs fail at compile time before reaching DOM sinks.

### SOLID Mapped to Engine Subsystems
- **SRP (Single Responsibility):** Every module owns **one cohesive responsibility** (`reconciler`, `dom-host`, `event-bridge`, `security-sink`, `hook-store`). **Line count is NOT a hard limit—Single Responsibility is.** A file or hot-path function that legitimately needs to be long for performance (e.g., an inlined monomorphic reconciler loop or canonical DOM attribute table) or cohesion is explicitly allowed, provided it stays focused on one responsibility and does not turn into a multi-concern god-module.
- **OCP (Open/Closed):** Rendering targets plug in via `HostConfig` (DOM client, streaming SSR, headless test host); security rules plug in via `SecurityPolicy`.
- **LSP (Liskov Substitution):** Compiled fast-path blocks and VDOM fallback nodes implement the exact same `RenderNode` lifecycle (`mount`, `patch`, `unmount`, `firstHostNode`).
- **ISP (Interface Segregation):** Narrow interfaces (`Mountable`, `Patchable`, `HookOwner`, `EventBoundary`, `RefTarget`) instead of a monolithic 40-field Fiber god-object.
- **DIP (Dependency Inversion):** `@reactant/core` depends only on abstract `HostConfig`, `Scheduler`, and `SecuritySink` interfaces and excludes `"DOM"` from its TypeScript `lib`.

### Anti-Slop, Anti-Clone & Dependency Governance
- **Clone detection in CI:** `jscpd` enforces **< 2% code duplication** across packages. DOM prop/attribute metadata lives once in `@reactant/shared` and is reused by client patching, hydration, and SSR.
- **No speculative abstractions (Rule of Two):** Ban one-off wrapper classes, pass-through helper files, `utils.ts` junk drawers, unused flags, and redundant null checks already proven by TypeScript.
- **Zero circular dependencies & strict package DAG:** Automated boundary script fails CI on any cycle or upward/lateral cross-package import violation.
- **High-signal comments & real tests only:** Comments explain *why* (V8 hidden-class layout, browser quirks, library contracts), never *what* the next line does. Ban snapshot-only slop tests and mocked-reconciler tests.

## 5. Phased Roadmap & Exit Gates

1. **Phase 0 — Toolchain, Contracts & Guardrails (Week 1)**
   - pnpm monorepo, strict `tsconfig.base.json`, Biome strict lint/format rules, `jscpd` clone gate, package DAG & circular-dependency verifier, bundle-size budget script, core SOLID interfaces, and Vitest + Playwright dual-run harness skeleton.
   - *Exit gate:* `pnpm check` (typecheck + lint + boundaries + clone check + tests) passes green and rejects violations automatically.
2. **Phase 1 — Core Runtime, Security Sinks & DOM Host (Weeks 2–5)**
   - `@reactant/shared`, `@reactant/security`, `@reactant/core` (monomorphic VNode, `RenderNode`, hooks, Context, Error Boundaries, microtask scheduler), and `@reactant/dom` (native delegated events, Portals with React-tree bubbling, controlled inputs).
   - *Exit gate:* `< 12 KB` gzipped core+DOM; passes modern subset of React's reconciler/DOM tests; 100% pass on security suite.
3. **Phase 2 — 95% Ecosystem & UI Library Gauntlet (Weeks 6–10)**
   - `Suspense`, `lazy`, `use()`, `flushSync`, `startTransition`/`useDeferredValue`, `useInsertionEffect`, `useSyncExternalStore`, `useId`, and `@reactant/compat`.
   - *Exit gate:* 100% pass rate on dual-run Playwright E2E matrix running unpatched **Radix/shadcn, MUI, Framer Motion, TanStack Query, React Hook Form, Zustand, Redux Toolkit, and React Router**.
4. **Phase 3 — Compiler Fast Path (Weeks 11–15)**
   - Oxc/SWC plugin lowering pure JSX to `cloneNode(true)` templates + direct reactive slots conforming to `RenderNode`.
   - *Exit gate:* 2–5x speedup over React 19 on `js-framework-benchmark` with zero regressions on Phase 2 library matrix.
5. **Phase 4 — Streaming SSR, Fuzzing & Release (Weeks 16–19)**
   - `renderToReadableStream` + `useId`-matched hydration, XSS/URI/Trusted Types/prototype-pollution fuzzing, DevTools bridge, and Vite/Rspack/Webpack alias plugins.
   - *Exit gate:* Zero fuzzer bypasses, full SSR hydration parity, and stable `.d.ts` output under `isolatedDeclarations`.
