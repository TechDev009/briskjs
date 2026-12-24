# Ecosystem Compatibility Report

Public compatibility matrix for `@reactant/*` verified against unmodified open-source React 18/19 repositories, unpatched npm packages, and the upstream React DOM test suite.

## Quality & Bundle Metrics

Verified via `npm run check`, `npm run check:clones:prod`, and `npm run test:conformance`:

| Metric | Result |
| --- | --- |
| TypeScript (`tsc -b tsconfig.json`) | Pass (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `isolatedDeclarations`) |
| Lint & Format (`biome check .`) | Pass (`0` errors) |
| Architecture DAG (`check:boundaries`) | Pass (`43` source files, `0` DAG violations, `0` cycles) |
| Clone Check (`jscpd packages harness`) | `< 1%` test clones, **0 production clones** |
| Prod Clone Check (`check:clones:prod`) | `33` files, `12,373` lines, `0` clones (`0%`) |
| Unit & Integration Tests (`vitest`) | **42/42** files, **365/365** tests passed (with the stock React baseline installed) |
| Upstream React Conformance (`test:conformance`) | **759** pass, **39** fail across 28 upstream files (`0` load errors, `100%` pass on 15 files) |
| Bundle: Browser client (`@reactant/core` + `@reactant/dom/client`) | `65,269 B` raw / `25,342 B` gzipped (budget: `25,344 B`) |
| Bundle: Full DOM barrel (`@reactant/core` + `@reactant/dom`) | `73,827 B` raw / `28,528 B` gzipped (budget: `28,544 B`) |
| Bundle: Server SSR (`@reactant/dom/server`) | `28,041 B` raw / `10,879 B` gzipped (budget: `12,288 B`) |

## Head-to-Head Benchmark

Verified via `npm run bench` (1,000 rows, `happy-dom`, production minified, median of 7 runs):

| Benchmark | React 19 | Preact | @reactant VDOM | @reactant Block | vs React 19 |
| --- | --- | --- | --- | --- | --- |
| Client Bundle (gzipped) | `67.32 KB` | `4.56 KB` | `24.75 KB` | `24.75 KB` | **2.72x smaller** |
| Create 1,000 rows | `30.32 ms` | `26.38 ms` | `28.70 ms` | `20.71 ms` | **1.46x (Block) / 1.64x (List)** |
| Update every 10th row | `0.91 ms` | `1.98 ms` | `0.92 ms` | `0.20 ms` | **4.45x (Block) / 10.28x (List)** |
| Swap 2 rows (1 <-> 998) | `7.31 ms` | `1.98 ms` | `0.87 ms` | `0.19 ms` | **39.30x (Block) / 101.27x (List)** |
| Clear 1,000 rows | `7.95 ms` | `2.74 ms` | `2.54 ms` | `2.21 ms` | **3.59x (Block) / 2.88x (List)** |
| SSR `renderToString` (1,000 rows) | `0.97 ms` | `0.63 ms` | `0.63 ms` | — | **1.54x faster** |

## Public Repository Verification

### 1. Real-Chromium `hydrateRoot` E2E — `nifra/site`
Script: `scripts/browser-e2e-nifra-site.mjs`

- **10/10** routes passed live Chromium `hydrateRoot` verification (`index.tsx`, `about.tsx`, `contact.tsx`, `privacy.tsx`, `terms.tsx`, `_404.tsx`, `onboard.tsx`, `benchmarks.tsx`, `frameworks.tsx`, `play.tsx`).
- **8/10** routes matched stock React 19.3.1 SSR output byte-for-byte (including `benchmarks.tsx`: `28,964 B === 28,964 B`).

### 2. Real-Chromium & SSR Parity — Public OSS Components
Scripts: `scripts/oss-shadow-test.mjs` (SSR parity vs stock React 19.3.1 + `happy-dom`), `scripts/browser-e2e-oss.mjs` (real headless Chromium).

| Repo | Component Flow | SSR vs React 19.3.1 | Chromium E2E |
| --- | --- | --- | --- |
| `excalidraw/excalidraw` | `Card + Island + Ellipsify + ButtonSeparator` | EXACT (`433 B`) | PASS (hydrated, 0 errs, clean unmount) |
| `calcom` | `ErrorBoundary` (normal + caught throw) | EXACT (`44 B`) | PASS (hydrated + caught error cleanly) |
| `calcom` | `Alert` (`cva` variants + `forwardRef`) | EXACT (`878 B`) | PASS (hydrated, 0 errs, clean unmount) |
| `shadcn-ui/ui` (v4) | `Badge + Button + Card + Separator` | EXACT (`2,085 B`) | PASS (hydrated, 0 errs, clean unmount) |
| `shadcn-ui/ui` (v4) | `Tabs + Switch + Checkbox` | EXACT (id-norm) | PASS (0 errs, tabs + switch + checkbox toggled) |
| `shadcn-ui/ui` (v4) | `Accordion` (collapsible) | EXACT (id-norm) | PASS (0 errs, expand/swap/collapse) |
| `shadcn-ui/ui` (v4) | `Dialog` (portal open + `Escape` close) | — | PASS (portal opened & closed on `Escape`) |
| `shadcn-ui/ui` (v4) | `Popover` (portal open + `Escape` close) | — | PASS (portal opened & closed on `Escape`) |
| `shadcn-ui/ui` (v4) | `DropdownMenu` (open + select `Beta` + close) | — | PASS (menu opened, selected, closed) |
| `shadcn-ui/ui` (v4) | `RadioGroup` (hydrate + switch `daily` → `weekly`) | — | PASS (0 errs, switched) |
| `shadcn-ui/ui` (v4) | `Command` (`cmdk` live filter + select) | — | PASS (filtered to 1 & selected `security`) |
| `shadcn-ui/ui` (v4) | `Sheet` (slide-over portal open + `Escape`) | — | PASS (sheet portal opened & closed) |
| `shadcn-ui/ui` (v4) | `Collapsible` (hydrate + expand + collapse) | — | PASS (0 errs, expand & collapse) |
| `shadcn-ui/ui` (v4) | `AlertDialog` (focus-trap portal + `Cancel`) | — | PASS (alertdialog opened & cancelled cleanly) |
| `shadcn-ui/ui` (v4) | `Tooltip` (hover portal open + leave close) | — | PASS (tooltip portal opened & closed) |
| `shadcn-ui/ui` (v4) | `HoverCard` (portal open + leave close) | — | PASS (hovercard portal opened & closed) |
| `shadcn-ui/ui` (v4) | `Slider` (hydrate + `ArrowRight` step) | — | PASS (0 errs, `25->30` on `ArrowRight`) |
| `shadcn-ui/ui` (v4) | `ToggleGroup` (hydrate + single select) | — | PASS (0 errs, `left->right` toggled) |

Verified score: **18/18** flows passed (**0** page errors) in headless Chromium.

### 3. Real-Chromium Library Suite — 22 Unpatched npm Packages
Script: `scripts/browser-e2e-libs.mjs`

- **22/22** library flows passed in real headless Chromium (`0` page errors):
  `framer-motion`, `@radix-ui/react-dialog`, `@radix-ui/react-tabs`, `@radix-ui/react-accordion`, `@radix-ui/react-toast`, `@ariakit/react`, `react-aria-components`, `zustand`, `@tanstack/react-store`, `@xstate/react` + `xstate`, `@preact/signals-react`, `@legendapp/state`, `jotai`, `react-hook-form`, `cmdk`, `input-otp`, `react-call`, `react-zoom-pan-pinch`, `@tanstack/react-query`, `lucide-react`, `use-stick-to-bottom`, `react-confetti`.

### 4. Upstream React DOM Conformance Suite
Script: `scripts/conformance-upstream.mjs`

- **759 pass / 39 fail / 0 skip / 0 loadErr** across 28 upstream `facebook/react` DOM test files (enforced in CI with regression floors).
- **100% pass** on 15 files:
  - `ReactDOMEventPropagation-test.js` (`92/0`)
  - `ReactDOMSelect-test.js` (`61/0`)
  - `ReactDOMHydrationDiff-test.js` (`39/0`)
  - `ReactDOMTestSelectors-test.js` (`37/0`)
  - `ReactDOMFizzForm-test.js` (`15/0`)
  - `ReactDOMFizzSuspenseList-test.js` (`13/0`)
  - `ReactDOMFizzShellHydration-test.js` (`12/0`)
  - `ReactDOMFizzSuppressHydrationWarning-test.js` (`12/0`)
  - `ReactDOMFizzSuspenseThrottle-test.js` (`12/0`)
  - `ReactBrowserEventEmitter-test.js` (`10/0`)
  - `ReactDOMNativeEventHeuristic-test.js` (`8/0`)
  - `ReactEventIndependence-test.js` (`3/0`)
  - `ReactDOMHooks-test.js` (`2/0`)
  - `ReactDOMNestedEvents-test.js` (`1/0`)
  - `ReactErrorBoundariesHooks-test.internal.js` (`1/0`)
- High-coverage suites:
  - `ReactDOMServerPartialHydration-test.internal.js` (`68/4`)
  - `ReactDOMServerPartialHydrationActivity-test.internal.js` (`40/2`)
  - `ReactDOMServerSuspense-test.internal.js` (`9/1`)
  - `ReactDOMServerIntegrationSelect-test.js` (`67/4`)
  - `ReactDOMServerIntegrationHooks-test.js` (`137/4`)
  - `ReactDOMEventListener-test.js` (`20/4`)
  - `ReactServerRenderingHydration-test.js` (`23/1`)
  - `ReactDOMForm-test.js` (`36/10`)
- The 42 failures include real gaps in public behaviour (selective and Fiber-yielding partial hydration, remaining `ReactDOMForm` `useActionState` / ErrorBoundary edge cases) as well as intentional differences and harness limits. [`CONFORMANCE.md`](CONFORMANCE.md) has the triage.

## Real-World Compatibility Fixes Found by Public OSS & Conformance Testing

1. **Cross-boundary `<!-- -->` SSR text separators** (`packages/dom/src/server.ts`): propagated `TextCursor` across arrays, `Fragment`, `Suspense`, class, and function components.
2. **Empty string hydration anchor** (`packages/core/src/reconciler.ts`): silenced false `Expected text.` mismatch for `""` while still inserting the anchor text node.
3. **Adopted `<noscript>` raw-text hydration** (`packages/core/src/reconciler.ts`): skipped child hydration and sibling trimming inside adopted `<noscript>`.
4. **React 19 direct `<Context value={x}>` provider** (`packages/core/src/context.ts`, `packages/core/src/vnode.ts`): matched objects with `CONTEXT_SYMBOL` / `_context` as providers.
5. **Warning-only props in SSR** (`packages/dom/src/server.ts`): omitted `suppressHydrationWarning` and `suppressContentEditableWarning` from serialized HTML.
6. **Boolean `data-*` serialization** (`packages/shared/src/dom-props.ts`): added `data-*` to `isStringBooleanAttr` so boolean values serialize as `"true"` / `"false"`.
7. **`useSyncExternalStore` server/hydration snapshot** (`packages/core/src/hooks.ts`, `packages/dom/src/server.ts`, `packages/core/src/reconciler.ts`): called `getServerSnapshot` during SSR and the initial hydration pass before swapping to `getSnapshot` in the layout effect.
8. **Pending passive `useEffect` cancellation on unmount** (`packages/core/src/hooks.ts`): cleared `slot.record.pending = false` in `cleanupHooks()` so queued passive effects (such as Radix `DismissableLayer` registrations and `keydown` listeners) never execute after a component unmounts.
9. **Passive effect ordering before ref-triggered re-renders** (`packages/core/src/reconciler.ts`): scheduled `buckets.passive` before running `pendingRefs` in `commitEffects()`, and flushed `scheduler.flushSync()` before `flushDirtyComponents()` (and once after) in `flushSync()`, matching Radix `Collection` registration order for `Slider`.
10. **Root error callbacks (`onCaughtError`, `onUncaughtError`)** (`packages/dom/src/client.ts`, `packages/core/src/reconciler.ts`): wired both callbacks through `createRoot` into `createReconciler`. Uncaught errors in `render`, `hydrate`, and `flushSync` invoke `onUncaughtError` when set and still rethrow when omitted.
11. **Ancestor `ErrorBoundary` bubbling on state updates** (`packages/core/src/reconciler.ts`): tracked enclosing boundaries via a `WeakMap` (`errorBoundaryOf`) so errors thrown during child state-update re-renders bubble to the nearest function `ErrorBoundary` or class `getDerivedStateFromError` / `componentDidCatch`.
12. **`useActionState` error propagation** (`packages/core/src/hooks.ts`): sync throws and rejected promises rethrow during render to the nearest `ErrorBoundary` instead of being swallowed silently.
13. **Clean `renderToStaticMarkup` output** (`packages/dom/src/server.ts`): omits `<!-- -->` text separators and Suspense hydration comment markers when rendering static markup.
14. **Bubbling `onFocus` / `onBlur`** (`packages/dom/src/events.ts`): maps non-capture `focus` / `blur` to bubbling `focusin` / `focusout` while preserving capture-only listeners for `onFocusCapture` / `onBlurCapture`.
15. **Class lifecycles (`getDerivedStateFromProps`, `getSnapshotBeforeUpdate`)** (`packages/core/src/class-component.ts`, `packages/core/src/reconciler.ts`): supported on mount/update and forwarded as the 3rd argument to `componentDidUpdate` with zero allocation when undefined.
16. **Multi-root `flushSync`** (`packages/dom/src/client.ts`): replaced the single `activeRootForFlush` slot with a `Set<ReconcilerRoot>` so `flushSync` flushes all mounted roots.
17. **SSR error boundaries** (`packages/dom/src/server.ts`): catches `ERROR_BOUNDARY_SYMBOL` and class `getDerivedStateFromError` throws during SSR while re-throwing thenables for streaming Suspense.
18. **`React.Children` parity** (`packages/compat/src/index.ts`): `Children.map` flattens nested arrays returned by callbacks, and `Children.toArray` assigns deterministic `.${index}` keys to unkeyed verified VNodes.
19. **Legacy `UNSAFE_componentWill*` lifecycles** (`packages/core/src/class-component.ts`, `packages/core/src/reconciler.ts`): invoked `UNSAFE_componentWillMount`, `UNSAFE_componentWillReceiveProps`, and `UNSAFE_componentWillUpdate` when `getDerivedStateFromProps` is absent, with zero allocation when unused.
20. **`<Activity>` effect pause and resume** (`packages/core/src/suspense.ts`, `packages/core/src/hooks.ts`, `packages/core/src/reconciler.ts`): provides an internal `ACTIVITY_HIDDEN_CONTEXT` so hiding an `<Activity>` cleans up effects and `useSyncExternalStore` subscriptions across normal and `memo`ized subtrees, suppresses new effects while hidden, and re-runs them on return to `"visible"` while preserving DOM and state.
21. **`useOptimistic` async-transition auto-revert** (`packages/core/src/hooks.ts`): tracks optimistic updates inside `startTransition` / `useTransition` via a reference-guarded revert callback so settled (resolved or rejected) async transitions and synchronous throws revert back to `passthrough` even when `passthrough` stays identical.
22. **`<ViewTransition>` and `unstable_ViewTransition`** (`packages/core/src/suspense.ts`, `packages/compat/src/index.ts`): implemented React 19.2 `<ViewTransition>` firing `onEnter`/`onUpdate`/`onExit` with active transition types and applying CSS `view-transition-name` to the nearest host elements when `name` is set, suffixed `_1`, `_2` for further elements (no wrapper DOM node).
23. **`addTransitionType` & `getActiveTransitionTypes`** (`packages/core/src/hooks.ts`, `packages/compat/src/index.ts`): records transition types lazily inside `startTransition` / `useTransition` scopes and feeds them to `<ViewTransition>` callbacks.
24. **Scoped `cacheSignal` & `runWithCacheSignal`** (`packages/compat/src/index.ts`): returns the active request/cache `AbortSignal` inside `runWithCacheSignal(signal, fn)` and `null` outside, matching React 19.2 RSC semantics.
25. **Synthetic `mouseenter`/`mouseleave` & `pointerenter`/`pointerleave` and target-only `beforetoggle`** (`packages/dom/src/events.ts`): synthesizes enter/leave events from `over`/`out` boundary crossings and keeps `beforetoggle` target-only.
26. **`img` load/error capture ordering, bubbling `input` `onChange`, and re-suspended Suspense DOM hiding** (`packages/dom/src/events.ts`, `packages/core/src/reconciler.ts`): orders image load/error capture before bubble, bubbles `input` `onChange`, and hides DOM when Suspense re-suspends.
27. **Pointer capture bubbling** (`packages/shared/src/dom-props.ts`): treats `onGotPointerCapture` and `onLostPointerCapture` as bubbling events.
28. **Root listener filtering, `selectionchange` refcounting, and synthetic `beforeinput`/`select`** (`packages/dom/src/events.ts`): skips non-bubbling root listeners, reference-counts document `selectionchange` listeners, and synthesizes `beforeinput`/`select` for text controls.

## Known Trade-offs & Remaining Gaps

Tracked intentionally to avoid hot-path allocations or extra bundle weight in production:

- **`StrictMode` (`packages/compat/src/index.ts`):** Pass-through wrapper; double-invocation is toggled globally via `setStrictModeDoubleInvoke(true)` rather than per-VNode flags.
- **`captureOwnerStack` (`packages/compat/src/index.ts`):** Dev-only stack helper; returns `null` (matching production React).

## Reproducing the Results

```bash
# Full quality gate (typecheck, lint, boundaries, clones, vitest, bundle size)
npm run check

# Production zero-clone gate
npm run check:clones:prod

# Upstream React DOM conformance gate
npm run test:conformance

# Head-to-head benchmark vs React 19 and Preact
npm run bench

# 22-library real-Chromium E2E
node scripts/browser-e2e-libs.mjs

# Public OSS shadow SSR parity + happy-dom checks
node scripts/oss-shadow-test.mjs

# Public OSS real-Chromium E2E (requires shallow clones in /tmp/engine-oss-targets)
node scripts/browser-e2e-oss.mjs
```
