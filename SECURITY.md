# Security Policy

Security is a first-class invariant in `@graftdom/*`, not an opt-in plugin.

## Built-In Protections

- **`dangerouslySetInnerHTML` is NOT blocked by default:** As in React, raw HTML strings are injected unescaped. Passing untrusted input to it is an XSS vulnerability unless you lock it down as shown below.
- **Safe `<style>` text sink:** `<style>` elements write through safe text-node sinks rather than raw HTML parsing.
- **URL sanitization on render and hydration:** `href`, `src`, `action`, `formAction`, and similar URL attributes are sanitized against dangerous schemes (such as `javascript:`) during both client rendering and SSR hydration.
- **Strict TypeScript & audited unsafe boundary:** Production packages enforce zero `any`, zero non-null assertions, and confine any low-level casts to `packages/core/src/unsafe.ts`.

## Locking Down Raw HTML

Pass a `securityPolicy` to `createRoot`, `hydrateRoot`, and each server render call:

```ts
import { DEFAULT_SECURITY_POLICY } from "@graftdom/security";

const securityPolicy = { ...DEFAULT_SECURITY_POLICY, allowRawHtml: false };

createRoot(container, { securityPolicy });
renderToString(element, { securityPolicy });
```

- `allowRawHtml: false` makes every raw HTML string throw `SecurityViolationError`.
- `trustedHtmlSanitizer` runs all raw HTML through your sanitizer instead.
- The policy is per root and per render call. `createDomCompiledBlockFactory` does not inherit it; pass it a sink from `createSecuritySink(securityPolicy)`.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.0.x` (current pre-1.0) | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report suspected vulnerabilities privately using GitHub Security Advisories (**Security → Report a vulnerability** on the repository page). Include:

1. Affected package(s) (`@graftdom/shared`, `@graftdom/security`, `@graftdom/core`, `@graftdom/dom`, `@graftdom/compat`, or `@graftdom/compiler`) and version.
2. Minimal reproduction steps or proof of concept.
3. Expected behavior vs. actual behavior and potential impact.

We aim to acknowledge reports within 48 hours and provide a remediation plan or fix timeline as soon as the issue is confirmed.
