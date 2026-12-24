# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**765 pass, 33 fail, 0 files fail to load** across 28 upstream files (**16 files at 100% pass**).
Reproduce the full failure list with:

```sh
CONFORMANCE_ALL=1 CONFORMANCE_WIDTH=2000 npm run test:conformance
```

Every remaining failure below has been read and verified individually (including running the
`ReactDOMForm` render-count cases against stock `react` / `react-dom` 19.3.1 in production).

An earlier version of this file called blocked tests "harness limits" without running them.
Running them exposed real bugs (lost errors, DOM order after self-updates, hydration with
Suspense). Treat an unrun test as unknown.

## Summary of all 33 remaining failures

| Category | Count | Files & exact tests | Proven reason |
| --- | ---: | --- | --- |
| Fiber synchronous retry / Suspense pre-warming render-count logs | 6 | `ReactDOMForm` (6): `sync errors in form actions can be captured by an error boundary`, `async errors in form actions can be captured by an error boundary`, `useActionState: error handling (sync action)`, `useActionState: error handling (async action)`, `useActionState: when an action errors, subsequent actions are canceled`, `useActionState warns if async action is dispatched outside of a transition` | Verified against stock React 19.3.1 (`NODE_ENV=production`): React logs the error/Suspense render twice (`['Oh no!', 'Oh no!']`, `['Caught an error: Oops!', 'Caught an error: Oops!']`, `['Suspend! [Count: 0]', 'Suspend! [Count: 0]']`) because concurrent transition errors trigger a synchronous Fiber retry pass to rule out tearing, and Suspense performs a second pre-warming pass. Graftdom renders synchronously and commits the identical DOM in 1 pass. |
| Mid-boundary Fiber yielding / priority preemption | 4 | `ReactDOMServerSelectiveHydration` (2) & `ReactDOMServerSelectiveHydrationActivity` (2): `hydrates before an update even if hydration moves away from it`, `regression test: can unwind context on selective hydration interruption` | Upstream tests call `waitForAll(['App', 'A'])` expecting hydration to pause mid-render after rendering `A` and before `a`/`AA`. Graftdom hydrates a boundary atomically rather than yielding mid-boundary on a Fiber work loop. |
| Synchronous `hydrateRoot` vs deferred Fiber hydration | 3 | `ReactDOMServerPartialHydration` (2) & `ReactDOMServerPartialHydrationActivity` (1): `warns but works if setState is called before commit in a dehydrated component` (2), `a hidden Activity component is skipped over during server rendering` (1) | In the 2 `setState`-before-commit tests, `hydrateRoot` runs its initial shell pass synchronously before the test sets `suspend = true` (React schedules hydration asynchronously until `waitFor(['Child'])`). In the hidden `<Activity>` test, Graftdom hydrates `<Activity mode="hidden">` children synchronously during `hydrateRoot` instead of deferring offscreen trees to a separate low-priority paint (`waitForAll(['App'])`). |
| Synchronous vs async render-phase throw timing | 1 | `ReactDOMForm` (1): `useActionState: dispatch throws if called during render` | Graftdom throws `"Cannot update action state while rendering."` synchronously inside `root.render(...)`; the upstream test expects `root.render(...)` to return and throw asynchronously inside `waitForThrow(...)`. |
| Missing DEV-only warnings | 7 | `ReactDOMServerIntegrationHooks` (3: `useState inside useMemo`, `useRef inside useState`, `readContext inside useMemo and useReducer`), `ReactDOMServerIntegrationSelect` (4: `value` without `onChange`/`readOnly`, `value` overriding `defaultValue` ×2, `option` with `dangerouslySetInnerHTML`) | Graftdom does not emit React's DEV-only `console.error` warnings; each test asserts `expect(console.error).toHaveBeenCalledTimes(2|3)` after client hydration over mismatched server markup. |
| Intentional difference | 1 | `InvalidEventListeners` (1): `should prevent non-function listeners, at dispatch` | Non-function event listeners are ignored rather than throwing at dispatch. |
| Removed legacy API (`findDOMNode`) | 2 | `ReactDOMEventListener` (1: `should not get confused by disappearing elements`), `ReactDOMSuspensePlaceholder` (1: `can call legacy findDOMNode() in a suspended component commit phase (#2)`) | `findDOMNode` was removed in React 19 and is intentionally not provided. |
| React internals / harness limits | 9 | `ReactDOMSelection` (2: missing internal `ReactDOMSelection` shim), `ReactDOMEventListener` (2: internal `simulateEventDispatch` helper; 1: `selectionchange` test-order state across tests sharing one `document`), `ReactDOMServerSelectiveHydration` (2: `Inner hydrates first then Outer`, `Outer hydrates first then Inner` require distinct `Scheduler` instances via `jest.isolateModules`, which is stubbed in `scripts/conformance-upstream.mjs`), `ReactDOMForm` (1: `can read the clicked button in the formdata event` — `happy-dom` does not dispatch `formdata` on `new FormData(form, submitter)`), `ReactServerRenderingHydration` (1: `should ignore noscript content on the client` — `happy-dom` parses `<noscript>` children as live elements rather than raw text) | Harness, removed/private React internals, or `happy-dom` DOM-spec differences rather than runtime bugs. |

## Suite-by-suite status

| Suite | Pass / Fail | Notes |
| --- | ---: | --- |
| 16 suites at 100% pass | `328 / 0` | `ReactDOMEventPropagation` (`92/0`), `ReactDOMSelect` (`61/0`), `ReactDOMHydrationDiff` (`39/0`), `ReactDOMTestSelectors` (`37/0`), `ReactDOMFizzForm` (`15/0`), `ReactDOMFizzSuspenseList` (`13/0`), `ReactDOMFizzShellHydration` (`12/0`), `ReactDOMFizzSuppressHydrationWarning` (`12/0`), `ReactDOMFizzSuspenseThrottle` (`12/0`), `ReactBrowserEventEmitter` (`10/0`), `ReactDOMServerSuspense` (`10/0`), `ReactDOMNativeEventHeuristic` (`8/0`), `ReactEventIndependence` (`3/0`), `ReactDOMHooks` (`2/0`), `ReactDOMNestedEvents` (`1/0`), `ReactErrorBoundariesHooks` (`1/0`) |
| `ReactDOMServerIntegrationHooks` | `138 / 3` | 3 DEV-only warning counts (`useRef` inside `useReducer` server throw is fixed) |
| `ReactDOMServerPartialHydration` | `70 / 2` | 2 synchronous `hydrateRoot` / hidden `<Activity>` deferral cases |
| `ReactDOMServerIntegrationSelect` | `67 / 4` | 4 DEV-only warning counts |
| `ReactDOMServerPartialHydrationActivity` | `41 / 1` | 1 synchronous `hydrateRoot` `setState`-before-commit case |
| `ReactDOMForm` | `38 / 8` | 6 Fiber retry/pre-warm render-count logs, 1 sync throw timing, 1 `happy-dom` `formdata` |
| `ReactServerRenderingHydration` | `23 / 1` | 1 `happy-dom` `<noscript>` parsing difference |
| `ReactDOMEventListener` | `20 / 4` | 2 `simulateEventDispatch`, 1 `findDOMNode`, 1 `selectionchange` test-order state |
| `ReactDOMServerSelectiveHydration` | `19 / 4` | 2 mid-boundary yielding, 2 `jest.isolateModules` stub |
| `ReactDOMServerSelectiveHydrationActivity` | `18 / 2` | 2 mid-boundary yielding |
| `ReactDOMSuspensePlaceholder` | `2 / 1` | 1 removed `findDOMNode` |
| `InvalidEventListeners` | `1 / 1` | 1 intentional non-function listener ignore |
| `ReactDOMSelection` | `0 / 2` | 2 private `ReactDOMSelection` shim |

The pass count also depends on one harness leniency:

- `assertConsoleErrorDev` accepts a missing warning. Requiring one: 719 pass.

## Known limits no upstream test reports

- Hydration that suspends and never resolves leaves the whole root without listeners.
- An insertion anchor owned by another library and removed mid-commit falls back to appending.
- In a portal container such as `document.body`, an event on a node React did not render still
  reaches the portal's React ancestors.
- A checkbox's `onChange` runs after `onInput`; React runs it first.
- React repeats enter handlers when a portal container is `document.body`; this engine runs
  them once.
