# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**474 pass, 297 fail, 2 files do not load.** Reproduce the full failure list with:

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
| `ReactDOMForm` | 21 | Post-bubble `submit` dispatch (`preventDefault` blocks action), submitter exclusion for button `formAction`, async action-before-pending order, `useFormStatus` action coercion & `preventDefault`-ed `onSubmit` guard, auto-reset, and managed-form `requestFormReset` validation are implemented; 11 real remaining failures cover transition-scoped `form.reset()`, `useActionState` sync pending state, and wrapping form actions in `startTransition` (plus 2 fail-closed security differences and 8 harness/`happy-dom`/ErrorBoundary quirks) |
| `ReactDOMServerSelectiveHydration`, `...Activity` | 43 | No selective hydration: a root waits for everything that suspends, and events are not replayed |
| `ReactDOMServerPartialHydration`, `...Activity` | 90 | Same cause, plus per-boundary mismatch recovery and `SuspenseList` |
| `ReactDOMFizzSuspenseList`, `ReactDOMServerSuspense`, `ReactDOMSuspensePlaceholder` | 18 | `SuspenseList` / `unstable_SuspenseList` are exported from `@reactant/compat` (eliminating `got undefined` errors), but SSR `renderSuspenseList` fallback/reveal ordering is not implemented (`0/13`), plus `ReactDOM.browser` and sibling pre-warming |
| `ReactDOMFizzSuspenseThrottle` | 12 | SSR `unstable_suspenseThrottle`, per-boundary `unstable_throttle`, `$RG`, and `$RC(b,s,g)` are implemented; upstream tests gate on `enableSuspenseThrottleConfig = false` in the harness (so they assert `$RG` is absent), plus `prerenderToNodeStream` / `jest.getTimerCount` harness limits |
| `ReactDOMFizzSuppressHydrationWarning` | 5 | Down from 12 (`7/12` pass): exact React 19 mismatch message emitted once per `hydrate()` and `suppressHydrationWarning` skips text overwrite; remaining 5 are 1 fail-closed raw HTML refusal, 3 `getVisibleChildren` props-shape mismatches, and 1 text-to-element mismatch |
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
`unstable_createEventHandle`, `ReactDOMSelection` internals, happy-dom's missing `nonce`
property, and two files that do not load (`FizzForm`: `patchMessageChannel`;
`FizzShellHydration`: transform error).

## Known limits no upstream test reports

- Hydration that suspends and never resolves leaves the whole root without listeners.
- An insertion anchor owned by another library and removed mid-commit falls back to appending.
- There is no 300 ms reveal throttle, so fallbacks are replaced sooner than in React.
- In a portal container such as `document.body`, an event on a node React did not render still
  reaches the portal's React ancestors.
- A checkbox's `onChange` runs after `onInput`; React runs it first.
- React repeats enter handlers when a portal container is `document.body`; this engine runs
  them once.
