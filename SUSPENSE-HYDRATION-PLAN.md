# Plan: yield while hydrating a long list inside one `<Suspense>` boundary

Status: built, then widened from lists to any element's children. Results are in `COMPATIBILITY.md`; client grew 1,010 B, full barrel 1,039 B, past the 900 B stop line below.

## Problem

Hydration yields between boundaries, never inside one. From `COMPATIBILITY.md` (not re-measured),
longest input block for 20,000 rows in one boundary: 74 ms vs React 19's 14 ms (270 vs 27 ms with
the CPU slowed 4x).

## Constraint

Mounting is synchronous recursion (`patchSingleChild` -> `mountNormalizedChild` -> `mountChildren`)
with shared state in module variables. There is no work loop to pause.

## Options

| Option | How | Verdict |
| --- | --- | --- |
| A. Resumable work loop | Explicit stack replaces recursion while hydrating | Every mount path is written twice. Size unmeasured, far above B |
| B. Deferred list tail | Hydrate the first chunk of a long list, finish the ancestors, hydrate the rest in later slices, commit once at the end | Recommended if we fix it |
| C. Throw to yield and replay | Reuse the Suspense retry | Rejected: ancestors re-run and lose state, so kept rows hold dead setters |
| D. Document only | Keep the split-into-boundaries workaround | Zero bytes, zero risk |

## Design (B)

Eligible lists, only while a boundary hydrates in the background:

1. an array that is the boundary's direct children (ends at the `<!--/$-->` marker), and
2. an array that is the whole content of one host element (ends at that element's last child).

Everything else hydrates in one go, as now.

- Hydrate 250 rows, save cursor, context, error boundary, effect and ref queues.
- The boundary stays in `pendingHydrations`. Later slices continue from the saved state, using the
  existing drain loop and its 5 ms budget.
- Effects, refs and `onHydrated` are held until the last row, so the boundary commits atomically.
- These finish the list synchronously first: an event inside the boundary, a state flush,
  `root.render`, `flushSync`, `unmount`.
- Suspending, mismatching or throwing mid-list discards the partial mount and takes the existing
  boundary path. Server HTML stays for a retry.

## Risks

- Code that walks the mounted tree must tolerate not-yet-filled rows. Not audited.
- Nested `<Suspense>` inside rows is queued before its parent commits.
- StrictMode effect replay, `Activity` and `SuspenseList` each need their own test.
- An update arriving mid-list makes that one task as long as today.

## Size cost

Measured by applying a non-working sketch to a copy of the reconciler and running
`scripts/check-bundle-size.mjs` (gzipped bytes):

| Bundle | Now | With sketch | Delta | Budget |
| --- | ---: | ---: | ---: | ---: |
| Browser client | 29,379 | 29,899 | +520 | 29,696 |
| Full DOM barrel | 33,542 | 34,079 | +537 | 33,792 |
| Server | 11,430 | 11,430 | 0 | 12,288 |

The sketch covers only shape 2 and omits parts of the event, update and error handling. Expect
600-900 B for the real change (an estimate). Budgets would go 29 -> 30 KB and 33 -> 34 KB.

## What it does not buy

- None of the 4 upstream mid-boundary tests. They need a yield after a single component, driven by
  React's mock scheduler; our harness stubs `unstable_shouldYield` to `false`, and the engine
  yields on wall-clock time.
- Deep non-list trees, or lists with sibling headers or footers inside the same element.

## Steps

1. Add a real-Chromium benchmark for both list shapes and reproduce 74 ms vs 14 ms. I found no
   script for those figures in `scripts/`.
2. Write failing tests: input handled mid-list; click in a waiting boundary fires once after full
   hydration; no handler before commit; parent layout effect sees every row ref; parent update,
   unmount, suspend and mismatch mid-list.
3. Implement behind the eligibility check.
4. Gate: all tests, conformance 771, lint, size.
5. Update the published sizes and `COMPATIBILITY.md`.

Stop and keep option D if the real change exceeds 900 B or the block stays above 20 ms.
