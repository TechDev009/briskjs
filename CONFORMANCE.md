# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**764 pass, 34 fail, 0 files fail to load.** Reproduce the full failure list with:

```sh
CONFORMANCE_ALL=1 CONFORMANCE_WIDTH=2000 npm run test:conformance
```

The groups below are by file and dominant error message. Most failures have not been read one
by one, so a "missing or differs" group can also contain harness problems.

An earlier version of this file called blocked tests "harness limits" without running them.
Running them exposed real bugs (lost errors, DOM order after self-updates, hydration with
Suspense). Treat an unrun test as unknown.

## Public behaviour that is missing or differs

| Tests | Failures | What is wrong |
| --- | --- | --- |
| `ReactDOMForm`, `ReactDOMFizzForm` | 8 | `ReactDOMForm` is `38/46` pass and `ReactDOMFizzForm` is **15/15** pass (100%): custom server `$$FORM_ACTION` serialization & `$ACTION_` hidden-input hydration, pre-hydration form submission replay (`$rfq`/`$rfr`), post-bubble `submit` dispatch, submitter exclusion for button `formAction`, urgent-vs-transition `useFormStatus()` lane separation (including `startTransition` inside `preventDefault`-ed `onSubmit`), deferred transition-scoped form resets, `startTransition` wrapping of form actions, `useActionState` queued action closure capture, sync-action pending state & fallback pre-warming inside transitions, `useFormStatus` action coercion & `preventDefault`-ed `onSubmit` guard, manual `form.submit()` error-URL guard, and auto-reset are implemented; remaining `ReactDOMForm` failures cover `happy-dom` `formdata` event omission, DEV/ErrorBoundary double-render log expectations, and sync `root.render` vs Fiber async timing |
| `ReactDOMServerSelectiveHydration`, `...Activity` | 6 | `ReactDOMServerSelectiveHydration` is `19/23` pass and `...Activity` is `18/20` pass (default selective hydration in `hydrateRoot` prioritizes discrete, continuous hover, and `unstable_scheduleHydration` targets, interrupts/forces hydration on sync, continuous, and default updates with context unwind and without contributing to max-update-depth, retries suspended root hydration on click, blocks propagation of unhydratable discrete events, replays continuous hover events after hydration including native dispatch when the target has left the root, and supports `unstable_createEventHandle`); remaining failures require mid-boundary Fiber yielding (4) or isolated per-reset Scheduler instances in the test harness (2) |
| `ReactDOMServerPartialHydration`, `...Activity` | 3 | `ReactDOMServerPartialHydration` is `70/72` pass and `...Activity` is `41/42` pass (`onHydrated`/`onDeleted` hydration callbacks, dehydrated boundary update blocking with deferred fallback, nested boundary marker matching, immediate root-mismatch client-render fallback, dehydrated boundary hiding on parent resuspend without hijacking already-hidden `<Activity>` nodes, queued dehydrated child updates under hidden/unsuspending parents, unwound hydration listener cleanup, dehydrated slice deletion on client updates, sibling insertion before dehydrated markers, `<!--$!-->` server-errored Suspense client-render recovery, extra-node Suspense/Activity-root mismatch detection, wrapperless Activity hydration-fallback recovery, parent Suspense fallback on suspended Activity mismatch, and `unstable_createEventHandle` are implemented); the 3 remaining failures (2 in `PartialHydration`, 1 in `...Activity`) require Fiber mid-render yielding / priority preemption (`waitFor` / `waitForPaint`) |
| `ReactDOMFizzShellHydration` | 0 | **12/12** pass (100%: trampolined deep SSR stack, Fizz streaming error bubbling, hidden `<Activity>` SSR skip, text hydration mismatch detection, class ErrorBoundary hydration recovery, early root update recovery, and full-root hydration-error client-render fallback with `onRecoverableError` cause) |
| `ReactDOMFizzSuspenseList`, `ReactDOMServerSuspense`, `ReactDOMSuspensePlaceholder` | 1 | `ReactDOMFizzSuspenseList` is **13/13** pass (100%: `forwards`, `backwards`, `unstable_legacy-backwards`, `together` including single-pass, `independent`, nested `SuspenseList` trees, and coalesced `$RC` timer reveal), `ReactDOMServerSuspense` is **10/10** pass (100%, including `ReactDOM.browser()`), and `ReactDOMSuspensePlaceholder` is `2/3` pass (only removed legacy `findDOMNode` remains) |
| `ReactDOMFizzSuspenseThrottle` | 0 | **12/12** pass (100%: SSR `unstable_suspenseThrottle`, per-boundary `unstable_throttle`, `$RG=300` default omitted when `300`, coalesced single-timer `$RC` queue, stylesheet-aware `$RC` completion wait, nested fallback visibility tracking `$RM`, and `prerenderToNodeStream` / `resumeToPipeableStream`) |
| `ReactDOMFizzSuppressHydrationWarning` | 0 | **12/12** pass (100%: preserves server HTML on `suppressHydrationWarning` with `dangerouslySetInnerHTML`) |
| `ReactDOMTestSelectors` | 0 | **37/37** pass (100%): `react-dom/unstable_testing` implements all 10 selector/query/rect/focus APIs (`createComponentSelector`, `createHasPseudoClassSelector`, `createRoleSelector`, `createTextSelector`, `createTestNameSelector`, `findAllNodes`, `findBoundingRects`, `focusWithin`, `getFindAllNodesFailureDescription`, `observeVisibleRects`) |

## Intentional differences

| Tests | Difference |
| --- | --- |
| Non-function listener (1) | ignored, not thrown at dispatch |
| Development warnings (most "mock called N times" failures in the server integration files) | the engine does not emit React's warnings |

## Harness or internals

`simulateEventDispatch`, `ReactDOMSelection` internals, and `happy-dom` `<noscript>` / `formdata` differences. All 28 upstream test files now load and execute (`0` load errors).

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
