# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**673 pass, 125 fail, 0 files fail to load.** Reproduce the full failure list with:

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
| `ReactDOMForm`, `ReactDOMFizzForm` | 12 | `ReactDOMForm` is `34/46` pass and `ReactDOMFizzForm` is **15/15** pass (100%): custom server `$$FORM_ACTION` serialization & `$ACTION_` hidden-input hydration, pre-hydration form submission replay (`$rfq`/`$rfr`), post-bubble `submit` dispatch, submitter exclusion for button `formAction`, urgent-vs-transition `useFormStatus()` lane separation, deferred transition-scoped form resets, `startTransition` wrapping of form actions, `useActionState` sync-action pending state & fallback pre-warming inside transitions, `useFormStatus` action coercion & `preventDefault`-ed `onSubmit` guard, and auto-reset are implemented; remaining `ReactDOMForm` failures cover 1 intentional fail-closed raw HTML sink difference, `happy-dom` `formdata` event omission, ErrorBoundary / `useActionState` double-log expectations, and manual `form.submit()` error URL |
| `ReactDOMServerSelectiveHydration`, `...Activity` | 19 | `ReactDOMServerSelectiveHydration` is `12/23` pass and `...Activity` is `12/20` pass (opt-in `deferHydration` prioritizes discrete, continuous hover, and `unstable_scheduleHydration` targets, blocks propagation of unhydratable discrete events, replays continuous hover events after hydration, and supports `unstable_createEventHandle`); remaining failures require concurrent render interruption/context unwinding |
| `ReactDOMServerPartialHydration`, `...Activity` | 23 | `ReactDOMServerPartialHydration` is `51/72` pass and `...Activity` is `40/42` pass (`onHydrated`/`onDeleted` hydration callbacks, dehydrated boundary hiding on parent resuspend with ref detach/restore, unwound hydration listener cleanup, dehydrated slice deletion on client updates, sibling insertion before dehydrated markers, `<!--$!-->` server-errored Suspense client-render recovery, extra-node Suspense/Activity-root mismatch detection, wrapperless Activity hydration-fallback recovery, parent Suspense fallback on suspended Activity mismatch, and `unstable_createEventHandle` are implemented); the 2 remaining `...Activity` failures require Fiber mid-render yielding / priority preemption (`waitFor`) |
| `ReactDOMFizzShellHydration` | 0 | **12/12** pass (100%: trampolined deep SSR stack, Fizz streaming error bubbling, hidden `<Activity>` SSR skip, text hydration mismatch detection, class ErrorBoundary hydration recovery, early root update recovery, and full-root hydration-error client-render fallback with `onRecoverableError` cause) |
| `ReactDOMFizzSuspenseList`, `ReactDOMServerSuspense`, `ReactDOMSuspensePlaceholder` | 2 | `ReactDOMFizzSuspenseList` is **13/13** pass (100%: `forwards`, `backwards`, `unstable_legacy-backwards`, `together` including single-pass, `independent`, nested `SuspenseList` trees, and coalesced `$RC` timer reveal), `ReactDOMServerSuspense` is `9/10` pass (only `ReactDOM.browser` remains), and `ReactDOMSuspensePlaceholder` is `2/3` pass (only removed legacy `findDOMNode` remains) |
| `ReactDOMFizzSuspenseThrottle` | 0 | **12/12** pass (100%: SSR `unstable_suspenseThrottle`, per-boundary `unstable_throttle`, `$RG=300` default omitted when `300`, coalesced single-timer `$RC` queue, stylesheet-aware `$RC` completion wait, nested fallback visibility tracking `$RM`, and `prerenderToNodeStream` / `resumeToPipeableStream`) |
| `ReactDOMFizzSuppressHydrationWarning` | 1 | `11/12` pass: only the intentional fail-closed raw HTML (`dangerouslySetInnerHTML`) refusal remains |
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
`ReactDOMSelection` internals, and happy-dom's missing `nonce`
property. All 28 upstream test files now load and execute (`0` load errors).

## Known limits no upstream test reports

- Hydration that suspends and never resolves leaves the whole root without listeners.
- An insertion anchor owned by another library and removed mid-commit falls back to appending.
- In a portal container such as `document.body`, an event on a node React did not render still
  reaches the portal's React ancestors.
- A checkbox's `onChange` runs after `onInput`; React runs it first.
- React repeats enter handlers when a portal container is `document.body`; this engine runs
  them once.
