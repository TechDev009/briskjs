import {
  type FormStatus,
  createPortal,
  scheduleTransitionReset,
  useFormStatus,
} from "@graftdom/core";
import { createRoot, flushSync } from "./client.ts";
import { hydrateRoot } from "./hydrate.ts";
import { findDOMNode, hydrate, render, unmountComponentAtNode } from "./legacy.ts";
import {
  type PreinitOptions,
  preconnect,
  prefetchDNS,
  preinit,
  preinitModule,
  preload,
  preloadModule,
} from "./resources.ts";

export { createPortal, type FormStatus, useFormStatus };
export {
  type BlockListController,
  type BlockSlotTarget,
  createDomCompiledBlockFactory,
  createDomCompiledBlockListFactory,
} from "./block.ts";
export { type CreateRootOptions, createRoot, type DomRoot, flushSync } from "./client.ts";
export {
  type DevToolsRootEntry,
  type DevToolsRootHandle,
  type EngineDevToolsRenderer,
  type GlobalDevToolsHook,
  registerDevToolsRoot,
} from "./devtools.ts";
export { createDomHostConfig, type DomHostConfig } from "./dom-host.ts";
export { createDomEventBridge, type DomEventBridge, type DomEventHandler } from "./events.ts";
export {
  createHydrationEventQueue,
  type HydrationReplayController,
  hydrateRoot,
  hydrateRootWithReplay,
} from "./hydrate.ts";
export { findDOMNode, hydrate, render, unmountComponentAtNode } from "./legacy.ts";
export {
  type CrossOriginMode,
  type FetchPriority,
  insertStylesheetByPrecedence,
  preconnect,
  type PreconnectOptions,
  prefetchDNS,
  preinit,
  type PreinitOptions,
  preinitModule,
  type PreinitModuleOptions,
  preload,
  type PreloadOptions,
  preloadModule,
  type PreloadModuleOptions,
  type ResourceAs,
} from "./resources.ts";

export const version: string = "19.0.0";

import { isManagedForm } from "./dom-host.ts";

/** React 19 `requestFormReset(form)` imperatively resets a React-managed form element. */
export function requestFormReset(form: HTMLFormElement): void {
  if (!isManagedForm(form)) {
    throw new Error(
      "Invalid form element. requestFormReset must be passed a form that was rendered by React.",
    );
  }
  if (!scheduleTransitionReset(() => form.reset())) {
    form.reset();
  }
}

/** Compat helper: `@graftdom` already batches updates automatically. */
export function unstable_batchedUpdates<A extends readonly unknown[], R>(
  fn: (...args: A) => R,
  ...args: A
): R {
  return fn(...args);
}

/** React experimental `unstable_createEventHandle`: binds a DOM listener on a target. */
export function unstable_createEventHandle(
  type: string,
  options?: { readonly capture?: boolean },
): (target: EventTarget, callback: EventListener) => () => void {
  const capture = options?.capture === true;
  return (target, callback) => {
    target.addEventListener(type, callback, capture);
    return () => target.removeEventListener(type, callback, capture);
  };
}

export interface ReactDomDispatcher {
  readonly D: typeof prefetchDNS;
  readonly C: typeof preconnect;
  readonly L: typeof preload;
  readonly m: typeof preloadModule;
  readonly X: typeof preinit;
  readonly S: (href: string, precedence?: string, options?: PreinitOptions) => void;
  readonly M: typeof preinitModule;
}

export interface ReactDomInternals {
  readonly d: ReactDomDispatcher;
  readonly findDOMNode: typeof findDOMNode;
}

/** React 19 / Next.js 16 RSC Flight client hint dispatcher bridge. */
export const __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: ReactDomInternals = {
  findDOMNode,
  d: {
    D: prefetchDNS,
    C: preconnect,
    L: preload,
    m: preloadModule,
    X: preinit,
    S: (href, precedence, options) =>
      preinit(href, {
        ...options,
        as: "style",
        ...(precedence !== undefined ? { precedence } : {}),
      }),
    M: preinitModule,
  },
};

const BROWSER: PromiseLike<undefined> & {
  readonly status: "fulfilled";
  readonly value: undefined;
  readonly _b: 1;
} = Object.assign(Promise.resolve(undefined), {
  status: "fulfilled" as const,
  value: undefined,
  _b: 1 as const,
});

export const browser = (_reason?: unknown): PromiseLike<undefined> => BROWSER;

export interface ReactDomDefaultExport {
  readonly version: string;
  readonly browser: typeof browser;
  readonly createPortal: typeof createPortal;
  readonly findDOMNode: typeof findDOMNode;
  readonly hydrate: typeof hydrate;
  readonly render: typeof render;
  readonly unmountComponentAtNode: typeof unmountComponentAtNode;
  readonly createRoot: typeof createRoot;
  readonly hydrateRoot: typeof hydrateRoot;
  readonly flushSync: typeof flushSync;
  readonly useFormStatus: typeof useFormStatus;
  readonly requestFormReset: typeof requestFormReset;
  readonly unstable_batchedUpdates: typeof unstable_batchedUpdates;
  readonly unstable_createEventHandle: typeof unstable_createEventHandle;
  readonly prefetchDNS: typeof prefetchDNS;
  readonly preconnect: typeof preconnect;
  readonly preload: typeof preload;
  readonly preloadModule: typeof preloadModule;
  readonly preinit: typeof preinit;
  readonly preinitModule: typeof preinitModule;
  readonly __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: ReactDomInternals;
}

const ReactDomDefault: ReactDomDefaultExport = {
  version,
  browser,
  createPortal,
  createRoot,
  findDOMNode,
  hydrate,
  render,
  unmountComponentAtNode,
  hydrateRoot,
  flushSync,
  useFormStatus,
  requestFormReset,
  unstable_batchedUpdates,
  unstable_createEventHandle,
  prefetchDNS,
  preconnect,
  preload,
  preloadModule,
  preinit,
  preinitModule,
  __DOM_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE,
};

export default ReactDomDefault;
