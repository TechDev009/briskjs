# Security Policy

Security is a first-class invariant in `@briskjs/*`, not an opt-in plugin.

## Built-In Protections

- **`dangerouslySetInnerHTML` is NOT blocked by default:** As in React, raw HTML strings are injected unescaped. Passing untrusted input to it is an XSS vulnerability unless you lock it down as shown below.
- **Safe `<style>` text sink:** `<style>` elements write through safe text-node sinks rather than raw HTML parsing.
- **`javascript:` URLs are blocked:** in `href`, `src`, `action`, `formAction` and similar attributes, on client render, server render and hydration. As in React, the URL is replaced and rendering goes on. Other schemes, including `data:`, pass through unless you [restrict them](#restricting-url-schemes).
- **Strict TypeScript & audited unsafe boundary:** Production packages enforce zero `any`, zero non-null assertions, and confine any low-level casts to `packages/core/src/unsafe.ts`.

## Locking Down Raw HTML

Pass a `securityPolicy` to `createRoot`, `hydrateRoot`, and each server render call:

```ts
import { DEFAULT_SECURITY_POLICY } from "@briskjs/security";

const securityPolicy = { ...DEFAULT_SECURITY_POLICY, allowRawHtml: false };

createRoot(container, { securityPolicy });
renderToString(element, { securityPolicy });
```

- `allowRawHtml: false` makes every raw HTML string throw `SecurityViolationError`.
- `trustedHtmlSanitizer` runs all raw HTML through your sanitizer instead.
- The policy is per root and per render call. `createDomCompiledBlockFactory` does not inherit it; pass it a sink from `createSecuritySink(securityPolicy)`.

## Restricting URL Schemes

`STRICT_SECURITY_POLICY` allows `http`, `https`, `mailto`, `tel`, relative URLs and `data:image/` on `<img>`, and throws `SecurityViolationError` on anything else:

```ts
import { STRICT_SECURITY_POLICY } from "@briskjs/security";

createRoot(container, { securityPolicy: STRICT_SECURITY_POLICY });
renderToString(element, { securityPolicy: STRICT_SECURITY_POLICY });
```

- Add schemes with `allowedUrlSchemes`. With `strictThrowOnViolation: false` a refused URL becomes `about:blank`.
- The `preload`, `preinit` and `preconnect` family does not take a policy: it blocks `javascript:` only.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.0.x` (current pre-1.0) | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report suspected vulnerabilities privately through [GitHub private vulnerability reporting](https://github.com/TechDev009/briskjs/security/advisories/new) (**Security → Report a vulnerability**). Include:

1. Affected package(s) (`@briskjs/shared`, `@briskjs/security`, `@briskjs/core`, `@briskjs/dom`, `@briskjs/compat`, or `@briskjs/compiler`) and version.
2. Minimal reproduction steps or proof of concept.
3. Expected behavior vs. actual behavior and potential impact.

We aim to acknowledge reports within 48 hours and provide a remediation plan or fix timeline as soon as the issue is confirmed.
