# Security Policy

Security is a first-class invariant in `@reactant/*`, not an opt-in plugin.

## Built-In Protections

- **Fail-closed `dangerouslySetInnerHTML`:** Raw HTML strings are rejected by default rather than injected directly into the DOM. Only explicitly vetted/trusted HTML values are accepted through `@reactant/security`.
- **Safe `<style>` text sink:** `<style>` elements write through safe text-node sinks rather than raw HTML parsing.
- **URL sanitization on render and hydration:** `href`, `src`, `action`, `formAction`, and similar URL attributes are sanitized against dangerous schemes (such as `javascript:`) during both client rendering and SSR hydration.
- **Strict TypeScript & audited unsafe boundary:** Production packages enforce zero `any`, zero non-null assertions, and confine any low-level casts to `packages/core/src/unsafe.ts`.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.0.x` (current pre-1.0) | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report suspected vulnerabilities privately using GitHub Security Advisories (**Security → Report a vulnerability** on the repository page). Include:

1. Affected package(s) (`@reactant/shared`, `@reactant/security`, `@reactant/core`, `@reactant/dom`, `@reactant/compat`, or `@reactant/compiler`) and version.
2. Minimal reproduction steps or proof of concept.
3. Expected behavior vs. actual behavior and potential impact.

We aim to acknowledge reports within 48 hours and provide a remediation plan or fix timeline as soon as the issue is confirmed.
