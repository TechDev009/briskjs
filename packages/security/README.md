# `@graftdom/security`

Security primitives for **Graftdom**:

- URL scheme sanitization (`href`, `src`, `action`, `formAction`, `xlink:href`, `<object data>`)
- Prototype-pollution prop key blocking (`__proto__`, `constructor`, `prototype`)
- Opt-in `dangerouslySetInnerHTML` lockdown (`allowRawHtml: false`) or sanitizing (`trustedHtmlSanitizer`). Raw HTML is allowed by default, as in React

## Part of Graftdom

See the root [README](../../README.md) and [SECURITY.md](../../SECURITY.md) for policy configuration and vulnerability reporting.

## License

MIT
