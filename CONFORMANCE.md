# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**766 pass, 32 fail, 0 files fail to load** across 28 upstream files (**16 files at 100% pass**).
Reproduce the full failure list with:

```sh
CONFORMANCE_ALL=1 CONFORMANCE_WIDTH=2000 npm run test:conformance
```

Each remaining failure was reproduced against React 19.3.1 in Chromium, or re-run with only its log
or warning count relaxed. `site/failures.ts` holds the reason for each test name, shown on the
website's Tests page.

| Kind | Tests | Can affect an app |
| --- | ---: | --- |
| Same screen, different timing or render count | 14 | no visible difference |
| `findDOMNode` not provided | 2 | React 18 code that calls it |
| Missing development warning | 7 | no |
| Test setup, not the runtime | 7 | no |
| Imports React internals | 2 | no |

None of the 32 is a known bug. An earlier version of this file called blocked tests "harness limits" without running them.
Running them exposed real bugs (lost errors, DOM order after self-updates, hydration with
Suspense). Treat an unrun test as unknown.

## Suite-by-suite status

| Suite | Pass / Fail | Notes |
| --- | ---: | --- |
| 16 suites at 100% pass | `328 / 0` | `ReactDOMEventPropagation` (`92/0`), `ReactDOMSelect` (`61/0`), `ReactDOMHydrationDiff` (`39/0`), `ReactDOMTestSelectors` (`37/0`), `ReactDOMFizzForm` (`15/0`), `ReactDOMFizzSuspenseList` (`13/0`), `ReactDOMFizzShellHydration` (`12/0`), `ReactDOMFizzSuppressHydrationWarning` (`12/0`), `ReactDOMFizzSuspenseThrottle` (`12/0`), `ReactBrowserEventEmitter` (`10/0`), `ReactDOMServerSuspense` (`10/0`), `ReactDOMNativeEventHeuristic` (`8/0`), `ReactEventIndependence` (`3/0`), `ReactDOMHooks` (`2/0`), `ReactDOMNestedEvents` (`1/0`), `ReactErrorBoundariesHooks` (`1/0`) |
| `ReactDOMServerIntegrationHooks` | `138 / 3` | 3 DEV-only warning counts (`useRef` inside `useReducer` server throw is fixed) |
| `ReactDOMServerPartialHydration` | `70 / 2` | 1 synchronous `hydrateRoot` log order, 1 hidden `<Activity>` hydrated at once |
| `ReactDOMServerIntegrationSelect` | `67 / 4` | 4 DEV-only warning counts |
| `ReactDOMServerPartialHydrationActivity` | `41 / 1` | 1 synchronous `hydrateRoot` log order |
| `ReactDOMForm` | `38 / 8` | 6 render-count logs, 1 sync throw timing, 1 `happy-dom` `formdata` |
| `ReactServerRenderingHydration` | `23 / 1` | 1 `happy-dom` `<noscript>` parsing difference |
| `ReactDOMEventListener` | `20 / 4` | 2 `simulateEventDispatch`, 1 `findDOMNode`, 1 `selectionchange` test-order state |
| `ReactDOMServerSelectiveHydration` | `20 / 3` | 2 mid-boundary yielding, 1 hover replayed a step early |
| `ReactDOMServerSelectiveHydrationActivity` | `18 / 2` | 2 mid-boundary yielding |
| `ReactDOMSuspensePlaceholder` | `2 / 1` | 1 removed `findDOMNode` |
| `InvalidEventListeners` | `1 / 1` | 1 error `happy-dom` does not report; Chromium matches React |
| `ReactDOMSelection` | `0 / 2` | 2 private `ReactDOMSelection` shim |

The pass count also depends on one harness leniency:

- `assertConsoleErrorDev` accepts a missing warning. Requiring one dropped the total to 719 when it stood at 765.

## Known limits no upstream test reports

- Hydration that suspends and never resolves leaves the whole root without listeners.
- An insertion anchor owned by another library and removed mid-commit falls back to appending.
- In a portal container such as `document.body`, an event on a node React did not render still
  reaches the portal's React ancestors.
- A checkbox's `onChange` runs after `onInput`; React runs it first.
- React repeats enter handlers when a portal container is `document.body`; this engine runs
  them once.
