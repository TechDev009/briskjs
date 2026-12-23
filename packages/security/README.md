# `@reactant/security`

Security primitives for **Reactant**:

- URL scheme sanitization (`href`, `src`, `action`, `formAction`, `xlink:href`, `<object data>`)
- Prototype-pollution prop key blocking (`__proto__`, `constructor`, `prototype`)
- Opt-in `dangerouslySetInnerHTML` lockdown (`allowRawHtml: false`) or sanitizing (`trustedHtmlSanitizer`). Raw HTML is allowed by default, as in React

## Part of Reactant

See the root [README](../../README.md) and [SECURITY.md](../../SECURITY.md) for policy configuration and vulnerability reporting.

## License

MIT
