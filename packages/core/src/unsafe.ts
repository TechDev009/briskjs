/**
 * Audited escape-hatch module for runtime constructor bridges that TypeScript's
 * strict structural type system cannot express directly (ES5 `function` constructors
 * typed as ES6 `new (...)` class constructors for Babel-transpiled subclass compat).
 */
export function castCtor<T>(fn: object): T {
  return fn as unknown as T;
}
