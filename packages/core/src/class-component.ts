import { EMPTY_OBJECT } from "./legacy.ts";
import { castCtor } from "./unsafe.ts";

export interface ClassComponentStatic {
  getDerivedStateFromError?: (error: unknown) => Record<string, unknown> | null;
  getDerivedStateFromProps?: (
    props: Readonly<Record<string, unknown>>,
    state: Readonly<Record<string, unknown>>,
  ) => Record<string, unknown> | null;
  contextType?: { readonly _id: symbol; readonly _d: unknown };
  contextTypes?: object;
  childContextTypes?: object;
}

export type SetStatePartial =
  | Record<string, unknown>
  | ((
      prevState: Readonly<Record<string, unknown>>,
      props: Readonly<Record<string, unknown>>,
    ) => Record<string, unknown> | null)
  | null;

export interface ClassComponentUpdater {
  /** The first DOM node of the mounted instance, for `findDOMNode`. */
  dn?(): unknown;
  es(partial: SetStatePartial, callback?: () => void): void;
  ef(callback?: () => void): void;
}

const COMPONENT_PROTO_MARKER: symbol = Symbol.for("engine.classComponent");

export interface Component<
  TProps extends Record<string, unknown> = Record<string, unknown>,
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  refs: Readonly<Record<string, unknown>>;
  props: Readonly<TProps>;
  state: Readonly<TState>;
  context: unknown;
  _updater: ClassComponentUpdater | null;
  setState(
    partial:
      | Partial<TState>
      | ((prevState: Readonly<TState>, props: Readonly<TProps>) => Partial<TState> | null)
      | null,
    callback?: () => void,
  ): void;
  forceUpdate(callback?: () => void): void;
  shouldComponentUpdate?(nextProps: Readonly<TProps>, nextState: Readonly<TState>): boolean;
  componentWillMount?(): void;
  componentWillReceiveProps?(nextProps: Readonly<TProps>): void;
  componentWillUpdate?(nextProps: Readonly<TProps>, nextState: Readonly<TState>): void;
  getChildContext?(): object;
  UNSAFE_componentWillMount?(): void;
  UNSAFE_componentWillReceiveProps?(nextProps: Readonly<TProps>): void;
  UNSAFE_componentWillUpdate?(nextProps: Readonly<TProps>, nextState: Readonly<TState>): void;
  getSnapshotBeforeUpdate?(prevProps: Readonly<TProps>, prevState: Readonly<TState>): unknown;
  componentDidMount?(): void;
  componentDidUpdate?(
    prevProps: Readonly<TProps>,
    prevState: Readonly<TState>,
    snapshot?: unknown,
  ): void;
  componentWillUnmount?(): void;
  componentDidCatch?(error: unknown, info: { readonly componentStack: string }): void;
  render(): unknown;
}

export interface PureComponent<
  TProps extends Record<string, unknown> = Record<string, unknown>,
  TState extends Record<string, unknown> = Record<string, unknown>,
> extends Component<TProps, TState> {
  shouldComponentUpdate(nextProps: Readonly<TProps>, nextState: Readonly<TState>): boolean;
}

export interface ComponentConstructor {
  new <
    TProps extends Record<string, unknown> = Record<string, unknown>,
    TState extends Record<string, unknown> = Record<string, unknown>,
  >(
    props: Readonly<TProps>,
    context?: unknown,
  ): Component<TProps, TState>;
  readonly isReactComponent: symbol;
  readonly prototype: Component;
}

export interface PureComponentConstructor {
  new <
    TProps extends Record<string, unknown> = Record<string, unknown>,
    TState extends Record<string, unknown> = Record<string, unknown>,
  >(
    props: Readonly<TProps>,
    context?: unknown,
  ): PureComponent<TProps, TState>;
  readonly isReactComponent: symbol;
  readonly prototype: PureComponent;
}

// ES5 constructor functions so both ES6 `class extends` and Babel ES5 `_PureComponent.apply(this, arguments)` work.
function ComponentFn(
  this: Component<Record<string, unknown>, Record<string, unknown>>,
  props: Readonly<Record<string, unknown>>,
  context?: unknown,
): void {
  this.props = props;
  this.state = {};
  this.context = context;
  this.refs = EMPTY_OBJECT;
  this._updater = null;
}

ComponentFn.isReactComponent = ComponentFn.prototype.isReactComponent = COMPONENT_PROTO_MARKER;
ComponentFn.prototype.setState = function setState(
  this: Component<Record<string, unknown>, Record<string, unknown>>,
  partial: SetStatePartial,
  callback?: () => void,
): void {
  // As in React, a late response calling setState after unmount is ignored.
  this._updater?.es(partial, callback);
};
ComponentFn.prototype.forceUpdate = function forceUpdate(
  this: Component<Record<string, unknown>, Record<string, unknown>>,
  callback?: () => void,
): void {
  this._updater?.ef(callback);
};

export function shallowEqualRecords(
  a: Readonly<Record<string, unknown>>,
  b: Readonly<Record<string, unknown>>,
): boolean {
  if (Object.is(a, b)) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.hasOwn(b, key) || !Object.is(a[key], b[key])) return false;
  }
  return true;
}

function PureComponentFn(
  this: PureComponent<Record<string, unknown>, Record<string, unknown>>,
  props: Readonly<Record<string, unknown>>,
  context?: unknown,
): void {
  ComponentFn.call(this, props, context);
}

PureComponentFn.prototype = Object.create(ComponentFn.prototype);
PureComponentFn.prototype.constructor = PureComponentFn;
PureComponentFn.isReactComponent = PureComponentFn.prototype.isReactComponent =
  COMPONENT_PROTO_MARKER;
PureComponentFn.prototype.shouldComponentUpdate = function shouldComponentUpdate(
  this: PureComponent<Record<string, unknown>, Record<string, unknown>>,
  nextProps: Readonly<Record<string, unknown>>,
  nextState: Readonly<Record<string, unknown>>,
): boolean {
  return !shallowEqualRecords(this.props, nextProps) || !shallowEqualRecords(this.state, nextState);
};

export const Component: ComponentConstructor = castCtor<ComponentConstructor>(ComponentFn);
export const PureComponent: PureComponentConstructor =
  castCtor<PureComponentConstructor>(PureComponentFn);

export type ClassComponentCtor = (new (
  props: Readonly<Record<string, unknown>>,
  context?: unknown,
) => Component<Record<string, unknown>, Record<string, unknown>>) &
  ClassComponentStatic & {
    readonly isReactComponent?: symbol;
  };

export function isClassComponent(value: unknown): value is ClassComponentCtor {
  if (typeof value !== "function" || !("prototype" in value)) return false;
  const proto = value.prototype as { readonly isReactComponent?: symbol } | undefined;
  return (
    (value as ClassComponentCtor).isReactComponent === COMPONENT_PROTO_MARKER ||
    proto?.isReactComponent === COMPONENT_PROTO_MARKER
  );
}

export function resolveDefaultProps(
  ctor: ClassComponentCtor,
  props: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const defaults = (ctor as { readonly defaultProps?: Readonly<Record<string, unknown>> })
    .defaultProps;
  if (defaults === undefined) return props;
  const merged: Record<string, unknown> = { ...props };
  for (const key in defaults) {
    if (Object.hasOwn(defaults, key) && merged[key] === undefined) {
      merged[key] = defaults[key];
    }
  }
  return merged;
}

/** Applies queued `setState` arguments in order, each updater seeing the one before. */
export function mergeStatePartials(
  state: Readonly<Record<string, unknown>>,
  partials: readonly SetStatePartial[],
  props: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  let next = state;
  for (const partial of partials) {
    const value = typeof partial === "function" ? partial(next, props) : partial;
    if (value != null) next = Object.assign({}, next, value);
  }
  return next;
}
