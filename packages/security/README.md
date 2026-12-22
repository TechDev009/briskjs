# `@reactant/security`

Fail-closed security primitives for **Reactant**:

- URL scheme sanitization (`href`, `src`, `action`, `formAction`, `xlink:href`, `<object data>`)
- Prototype-pollution prop key blocking (`__proto__`, `constructor`, `prototype`)
- Fail-closed `dangerouslySetInnerHTML` enforcement requiring a configured Trusted Types / sanitizer policy

## Part of Reactant

See the root [README](../../README.md) and [SECURITY.md](../../SECURITY.md) for policy configuration and vulnerability reporting.

## License

MIT
