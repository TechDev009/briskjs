// What React 19 removed and React 18 class code still uses: legacy context and string refs.

export const EMPTY_OBJECT: Readonly<Record<string, unknown>> = Object.freeze({});

export const LEGACY_CONTEXT: unique symbol = Symbol("legacyContext");

interface RefOwner {
  refs: Readonly<Record<string, unknown>>;
  _sr?: Record<string, (value: unknown) => void>;
}

/** The class whose `render` is running: a string ref belongs to it, wherever the element ends up. */
export const classOwner: { c: object | null } = { c: null };

export function stringRef(owner: object, name: string): (value: unknown) => void {
  const host = owner as RefOwner;
  host._sr ??= {};
  // One callback per name, so a re-render does not detach and attach the ref again.
  host._sr[name] ??= (value) => {
    if (host.refs === EMPTY_OBJECT) host.refs = {};
    const refs = host.refs as Record<string, unknown>;
    if (value === null) delete refs[name];
    else refs[name] = value;
  };
  return host._sr[name];
}

/** The `contextTypes` keys, keeping `previous` while they are unchanged. */
export function readLegacyContext(
  types: object,
  contextMap: ReadonlyMap<symbol, unknown>,
  previous?: unknown,
): unknown {
  const all = contextMap.get(LEGACY_CONTEXT) as Record<string, unknown> | undefined;
  const before = previous as Record<string, unknown> | undefined;
  const next: Record<string, unknown> = {};
  let same = before !== undefined;
  for (const key in types) {
    next[key] = all?.[key];
    same &&= Object.is(before?.[key], next[key]);
  }
  return same ? before : next;
}

/** The arguments of a function component: React 18 adds legacy context if it asks for it. */
export function callWithContext(
  type: unknown,
  props: unknown,
  contextMap: ReadonlyMap<symbol, unknown>,
): unknown {
  const fn = type as ((props: unknown, context?: unknown) => unknown) & { contextTypes?: object };
  return fn.contextTypes === undefined
    ? fn(props)
    : fn(props, readLegacyContext(fn.contextTypes, contextMap));
}

export function withChildContext(
  contextMap: ReadonlyMap<symbol, unknown>,
  added: object,
): ReadonlyMap<symbol, unknown> {
  const all = contextMap.get(LEGACY_CONTEXT) as object | undefined;
  return new Map(contextMap).set(LEGACY_CONTEXT, { ...all, ...added });
}
