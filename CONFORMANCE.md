# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**551 pass, 220 fail, 2 files do not load.** Reproduce the full failure list with:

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
| `ReactDOMForm` | 12 | Down from 21 (`34/46` pass): post-bubble `submit` dispatch, submitter exclusion for button `formAction`, urgent-vs-transition `useFormStatus()` lane separation, deferred transition-scoped form resets, `startTransition` wrapping of form actions, `useActionState` sync-action pending state & fallback pre-warming inside transitions, `useFormStatus` action coercion & `preventDefault`-ed `onSubmit` guard, and auto-reset are implemented; remaining failures cover 1 intentional fail-closed raw HTML sink difference, `happy-dom` `formdata` event omission, ErrorBoundary / `useActionState` double-log expectations, and manual `form.submit()` error URL |
| `ReactDOMServerSelectiveHydration`, `...Activity` | 19 | `ReactDOMServerSelectiveHydration` is `12/23` pass and `...Activity` is `12/20` pass (opt-in `deferHydration` prioritizes discrete, continuous hover, and `unstable_scheduleHydration` targets, blocks propagation of unhydratable discrete events, replays continuous hover events after hydration, and supports `unstable_createEventHandle`); remaining failures require concurrent render interruption/context unwinding |
| `ReactDOMServerPartialHydration`, `...Activity` | 68 | `ReactDOMServerPartialHydration` is `32/72` pass and `...Activity` is `14/42` pass (`onHydrated`/`onDeleted` hydration callbacks, dehydrated boundary hiding on parent resuspend, dehydrated slice deletion on client updates, sibling insertion before dehydrated markers, and `unstable_createEventHandle` are implemented) |
| `ReactDOMFizzSuspenseList`, `ReactDOMServerSuspense`, `ReactDOMSuspensePlaceholder` | 14 | `ReactDOMSuspensePlaceholder` is now `2/3` pass (hiding/restoring timed-out DOM elements and text nodes fixed; only removed legacy `findDOMNode` remains). SSR `renderSuspenseList` coordinates nested `SuspenseList` trees, nested `<Suspense>` inside elements, `unstable_legacy-backwards`, and decoupled `flushGate` (`2/13` pass with default `$RG=300` because `ReactDOMFizzSuspenseList-test.js` never advances timers in `serverAct`); remaining items are `$RC is not defined` on nested siblings in the harness and `ReactDOM.browser` |
| `ReactDOMFizzSuspenseThrottle` | 4 | SSR `unstable_suspenseThrottle`, per-boundary `unstable_throttle`, `$RG=300` default (omitted when `300`), coalesced single-timer `$RC` queue, and nested fallback visibility tracking (`$RM`) are implemented (`8/12` pass); remaining 4 are upstream `enableSuspenseThrottleConfig = false` assertions (3) and `prerenderToNodeStream` (1) |
| `ReactDOMFizzSuppressHydrationWarning` | 1 | Down from 12 (`11/12` pass): only remaining failure is the intentional fail-closed raw HTML refusal |
| `ReactDOMTestSelectors` | 37 | `react-dom/unstable_testing` is not implemented |

## Intentional differences

| Tests | Difference |
| --- | --- |
| Raw HTML sinks (Select, HydrationDiff, hydration) | `dangerouslySetInnerHTML` needs a Trusted Types or sanitizer policy |
| Composition and `beforeinput` across nested roots (4) | events follow DOM order; React runs the inner root first |
| Non-function listener (1) | ignored, not thrown at dispatch |
| Development warnings (most "mock called N times" failures in the server integration files) | the engine does not emit React's warnings |

## Harness or internals

`ReactSharedInternals.H` (10, server hooks), `simulateEventDispatch`,
`ReactDOMSelection` internals, happy-dom's missing `nonce`
property, and two files that do not load (`FizzForm`: `patchMessageChannel`;
`FizzShellHydration`: transform error).

## Known limits no upstream test reports

- Hydration that suspends and never resolves leaves the whole root without listeners.
- An insertion anchor owned by another library and removed mid-commit falls back to appending.
- In a portal container such as `document.body`, an event on a node React did not render still
  reaches the portal's React ancestors.
- A checkbox's `onChange` runs after `onInput`; React runs it first.
- React repeats enter handlers when a portal container is `document.body`; this engine runs
  them once.
