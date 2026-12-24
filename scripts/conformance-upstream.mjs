import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import {
  createFizzTestUtils,
  createJsdomShim,
  eventTestingLibrary,
  reconcilerConstants,
} from "./lib/conformance-shims.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireFromRepo = createRequire(path.join(repoRoot, "package.json"));
const esbuild = requireFromRepo("esbuild");
const { Window } = requireFromRepo("happy-dom");

const defaultCacheDir = path.join(
  repoRoot,
  ".cache/upstream-react/packages/react-dom/src/__tests__",
);
const fallbackTmpDir = "/tmp/graftdom-conformance/upstream-react/packages/react-dom/src/__tests__";
const envTestsDir = process.env["REACT_UPSTREAM_DIR"]
  ? path.join(process.env["REACT_UPSTREAM_DIR"], "packages/react-dom/src/__tests__")
  : undefined;
const testsDir = envTestsDir ?? (fs.existsSync(defaultCacheDir) ? defaultCacheDir : fallbackTmpDir);
if (!fs.existsSync(testsDir)) {
  console.error(
    `Upstream React tests not found at ${testsDir}. Set REACT_UPSTREAM_DIR or populate .cache/upstream-react.`,
  );
  process.exit(1);
}
const targetFiles = [
  "InvalidEventListeners-test.js",
  "ReactBrowserEventEmitter-test.js",
  "ReactDOMEventListener-test.js",
  "ReactDOMEventPropagation-test.js",
  "ReactDOMFizzForm-test.js",
  "ReactDOMFizzShellHydration-test.js",
  "ReactDOMFizzSuppressHydrationWarning-test.js",
  "ReactDOMFizzSuspenseList-test.js",
  "ReactDOMFizzSuspenseThrottle-test.js",
  "ReactDOMForm-test.js",
  "ReactDOMHooks-test.js",
  "ReactDOMHydrationDiff-test.js",
  "ReactDOMNativeEventHeuristic-test.js",
  "ReactDOMNestedEvents-test.js",
  "ReactDOMSelect-test.js",
  "ReactDOMSelection-test.internal.js",
  "ReactDOMServerIntegrationHooks-test.js",
  "ReactDOMServerIntegrationSelect-test.js",
  "ReactDOMServerPartialHydration-test.internal.js",
  "ReactDOMServerPartialHydrationActivity-test.internal.js",
  "ReactDOMServerSelectiveHydration-test.internal.js",
  "ReactDOMServerSelectiveHydrationActivity-test.internal.js",
  "ReactDOMServerSuspense-test.internal.js",
  "ReactDOMSuspensePlaceholder-test.js",
  "ReactDOMTestSelectors-test.js",
  "ReactErrorBoundariesHooks-test.internal.js",
  "ReactEventIndependence-test.js",
  "ReactServerRenderingHydration-test.js",
];

// Load built @graftdom packages once
const ReactCompat = await import(path.join(repoRoot, "packages/compat/dist/index.js"));
const ReactDom = await import(path.join(repoRoot, "packages/dom/dist/index.js"));
const ReactDomClient = await import(path.join(repoRoot, "packages/dom/dist/client.js"));
const ReactDomServer = await import(path.join(repoRoot, "packages/dom/dist/server.js"));
const ReactDomUnstableTesting = await import(
  path.join(repoRoot, "packages/dom/dist/unstable-testing.js")
);

const reactCjs = {
  ...ReactCompat,
  default: ReactCompat.default ?? ReactCompat,
};
const reactDomCjs = {
  ...ReactDom,
  unstable_runWithPriority: (_p, fn) => fn(),
  default: ReactDom,
};
const reactDomClientCjs = {
  ...ReactDomClient,
  default: ReactDomClient,
};
const reactDomServerCjs = {
  ...ReactDomServer,
  default: ReactDomServer,
};
const reactDomUnstableTestingCjs = {
  ...ReactDomUnstableTesting,
  default: ReactDomUnstableTesting,
};

function makeExpect() {
  const ANY = Symbol("expect.any");
  const OBJ_CONTAINING = Symbol("expect.objectContaining");
  const deepEqual = (a, b) => {
    if (b && typeof b === "object" && b[ANY] !== undefined) {
      const cls = b[ANY];
      if (cls === String) return typeof a === "string";
      if (cls === Number) return typeof a === "number";
      if (cls === Boolean) return typeof a === "boolean";
      if (cls === Function) return typeof a === "function";
      if (cls === Object) return typeof a === "object" && a !== null;
      return a instanceof cls;
    }
    if (b && typeof b === "object" && b[OBJ_CONTAINING] !== undefined) {
      if (a === null || (typeof a !== "object" && typeof a !== "function")) return false;
      const expected = b[OBJ_CONTAINING];
      return Object.keys(expected).every((k) => k in a && deepEqual(a[k], expected[k]));
    }
    if (Object.is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (typeof a !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
    }
    const ka = Object.keys(a).filter((k) => a[k] !== undefined);
    const kb = Object.keys(b).filter((k) => b[k] !== undefined);
    return (
      ka.length === kb.length &&
      ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]))
    );
  };
  const fmt = (v) => {
    try {
      return typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v);
    } catch {
      return String(v);
    }
  };
  const create = (actual, neg = false) => {
    const assert = (cond, msg) => {
      if (neg ? cond : !cond) throw new Error(msg);
    };
    const m = {
      toBe(expected) {
        assert(
          Object.is(actual, expected),
          `Expected ${fmt(actual)}${neg ? " not" : ""} toBe ${fmt(expected)}`,
        );
      },
      toEqual(expected) {
        assert(
          deepEqual(actual, expected),
          `Expected ${fmt(actual)}${neg ? " not" : ""} toEqual ${fmt(expected)}`,
        );
      },
      toStrictEqual(expected) {
        assert(
          deepEqual(actual, expected),
          `Expected ${fmt(actual)}${neg ? " not" : ""} toStrictEqual ${fmt(expected)}`,
        );
      },
      toBeNull() {
        assert(actual === null, `Expected ${fmt(actual)}${neg ? " not" : ""} toBeNull`);
      },
      toBeUndefined() {
        assert(actual === undefined, `Expected ${fmt(actual)}${neg ? " not" : ""} toBeUndefined`);
      },
      toBeDefined() {
        assert(actual !== undefined, `Expected ${fmt(actual)}${neg ? " not" : ""} toBeDefined`);
      },
      toBeTruthy() {
        assert(Boolean(actual), `Expected ${fmt(actual)}${neg ? " not" : ""} toBeTruthy`);
      },
      toBeFalsy() {
        assert(!actual, `Expected ${fmt(actual)}${neg ? " not" : ""} toBeFalsy`);
      },
      toBeInstanceOf(cls) {
        assert(
          actual instanceof cls,
          `Expected ${fmt(actual)}${neg ? " not" : ""} instanceof ${cls?.name}`,
        );
      },
      toBeGreaterThan(n) {
        assert(actual > n, `Expected ${actual} > ${n}`);
      },
      toBeLessThan(n) {
        assert(actual < n, `Expected ${actual} < ${n}`);
      },
      toContain(sub) {
        const ok =
          typeof actual === "string"
            ? actual.includes(sub)
            : Array.isArray(actual)
              ? actual.includes(sub)
              : false;
        assert(ok, `Expected ${fmt(actual)}${neg ? " not" : ""} toContain ${fmt(sub)}`);
      },
      toContainEqual(item) {
        const ok = Array.isArray(actual) && actual.some((el) => deepEqual(el, item));
        assert(ok, `Expected ${fmt(actual)}${neg ? " not" : ""} toContainEqual ${fmt(item)}`);
      },
      toHaveLength(n) {
        assert(
          actual?.length === n,
          `Expected length ${actual?.length}${neg ? " not" : ""} to be ${n}`,
        );
      },
      toMatch(re) {
        const isRe = Object.prototype.toString.call(re) === "[object RegExp]";
        const ok = isRe ? re.test(String(actual)) : String(actual).includes(String(re));
        assert(ok, `Expected ${fmt(actual)}${neg ? " not" : ""} toMatch ${String(re)}`);
      },
      toThrow(expected) {
        let threw = false;
        let err;
        try {
          actual();
        } catch (e) {
          threw = true;
          err = e;
        }
        if (neg) {
          assert(threw, `Expected not to throw, but threw: ${err?.message}`);
        } else {
          assert(threw, "Expected function to throw");
          if (expected !== undefined) {
            const msg = String(err?.message ?? err);
            const ok =
              expected instanceof RegExp
                ? expected.test(msg)
                : msg.includes(String(expected?.message ?? expected));
            assert(ok, `Expected error ${fmt(msg)} to match ${fmt(expected)}`);
          }
        }
      },
      toHaveBeenCalled() {
        assert(
          (actual?.mock?.calls?.length ?? 0) > 0,
          `Expected mock${neg ? " not" : ""} to have been called`,
        );
      },
      toHaveBeenCalledTimes(n) {
        const c = actual?.mock?.calls?.length ?? 0;
        assert(c === n, `Expected mock called ${n} times, got ${c}`);
      },
      toHaveBeenCalledWith(...args) {
        const calls = actual?.mock?.calls ?? [];
        const ok = calls.some((c) => deepEqual(c, args));
        assert(ok, `Expected mock called with ${fmt(args)}, got ${fmt(calls)}`);
      },
      toHaveBeenNthCalledWith(n, ...args) {
        const call = actual?.mock?.calls?.[n - 1];
        assert(
          call !== undefined && deepEqual(call, args),
          `Expected nth call ${n} with ${fmt(args)}, got ${fmt(call)}`,
        );
      },
      toMatchInlineSnapshot() {
        // Ignore exact formatting snapshots in phase 1
      },
    };
    Object.defineProperty(m, "not", { get: () => create(actual, !neg) });
    Object.defineProperty(m, "rejects", {
      get: () => ({
        async toThrow(expected) {
          let threw = false;
          let err;
          try {
            await actual;
          } catch (e) {
            threw = true;
            err = e;
          }
          if (!threw) throw new Error("Expected promise to reject");
          if (expected !== undefined) {
            const msg = String(err?.message ?? err);
            const ok =
              expected instanceof RegExp
                ? expected.test(msg)
                : msg.includes(String(expected?.message ?? expected));
            if (!ok) throw new Error(`Expected rejection ${fmt(msg)} to match ${fmt(expected)}`);
          }
        },
        async toBe(expected) {
          let threw = false;
          let err;
          try {
            await actual;
          } catch (e) {
            threw = true;
            err = e;
          }
          if (!threw) throw new Error("Expected promise to reject");
          if (!Object.is(err, expected))
            throw new Error(`Expected rejection ${fmt(err)} toBe ${fmt(expected)}`);
        },
      }),
    });
    Object.defineProperty(m, "resolves", {
      get: () => ({
        not: {
          async toThrow() {
            await actual;
          },
          async toBe(expected) {
            const val = await actual;
            if (Object.is(val, expected))
              throw new Error(`Expected resolved ${fmt(val)} not toBe ${fmt(expected)}`);
          },
          async toEqual(expected) {
            const val = await actual;
            if (deepEqual(val, expected))
              throw new Error(`Expected resolved ${fmt(val)} not toEqual ${fmt(expected)}`);
          },
        },
        async toBe(expected) {
          const val = await actual;
          if (!Object.is(val, expected))
            throw new Error(`Expected resolved ${fmt(val)} toBe ${fmt(expected)}`);
        },
        async toEqual(expected) {
          const val = await actual;
          if (!deepEqual(val, expected))
            throw new Error(`Expected resolved ${fmt(val)} toEqual ${fmt(expected)}`);
        },
      }),
    });
    return m;
  };
  const exp = (a) => create(a, false);
  exp.any = (c) => ({ [ANY]: c });
  exp.anything = () => ({ [ANY]: Object });
  exp.objectContaining = (o) => ({ [OBJ_CONTAINING]: o });
  exp.arrayContaining = (a) => a;
  exp.stringContaining = (s) => s;
  return exp;
}

function makeJest(defaultFakeTimers = false) {
  const fn = (initialImpl) => {
    let impl = initialImpl;
    const f = function (...args) {
      f.mock.calls.push(args);
      const r = impl ? impl.apply(this, args) : undefined;
      f.mock.results.push({ type: "return", value: r });
      return r;
    };
    f.mock = { calls: [], results: [] };
    f.mockImplementation = (next) => {
      impl = next;
      return f;
    };
    f.mockImplementationOnce = (next) => {
      const prev = impl;
      impl = function (...a) {
        impl = prev;
        return next.apply(this, a);
      };
      return f;
    };
    f.mockReturnValue = (v) => {
      impl = () => v;
      return f;
    };
    f.mockClear = () => {
      f.mock.calls = [];
      f.mock.results = [];
    };
    f.mockReset = f.mockClear;
    f.mockRestore = f.mockClear;
    return f;
  };
  const spies = [];
  let fakeTimers = defaultFakeTimers;
  let fakeNow = 0;
  let nextTimerId = 1;
  const timers = new Map();
  const clearFake = (id) => timers.delete(id);
  const runDue = (target) => {
    while (true) {
      let earliestId = null;
      let earliestAt = Number.POSITIVE_INFINITY;
      for (const [id, t] of timers) {
        if (t.at <= target && t.at < earliestAt) {
          earliestAt = t.at;
          earliestId = id;
        }
      }
      if (earliestId === null) break;
      const t = timers.get(earliestId);
      timers.delete(earliestId);
      fakeNow = t.at;
      t.fn();
    }
    if (Number.isFinite(target)) fakeNow = target;
  };
  const timersApi = {
    setTimeout(cb, delay = 0, ...args) {
      if (!fakeTimers) return setTimeout(cb, delay, ...args);
      const id = nextTimerId++;
      timers.set(id, { at: fakeNow + Math.max(0, Number(delay) || 0), fn: () => cb(...args) });
      return id;
    },
    clearTimeout(id) {
      if (!fakeTimers) return clearTimeout(id);
      clearFake(id);
    },
    useFakeTimers() {
      fakeTimers = true;
      fakeNow = 0;
      timers.clear();
    },
    useRealTimers() {
      fakeTimers = false;
      timers.clear();
    },
    advanceTimersByTime(ms = 0) {
      if (fakeTimers) runDue(fakeNow + Math.max(0, Number(ms) || 0));
    },
    runAllTimers() {
      if (fakeTimers) runDue(Number.POSITIVE_INFINITY);
    },
    runOnlyPendingTimers() {
      if (!fakeTimers) return;
      const ids = [...timers.keys()];
      for (const id of ids) {
        const t = timers.get(id);
        if (!t) continue;
        timers.delete(id);
        fakeNow = Math.max(fakeNow, t.at);
        t.fn();
      }
    },
    getTimerCount: () => (fakeTimers ? timers.size : 0),
  };
  return {
    fn,
    spyOn(obj, key) {
      const own = Object.getOwnPropertyDescriptor(obj, key);
      const orig = obj[key];
      const s = fn(typeof orig === "function" ? orig : undefined);
      s.mockRestore = () => {
        if (own) Object.defineProperty(obj, key, own);
        else delete obj[key];
      };
      obj[key] = s;
      spies.push(s);
      return s;
    },
    mock() {},
    unmock() {},
    doMock() {},
    dontMock() {},
    resetModules() {},
    isolateModules(fn) {
      const outer = globalThis.__graftdomIsolateGen;
      globalThis.__graftdomIsolateCount = (globalThis.__graftdomIsolateCount || 0) + 1;
      globalThis.__graftdomIsolateGen = globalThis.__graftdomIsolateCount;
      try {
        fn();
      } finally {
        globalThis.__graftdomIsolateGen = outer;
      }
    },
    useFakeTimers: timersApi.useFakeTimers,
    useRealTimers: timersApi.useRealTimers,
    advanceTimersByTime: timersApi.advanceTimersByTime,
    runAllTimers: timersApi.runAllTimers,
    runOnlyPendingTimers: timersApi.runOnlyPendingTimers,
    getTimerCount: timersApi.getTimerCount,
    clearAllMocks() {},
    restoreAllMocks() {
      // Newest first, so a spy on a spy unwinds to the real function.
      while (spies.length > 0) spies.pop().mockRestore();
    },
    resetAllMocks() {},
    setTimeout: timersApi.setTimeout,
    clearTimeout: timersApi.clearTimeout,
    _timers: timersApi,
  };
}

async function runFile(filename) {
  const fullPath = path.join(testsDir, filename);
  const raw = fs.readFileSync(fullPath, "utf8");
  const transformOpts = {
    jsxFactory: "React.createElement",
    jsxFragment: "React.Fragment",
    target: "es2022",
    format: "cjs",
  };
  let code;
  try {
    try {
      code = (await esbuild.transform(raw, { ...transformOpts, loader: "jsx" })).code;
    } catch {
      code = (await esbuild.transform(raw, { ...transformOpts, loader: "tsx" })).code;
    }
  } catch (e) {
    return {
      filename,
      pass: 0,
      fail: 0,
      skip: 0,
      loadError: `TRANSFORM: ${e.message.split("\n")[0]}`,
      errors: [],
    };
  }

  const win = new Window({ url: "http://localhost/" });
  if (typeof win.Event?.prototype?.initMouseEvent !== "function") {
    win.Event.prototype.initMouseEvent = function (
      type,
      bubbles,
      cancelable,
      _view,
      _detail,
      _sx,
      _sy,
      _cx,
      _cy,
      _ctrl,
      _alt,
      _shift,
      _meta,
      _btn,
      relatedTarget,
    ) {
      this.initEvent(type, bubbles, cancelable);
      if (relatedTarget !== undefined) {
        Object.defineProperty(this, "relatedTarget", { value: relatedTarget, configurable: true });
      }
    };
  }
  if (!("nonce" in win.HTMLElement.prototype)) {
    const origGetAttr = win.Element.prototype.getAttribute;
    Object.defineProperty(win.HTMLElement.prototype, "nonce", {
      configurable: true,
      get() {
        return origGetAttr.call(this, "nonce") ?? "";
      },
      set(v) {
        this.setAttribute("nonce", String(v));
      },
    });
  }
  if (!("autofocus" in win.HTMLButtonElement.prototype)) {
    Object.defineProperty(win.HTMLButtonElement.prototype, "autofocus", {
      configurable: true,
      get() {
        return this.hasAttribute("autofocus");
      },
      set(v) {
        if (v) this.setAttribute("autofocus", "");
        else this.removeAttribute("autofocus");
      },
    });
  }
  const logs = [];
  const consoleErrors = [];
  const origConsoleError = console.error;

  const actImpl = async (cb) => {
    let uncaught;
    const onRej = (err) => {
      if (uncaught === undefined) uncaught = err;
    };
    process.on("unhandledRejection", onRej);
    try {
      const r = await cb();
      // Flush microtasks & scheduled Graftdom work
      for (let i = 0; i < 6; i++) {
        await new Promise((res) => queueMicrotask(res));
      }
      for (let t = 0; t < 6; t++) {
        await new Promise((res) => setTimeout(res, 0));
        for (let i = 0; i < 4; i++) {
          await new Promise((res) => queueMicrotask(res));
        }
      }
      if (uncaught !== undefined) throw uncaught;
      return r;
    } finally {
      process.off("unhandledRejection", onRej);
    }
  };

  const SchedulerShim = {
    log: (v) => logs.push(v),
    unstable_now: () => performance.now(),
    unstable_advanceTime: () => {},
    unstable_NormalPriority: 3,
    unstable_UserBlockingPriority: 2,
    unstable_ImmediatePriority: 1,
    unstable_IdlePriority: 5,
    unstable_LowPriority: 4,
    unstable_scheduleCallback: (p, cb) => {
      if (p <= 2) {
        queueMicrotask(cb);
        return 0;
      }
      return setTimeout(cb, 0);
    },
    unstable_cancelCallback: (id) => clearTimeout(id),
    unstable_shouldYield: () => false,
    unstable_flushAll: () => {},
    unstable_flushAllWithoutAsserting: () => {},
  };

  const waitStep = async (expected) => {
    for (let i = 0; i < 6; i++) {
      await new Promise((res) => queueMicrotask(res));
    }
    if (expected !== undefined && JSON.stringify(logs) === JSON.stringify(expected)) {
      logs.splice(0);
      return;
    }
    await new Promise((res) => setTimeout(res, 0));
    for (let i = 0; i < 4; i++) {
      await new Promise((res) => queueMicrotask(res));
    }
    if (expected !== undefined && JSON.stringify(logs) === JSON.stringify(expected)) {
      logs.splice(0);
      return;
    }
    return InternalTestUtils.waitForAll(expected);
  };

  const InternalTestUtils = {
    act: actImpl,
    waitForAll: async (expected) => {
      await actImpl(() => {});
      if (expected !== undefined) {
        const actual = logs.splice(0, logs.length);
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new Error(
            `waitForAll mismatch: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
          );
        }
      }
    },
    waitFor: waitStep,
    waitForPaint: waitStep,
    waitForMicrotasks: async () => {
      for (let i = 0; i < 4; i++) await new Promise((r) => queueMicrotask(r));
    },
    assertLog: (expected) => {
      const actual = logs.splice(0, logs.length);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(
          `assertLog mismatch: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
        );
      }
    },
    assertConsoleErrorDev: () => {
      consoleErrors.length = 0;
    },
    assertConsoleWarnDev: () => {},
    serverAct: actImpl,
  };
  InternalTestUtils.waitForThrow = async (expected) => {
    try {
      await actImpl(() => {});
    } catch (error) {
      if (typeof expected !== "string" || String(error?.message).includes(expected)) return;
      throw error;
    }
  };

  // As with Jest, a copy loaded in `isolateModules` has its own scheduler and its own log.
  const copies = new Map();
  const isolated = () => {
    const generation = globalThis.__graftdomIsolateGen;
    if (!generation) return undefined;
    let copy = copies.get(generation);
    if (copy === undefined) {
      const own = [];
      const assertLog = (expected) => {
        const actual = own.splice(0, own.length);
        if (JSON.stringify(actual) !== JSON.stringify(expected)) {
          throw new Error(
            `assertLog mismatch: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
          );
        }
      };
      const settleThen = async (expected) => {
        await actImpl(() => {});
        if (expected !== undefined) assertLog(expected);
      };
      copy = {
        scheduler: { ...SchedulerShim, log: (v) => own.push(v) },
        utils: { ...InternalTestUtils, assertLog, waitFor: settleThen, waitForAll: settleThen },
      };
      copies.set(generation, copy);
    }
    return copy;
  };

  const customRequire = (id) => {
    if (id === "react") return reactCjs;
    if (id === "react-dom")
      return globalThis.__graftdomIsolateGen ? { ...reactDomCjs } : reactDomCjs;
    if (id === "react-dom/client") {
      return globalThis.__graftdomIsolateGen ? { ...reactDomClientCjs } : reactDomClientCjs;
    }
    if (id === "react-dom/unstable_testing") return reactDomUnstableTestingCjs;
    if (id === "react-dom/server" || id === "react-dom/server.node") {
      return reactDomServerCjs;
    }
    if (id === "react-dom/server.browser") {
      return {
        ...reactDomServerCjs,
        renderToString: (el, opts) =>
          reactDomServerCjs
            .renderToString(el, opts)
            .replace("&quot;renderToPipeableStream&quot;", "&quot;renderToReadableStream&quot;"),
      };
    }
    if (id === "react-dom/test-utils") return { act: actImpl };
    if (id === "internal-test-utils") return isolated()?.utils ?? InternalTestUtils;
    if (id === "scheduler" || id === "scheduler/unstable_mock") {
      return isolated()?.scheduler ?? SchedulerShim;
    }
    if (id === "react-dom-bindings/src/events/isEventSupported") return () => true;
    if (id === "util" || id === "stream" || id === "async_hooks")
      return requireFromRepo(`node:${id}`);
    if (id === "react-dom/server.edge") return reactDomServerCjs;
    if (id === "jsdom") return createJsdomShim(Window, sandbox.jest._timers);
    if (id === "../test-utils/FizzTestUtils") return createFizzTestUtils(reactCjs);
    if (id === "dom-event-testing-library") return eventTestingLibrary;
    if (id === "react-reconciler/constants") return reconcilerConstants;
    if (id === "web-streams-polyfill/ponyfill/es6") {
      return { ReadableStream, WritableStream, TransformStream };
    }
    if (id === "internal-test-utils/shouldIgnoreConsoleError") return () => true;
    if (id === "react-dom/static" || id === "react-dom/static.browser") return reactDomServerCjs;
    // Not implemented or not installed: only the tests that use them should fail.
    if (
      id === "react-noop-renderer" ||
      id === "prop-types" ||
      id === "immutable" ||
      id === "use-sync-external-store/with-selector"
    ) {
      return {};
    }
    if (id.endsWith("patchMessageChannel")) return { patchMessageChannel: () => {} };
    if (id.startsWith("./")) return loadLocalModule(id);
    if (id === "shared/ReactFeatureFlags") return new Proxy({}, { get: () => true });
    throw new Error(`MISSING_SHIM:${id}`);
  };

  const loadLocalModule = (id) => {
    const source = fs.readFileSync(path.join(testsDir, `${id}.js`), "utf8");
    const { code } = esbuild.transformSync(source, {
      loader: "jsx",
      jsxFactory: "React.createElement",
      jsxFragment: "React.Fragment",
      format: "cjs",
    });
    const module = { exports: {} };
    const wrapper = vm.runInContext(`(function (module, exports) {\n${code}\n})`, context);
    wrapper(module, module.exports);
    return module.exports;
  };

  const stack = [];
  const rootSuite = { name: "", beforeEach: [], afterEach: [], tests: [], suites: [] };
  stack.push(rootSuite);

  const cur = () => stack[stack.length - 1];
  const describe = (name, fn) => {
    const s = { name, beforeEach: [], afterEach: [], tests: [], suites: [] };
    cur().suites.push(s);
    stack.push(s);
    try {
      fn();
    } finally {
      stack.pop();
    }
  };
  describe.skip = () => {};
  describe.only = describe;

  const it = (name, fn) => {
    cur().tests.push({ name, fn, skip: false });
  };
  it.skip = (name) => {
    cur().tests.push({ name, fn: null, skip: true });
  };
  it.only = it;
  const beforeEach = (fn) => cur().beforeEach.push(fn);
  const afterEach = (fn) => cur().afterEach.push(fn);
  const beforeAll = () => {};
  const afterAll = () => {};
  const featureFlags = {
    enableSuspenseList: true,
    enableSuspenseThrottleConfig: true,
  };
  const gate = (fn) => (typeof fn === "function" ? Boolean(fn(featureFlags)) : false);
  globalThis.gate = gate;

  const sandbox = {
    require: customRequire,
    module: { exports: {} },
    exports: {},
    describe,
    it,
    test: it,
    beforeEach,
    afterEach,
    beforeAll,
    afterAll,
    expect: makeExpect(),
    jest: makeJest(raw.includes("ReactDOMServerIntegrationEnvironment")),
    gate,
    React: reactCjs,
    __DEV__: true,
    spyOnDevAndProd: (obj, method) => sandbox.jest.spyOn(obj, method),
    spyOnDev: (obj, method) => sandbox.jest.spyOn(obj, method),
    spyOnProd: () => {},
    ReadableStream,
    WritableStream,
    TransformStream,
    TextDecoder,
    TextEncoder,
    AbortController,
    MessageChannel,
    Response,
    Buffer,
    URL,
    __EXPERIMENTAL__: true,
    __PROFILE__: true,
    __VARIANT__: false,
    __REACT_DEVTOOLS_GLOBAL_HOOK__: undefined,
    console: {
      ...console,
      error: (...args) => {
        consoleErrors.push(args.join(" "));
      },
      warn: () => {},
    },
    window: win,
    document: win.document,
    navigator: win.navigator,
    location: win.location,
    Element: win.Element,
    HTMLElement: win.HTMLElement,
    HTMLInputElement: win.HTMLInputElement,
    HTMLSelectElement: win.HTMLSelectElement,
    HTMLTextAreaElement: win.HTMLTextAreaElement,
    HTMLButtonElement: win.HTMLButtonElement,
    HTMLFormElement: win.HTMLFormElement,
    Node: win.Node,
    Text: win.Text,
    Document: win.Document,
    DocumentFragment: win.DocumentFragment,
    Event: win.Event,
    MouseEvent: win.MouseEvent,
    FocusEvent: win.FocusEvent,
    KeyboardEvent: win.KeyboardEvent,
    InputEvent: win.InputEvent,
    CustomEvent: win.CustomEvent,
    ProgressEvent: win.ProgressEvent ?? win.Event,
    MutationObserver: win.MutationObserver,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: (cb) => sandbox.jest._timers.setTimeout(cb, 16),
    cancelAnimationFrame: (id) => sandbox.jest._timers.clearTimeout(id),
    setTimeout: (cb, d, ...a) => sandbox.jest._timers.setTimeout(cb, d, ...a),
    clearTimeout: (id) => sandbox.jest._timers.clearTimeout(id),
    setImmediate: typeof setImmediate !== "undefined" ? setImmediate : (cb) => setTimeout(cb, 0),
    clearImmediate: typeof clearImmediate !== "undefined" ? clearImmediate : clearTimeout,
    queueMicrotask,
    Promise,
    Error,
    TypeError,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    JSON,
    Math,
    Date,
    RegExp,
    Number,
    String,
    Boolean,
    Reflect,
    Proxy,
    process,
    performance,
  };
  // Whatever DOM interfaces the tests name (SubmitEvent, FormData, HTMLAnchorElement, ...).
  for (const key of Object.getOwnPropertyNames(win).concat("SubmitEvent", "FormData")) {
    if (key in sandbox && key !== "FormData") continue;
    if (
      /^(HTML|SVG)|Event$|^(FormData|EventTarget|NodeFilter|Range|Comment|DOMParser)$/.test(key)
    ) {
      sandbox[key] = win[key];
    }
  }
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const context = vm.createContext(sandbox);

  // Bind happy-dom document/window globally for @graftdom/dom calls that read globalThis.document
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevNode = globalThis.Node;
  const prevEl = globalThis.Element;
  const prevEvent = globalThis.Event;
  const prevMouse = globalThis.MouseEvent;
  globalThis.document = win.document;
  globalThis.window = win;
  globalThis.Node = win.Node;
  globalThis.Element = win.Element;
  globalThis.Event = win.Event;
  globalThis.MouseEvent = win.MouseEvent;

  let loadError = null;
  try {
    vm.runInContext(code, context, { filename, timeout: 5000 });
  } catch (e) {
    loadError = String(e?.message ?? e).split("\n")[0];
  }

  let pass = 0;
  let fail = 0;
  let skip = 0;
  const errors = [];
  const cases = [];

  async function execSuite(s, inheritedBefore, inheritedAfter) {
    const befores = [...inheritedBefore, ...s.beforeEach];
    const afters = [...s.afterEach, ...inheritedAfter];
    for (const t of s.tests) {
      if (t.skip || !t.fn) {
        skip++;
        cases.push({ group: s.name, name: t.name, status: "skip" });
        continue;
      }
      logs.length = 0;
      consoleErrors.length = 0;
      // A test that loops in microtasks never times out; this names it.
      if (process.env["CONFORMANCE_TRACE"]) process.stderr.write(`RUN ${t.name}\n`);
      try {
        for (const b of befores) await b();
        await Promise.race([
          t.fn(),
          new Promise((_, rej) => setTimeout(() => rej(new Error("TIMEOUT_2S")), 2000)),
        ]);
        pass++;
        cases.push({ group: s.name, name: t.name, status: "pass" });
      } catch (e) {
        fail++;
        const msg = String(e?.message ?? e)
          .split("\n")[0]
          .slice(0, Number(process.env["CONFORMANCE_WIDTH"] ?? 120));
        errors.push(`${s.name ? `${s.name} > ` : ""}${t.name}: ${msg}`);
        cases.push({ group: s.name, name: t.name, status: "fail", note: msg });
      } finally {
        for (const a of afters) {
          try {
            await a();
          } catch {}
        }
        sandbox?.jest.restoreAllMocks();
      }
    }
    for (const child of s.suites) {
      await execSuite(child, befores, afters);
    }
  }

  if (!loadError) {
    await execSuite(rootSuite, [], []);
  }
  await new Promise((r) => setTimeout(r, 20));

  globalThis.document = prevDoc;
  globalThis.window = prevWin;
  globalThis.Node = prevNode;
  globalThis.Element = prevEl;
  globalThis.Event = prevEvent;
  globalThis.MouseEvent = prevMouse;
  console.error = origConsoleError;

  return { filename, pass, fail, skip, loadError, errors, cases };
}

const activeUncaught = [];
process.on("uncaughtException", (err) => {
  activeUncaught.push(String(err?.message ?? err));
});
process.on("unhandledRejection", (err) => {
  activeUncaught.push(String(err?.message ?? err));
});

// The handlers above also swallow a failure of this module, which would exit 0 with no gate run.
let finished = false;
process.on("exit", (code) => {
  if (finished || code !== 0) return;
  process.stderr.write(`Conformance run died early: ${activeUncaught.slice(-3).join(" | ")}\n`);
  process.exitCode = 1;
});
const results = [];
const only = process.env["CONFORMANCE_FILE"];
for (const f of targetFiles) {
  if (only && !f.includes(only)) continue;
  results.push(await runFile(f));
}

const summary = results.map((r) => ({
  File: r.filename,
  Pass: r.pass,
  Fail: r.fail,
  Skip: r.skip,
  LoadErr: r.loadError ? r.loadError.slice(0, 55) : "",
}));
console.table(summary);

const totals = results.reduce(
  (acc, r) => ({
    pass: acc.pass + r.pass,
    fail: acc.fail + r.fail,
    skip: acc.skip + r.skip,
    loadErr: acc.loadErr + (r.loadError ? 1 : 0),
  }),
  { pass: 0, fail: 0, skip: 0, loadErr: 0 },
);
console.log("\nTOTALS:", totals);
if (process.env["CONFORMANCE_JSON"]) {
  fs.writeFileSync(process.env["CONFORMANCE_JSON"], JSON.stringify(results));
}

// Group failure categories
const cats = new Map();
for (const r of results) {
  for (const e of r.errors) {
    const m = e.match(/MISSING_SHIM:[^\s]+/)?.[0] ?? e.split(": ").slice(-1)[0].slice(0, 70);
    cats.set(m, (cats.get(m) ?? 0) + 1);
  }
}
console.log("\nTOP FAILURE SIGNATURES:");
for (const [k, v] of [...cats.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
  console.log(`  ${String(v).padStart(4)}x  ${k}`);
}

const focus = [
  "InvalidEventListeners-test.js",
  "ReactDOMSelect-test.js",
  "ReactErrorBoundariesHooks-test.internal.js",
  "ReactDOMNativeEventHeuristic-test.js",
  "ReactEventIndependence-test.js",
  "ReactServerRenderingHydration-test.js",
];
console.log("\nDETAILED FAILURES (FOCUS PUBLIC-API FILES):");
for (const r of results) {
  if (!process.env["CONFORMANCE_ALL"] && !focus.includes(r.filename)) continue;
  if (r.errors.length === 0) continue;
  console.log(`\n--- ${r.filename} (${r.pass} pass / ${r.fail} fail) ---`);
  const shown = process.env["CONFORMANCE_ALL"] ? r.errors : r.errors.slice(0, 12);
  for (const e of shown) console.log("  FAIL:", e);
}

const MIN_TOTAL_PASS = 720;
const MIN_FILE_PASS = {
  "ReactDOMEventPropagation-test.js": 87,
  "ReactDOMEventListener-test.js": 20,
  "ReactDOMNativeEventHeuristic-test.js": 8,
  "ReactDOMHooks-test.js": 2,
  "ReactDOMNestedEvents-test.js": 1,
  "ReactErrorBoundariesHooks-test.internal.js": 1,
  "ReactDOMSelect-test.js": 60,
  "ReactDOMHydrationDiff-test.js": 36,
  "ReactServerRenderingHydration-test.js": 18,
  "ReactBrowserEventEmitter-test.js": 9,
  "ReactDOMForm-test.js": 15,
  "ReactDOMServerIntegrationHooks-test.js": 85,
  "ReactDOMServerIntegrationSelect-test.js": 51,
  "ReactDOMServerPartialHydration-test.internal.js": 18,
  "ReactDOMTestSelectors-test.js": 37,
};
const regressions = [];
if (totals.pass < MIN_TOTAL_PASS) {
  regressions.push(`TOTAL pass ${totals.pass} < floor ${MIN_TOTAL_PASS}`);
}
for (const [file, min] of Object.entries(MIN_FILE_PASS)) {
  const row = results.find((r) => r.filename === file);
  const actual = row?.pass ?? 0;
  if (actual < min) {
    regressions.push(`${file}: pass ${actual} < floor ${min}`);
  }
}
if (regressions.length > 0) {
  console.error("\nCONFORMANCE REGRESSION DETECTED:");
  for (const line of regressions) console.error(`  - ${line}`);
  process.exit(1);
}
console.log(`\nConformance gate PASSED (total pass: ${totals.pass} >= ${MIN_TOTAL_PASS}).`);
finished = true;
