import { EngineInvariantError } from "@reactant/shared";
import { castCtor } from "./unsafe.ts";

export interface ClassComponentStatic {
  getDerivedStateFromError?: (error: unknown) => Record<string, unknown> | null;
  getDerivedStateFromProps?: (
    props: Readonly<Record<string, unknown>>,
    state: Readonly<Record<string, unknown>>,
  ) => Record<string, unknown> | null;
  contextType?: { readonly _id: symbol; readonly _defaultValue: unknown };
}

export type SetStatePartial =
  | Record<string, unknown>
  | ((
      prevState: Readonly<Record<string, unknown>>,
      props: Readonly<Record<string, unknown>>,
    ) => Record<string, unknown> | null)
  | null;

export interface ClassComponentUpdater {
  enqueueSetState(
    instance: Component<Record<string, unknown>, Record<string, unknown>>,
    partial: SetStatePartial,
  ): void;
  enqueueForceUpdate(
    instance: Component<Record<string, unknown>, Record<string, unknown>>,
    callback?: () => void,
  ): void;
}

const COMPONENT_PROTO_MARKER: symbol = Symbol.for("engine.classComponent");

export interface Component<
  TProps extends Record<string, unknown> = Record<string, unknown>,
  TState extends Record<string, unknown> = Record<string, unknown>,
> {
  props: Readonly<TProps>;
  state: Readonly<TState>;
  context: unknown;
  _updater: ClassComponentUpdater | null;
  setState(
    partial:
      | Partial<TState>
      | ((prevState: Readonly<TState>, props: Readonly<TProps>) => Partial<TState> | null)
      | null,
  ): void;
  forceUpdate(callback?: () => void): void;
  shouldComponentUpdate?(nextProps: Readonly<TProps>, nextState: Readonly<TState>): boolean;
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
  this._updater = null;
}

ComponentFn.isReactComponent = COMPONENT_PROTO_MARKER;
ComponentFn.prototype.isReactComponent = COMPONENT_PROTO_MARKER;
ComponentFn.prototype.setState = function setState(
  this: Component<Record<string, unknown>, Record<string, unknown>>,
  partial: SetStatePartial,
): void {
  if (this._updater === null) {
    throw new EngineInvariantError("Cannot call setState on an unmounted class component.");
  }
  this._updater.enqueueSetState(this, partial);
};
ComponentFn.prototype.forceUpdate = function forceUpdate(
  this: Component<Record<string, unknown>, Record<string, unknown>>,
  callback?: () => void,
): void {
  if (this._updater === null) return;
  this._updater.enqueueForceUpdate(this, callback);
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
PureComponentFn.isReactComponent = COMPONENT_PROTO_MARKER;
PureComponentFn.prototype.isReactComponent = COMPONENT_PROTO_MARKER;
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
