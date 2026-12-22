# Upstream conformance triage

`npm run test:conformance` runs React's own `react-dom` tests against this engine:
**250 pass, 195 fail, 9 files do not load.** Reproduce the full failure list with:

```sh
CONFORMANCE_ALL=1 CONFORMANCE_WIDTH=2000 npm run test:conformance
```

A failure here is one of three things: the harness cannot run the test, the behaviour differs
on purpose, or the engine is missing something.

## Harness limits (not engine behaviour) - 139 failures

| Tests | Count | Cause |
| --- | --- | --- |
| `ReactDOMServerPartialHydration`, `...Activity` | 114 | need `react-reconciler/constants` |
| `ReactDOMFizzSuppressHydrationWarning` | 12 | need `jsdom` |
| `ReactDOMSelection` | 2 | import a React internal module |
| Event batching across roots | 2 | `simulateEventDispatch` is not provided |
| `select` "should not throw ... without children" | 2 | the runner's `toThrow` mishandles async functions |
| `onSubmit`, nonce, `autoFocus={false}`, `noscript` | 5 | `SubmitEvent`, `jest`, `nonce`, `autofocus` or `<noscript>` parsing are missing from happy-dom or the runner |
| Error thrown in a handler | 1 | strict `toEqual` on the happy-dom `ErrorEvent` |
| `selectionchange` subscribed once | 1 | the runner shares one document across tests |

`ReactDOMServerPartialHydration` is the largest blind spot: **selective hydration has not been
checked against React's tests at all.** The repo's own hydration tests cover far less.

The 9 files that do not load need `FizzTestUtils`, `ReactDOMServerIntegrationTestUtils`,
`dom-event-testing-library`, or use syntax the runner cannot transform (includes all
`ReactDOMForm` and Fizz form tests).

## Intentional differences - 16 failures

| Tests | Count | Difference |
| --- | --- | --- |
| Raw HTML sinks | 5 | `dangerouslySetInnerHTML` needs a Trusted Types or sanitizer policy |
| Composition and `beforeinput` across nested roots | 4 | events follow DOM order; React runs the inner root first |
| Non-function listener | 1 | ignored, not thrown at dispatch |
| Suspense sibling pre-warming | 2 | suspended siblings are not rendered ahead of time |
| `findDOMNode` | 2 | legacy API removed in React 19 |
| "server used renderToString" hydration message | 2 | the client reports its own errors, two instead of one |

## Not implemented - 40 failures

| Tests | Count | Gap |
| --- | --- | --- |
| `ReactDOMTestSelectors` | 37 | `react-dom/unstable_testing` |
| `ReactDOM.browser` | 2 | not implemented |
| `SuspenseList` | 1 | not implemented (now reports `Element type is invalid`) |
