# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**489 pass, 282 fail, 2 files do not load.** Reproduce the full failure list with:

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
| `ReactDOMForm` | 20 | Down from 21 (`26/46` pass): post-bubble `submit` dispatch, submitter exclusion for button `formAction`, `startTransition` wrapping of form actions, transition-scoped `scheduleTransitionReset` for `requestFormReset`, `useActionState` sync-action pending state inside transitions, `useFormStatus` action coercion & `preventDefault`-ed `onSubmit` guard, and auto-reset are implemented; remaining failures cover concurrent transition-lane pending interleaving, multi-form/external-input resets, 2 fail-closed security differences, and ErrorBoundary dev double-log / `happy-dom` quirks |
| `ReactDOMServerSelectiveHydration`, `...Activity` | 43 | No selective hydration: a root waits for everything that suspends, and events are not replayed |
| `ReactDOMServerPartialHydration`, `...Activity` | 90 | Same cause, plus per-boundary mismatch recovery and `SuspenseList` |
| `ReactDOMFizzSuspenseList`, `ReactDOMServerSuspense`, `ReactDOMSuspensePlaceholder` | 11 | SSR `renderSuspenseList` with decoupled `flushGate` is implemented (`7/13` pass, including `together` and default abort reason); remaining 6 are nested `SuspenseList` coordination, legacy backwards order, and `backwards` mount-order reveal timing, plus `ReactDOM.browser` and sibling pre-warming |
| `ReactDOMFizzSuspenseThrottle` | 9 | SSR `unstable_suspenseThrottle`, per-boundary `unstable_throttle`, `$RG` (omitted when `300`), and `$RC(b,s,g)` are implemented (`3/12` pass with sandboxed fake timers enabled by default for `ReactDOMServerIntegrationEnvironment` and inline script timer forwarding); remaining failures are batching matching sibling throttles, zero-throttle timer count (`0` vs `2`), nested default/visibility throttle timing, upstream `enableSuspenseThrottleConfig = false` assertions, and `prerenderToNodeStream` |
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
