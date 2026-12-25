# Contributing to BriskJS

Thank you for helping improve `@briskjs/*`. BriskJS is designed as a lean, security-hardened, drop-in React 18/19 replacement — every change is held to strict TypeScript, architecture, bundle-size, and conformance gates.

## Development Setup

```bash
git clone https://github.com/TechDev009/briskjs.git
cd briskjs
npm ci
npm run check
```

Requires Node.js 22+ and npm.

## Quality Gates

Every pull request must pass CI checks across all packages:

```bash
npm run check              # typecheck + biome + boundaries + clones + vitest + bundle size
npm run check:clones:prod  # enforces 0 duplicated blocks across packages/
npm run test:conformance   # upstream facebook/react DOM conformance regression floors
npm run pack:check         # verifies TypeScript build + dry-run npm tarballs
```

Individual commands:

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Project-reference `tsc -b tsconfig.json` |
| `npm run lint` | Biome lint & formatting check |
| `npm run lint:fix` | Auto-format and apply safe lint fixes |
| `npm run check:boundaries` | Enforces the acyclic SOLID package DAG |
| `npm run check:clones` | Checks code duplication across `packages/` and `harness/` |
| `npm run check:size` | Enforces gzipped bundle-size budgets |
| `npm run bench` | Head-to-head benchmark vs React 19 and Preact |

## Architecture Rules

Packages form a strict acyclic DAG enforced by `scripts/check-boundaries.mjs`:

```text
@briskjs/shared
  └── @briskjs/security
        └── @briskjs/core       (zero DOM lib dependency)
              ├── @briskjs/dom
              ├── @briskjs/compat
              └── @briskjs/compiler
```

- Never introduce cycles or cross-layer shortcuts.
- `@briskjs/core` must remain DOM-free so it runs cleanly across browser, server, and edge runtimes.

## Code Standards

- **Strict TypeScript:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `verbatimModuleSyntax`, and `isolatedDeclarations` are all enabled.
- **Zero escape hatches:** No `any`, no `@ts-ignore` / `@ts-expect-error`, no `!` non-null assertions, and no `as unknown as` outside the audited boundary in `packages/core/src/unsafe.ts`.
- **Zero production clones:** Keep shared helpers factored cleanly (`npm run check:clones:prod` must report 0 clones).
- **Security invariants:** Do not bypass HTML sink policy checks, safe `<style>` text sinks, or URL sanitization during render or hydration.
- **Bundle budgets:** Avoid unnecessary hot-path allocations or dependencies that push packages past `scripts/check-bundle-size.mjs` budgets.

## Testing & Compatibility

- Add targeted unit or dual-run tests under `harness/dual-run/src/` or package test files for behavior changes.
- When fixing React compatibility bugs, note which upstream conformance tests or public OSS component flows improve and run `npm run test:conformance`.
- Do not add private or proprietary app fixtures to the repository.

## Releasing

1. Set the new version in every `packages/*/package.json`, including the `@briskjs/*` dependency versions, then run `npm install` to update the lockfile.
2. Add the release to `CHANGELOG.md`.
3. Merge to `main`, then push a `vX.Y.Z` tag.

**Pushing the tag publishes to npm** (which cannot be undone) and creates the GitHub release. It needs an `NPM_TOKEN` secret with publish rights to the `@briskjs` npm scope. For a dry run, start the Publish workflow by hand and leave `dry_run` on.

## Submitting a Pull Request

1. Branch from `main` with a descriptive name (`fix/...`, `feat/...`, `docs/...`).
2. Keep commits focused and follow Conventional Commits (`fix(dom): ...`, `feat(core): ...`, `docs: ...`).
3. Ensure `npm run check` and `npm run check:clones:prod` pass locally before opening a PR.
