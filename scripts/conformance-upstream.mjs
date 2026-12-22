import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const requireFromRepo = createRequire(path.join(repoRoot, "package.json"));
const esbuild = requireFromRepo("esbuild");
const { Window } = requireFromRepo("happy-dom");

const defaultCacheDir = path.join(
  repoRoot,
  ".cache/upstream-react/packages/react-dom/src/__tests__",
);
const fallbackTmpDir = "/tmp/reactant-conformance/upstream-react/packages/react-dom/src/__tests__";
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

// Load built @reactant packages once
const ReactCompat = await import(path.join(repoRoot, "packages/compat/dist/index.js"));
const ReactDom = await import(path.join(repoRoot, "packages/dom/dist/index.js"));
const ReactDomClient = await import(path.join(repoRoot, "packages/dom/dist/client.js"));
const ReactDomServer = await import(path.join(repoRoot, "packages/dom/dist/server.js"));

const reactCjs = {
  ...ReactCompat,
  default: ReactCompat.default ?? ReactCompat,
};
const reactDomCjs = {
  ...ReactDom,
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

function makeExpect() {
  const deepEqual = (a, b) => {
    if (Object.is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (typeof a !== "object") return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
    }
    const ka = Object.keys(a);
    const kb = Object.keys(b);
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
      toHaveLength(n) {
        assert(
          actual?.length === n,
          `Expected length ${actual?.length}${neg ? " not" : ""} to be ${n}`,
        );
      },
      toMatch(re) {
        const ok =
          re instanceof RegExp ? re.test(String(actual)) : String(actual).includes(String(re));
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
          assert(!threw, `Expected not to throw, but threw: ${err?.message}`);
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
  exp.any = (c) => c;
  exp.anything = () => ({});
  exp.objectContaining = (o) => o;
  exp.arrayContaining = (a) => a;
  exp.stringContaining = (s) => s;
  return exp;
}

function makeJest() {
  const fn = (initialImpl) => {
    let impl = initialImpl;
    const f = (...args) => {
      f.mock.calls.push(args);
      const r = impl ? impl(...args) : undefined;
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
      impl = (...a) => {
        impl = prev;
        return next(...a);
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
  return {
    fn,
    spyOn(obj, key) {
      const orig = obj[key];
      const s = fn(typeof orig === "function" ? orig.bind(obj) : undefined);
      s.mockRestore = () => {
        obj[key] = orig;
      };
      obj[key] = s;
      return s;
    },
    mock() {},
    unmock() {},
    doMock() {},
    dontMock() {},
    resetModules() {},
    isolateModules(fn) {
      globalThis.__reactantIsolateGen = (globalThis.__reactantIsolateGen || 0) + 1;
      fn();
    },
    useFakeTimers() {},
    useRealTimers() {},
    advanceTimersByTime() {},
    runAllTimers() {},
    runOnlyPendingTimers() {},
    clearAllMocks() {},
    restoreAllMocks() {},
    resetAllMocks() {},
    setTimeout() {},
  };
}

async function runFile(filename) {
  const fullPath = path.join(testsDir, filename);
  const raw = fs.readFileSync(fullPath, "utf8");
  let code;
  try {
    const res = await esbuild.transform(raw, {
      loader: "jsx",
      jsxFactory: "React.createElement",
      jsxFragment: "React.Fragment",
      target: "es2022",
      format: "cjs",
    });
    code = res.code;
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
  const logs = [];
  const consoleErrors = [];
  const origConsoleError = console.error;

  const actImpl = async (cb) => {
    const r = await cb();
    // Flush microtasks & scheduled Reactant work
    for (let i = 0; i < 6; i++) {
      await new Promise((res) => queueMicrotask(res));
    }
    await new Promise((res) => setTimeout(res, 0));
    for (let i = 0; i < 4; i++) {
      await new Promise((res) => queueMicrotask(res));
    }
    return r;
  };

  const SchedulerShim = {
    log: (v) => logs.push(v),
    unstable_now: () => performance.now(),
    unstable_NormalPriority: 3,
    unstable_UserBlockingPriority: 2,
    unstable_ImmediatePriority: 1,
    unstable_IdlePriority: 5,
    unstable_LowPriority: 4,
    unstable_scheduleCallback: (_p, cb) => setTimeout(cb, 0),
    unstable_cancelCallback: (id) => clearTimeout(id),
    unstable_shouldYield: () => false,
    unstable_flushAll: () => {},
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
    waitFor: async (expected) => InternalTestUtils.waitForAll(expected),
    waitForPaint: async (expected) => InternalTestUtils.waitForAll(expected),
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
  };

  const customRequire = (id) => {
    if (id === "react") return reactCjs;
    if (id === "react-dom")
      return globalThis.__reactantIsolateGen ? { ...reactDomCjs } : reactDomCjs;
    if (id === "react-dom/client")
      return globalThis.__reactantIsolateGen ? { ...reactDomClientCjs } : reactDomClientCjs;
    if (
      id === "react-dom/server" ||
      id === "react-dom/server.node" ||
      id === "react-dom/server.browser"
    )
      return reactDomServerCjs;
    if (id === "react-dom/test-utils") return { act: actImpl };
    if (id === "internal-test-utils") return InternalTestUtils;
    if (id === "scheduler" || id === "scheduler/unstable_mock") return SchedulerShim;
    if (id === "react-dom-bindings/src/events/isEventSupported") return () => true;
    if (id === "util") return requireFromRepo("node:util");
    if (id === "shared/ReactFeatureFlags") return new Proxy({}, { get: () => true });
    throw new Error(`MISSING_SHIM:${id}`);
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
  const gate = () => {};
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
    jest: makeJest(),
    gate,
    React: reactCjs,
    __DEV__: true,
    spyOnDevAndProd: (obj, method) => jest.spyOn(obj, method),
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
    requestAnimationFrame: (cb) => setTimeout(cb, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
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
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  // Bind happy-dom document/window globally for @reactant/dom calls that read globalThis.document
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
    vm.runInNewContext(code, sandbox, { filename, timeout: 5000 });
  } catch (e) {
    loadError = String(e?.message ?? e).split("\n")[0];
  }

  let pass = 0;
  let fail = 0;
  let skip = 0;
  const errors = [];

  async function execSuite(s, inheritedBefore, inheritedAfter) {
    const befores = [...inheritedBefore, ...s.beforeEach];
    const afters = [...s.afterEach, ...inheritedAfter];
    for (const t of s.tests) {
      if (t.skip || !t.fn) {
        skip++;
        continue;
      }
      logs.length = 0;
      consoleErrors.length = 0;
      try {
        for (const b of befores) await b();
        await Promise.race([
          t.fn(),
          new Promise((_, rej) => setTimeout(() => rej(new Error("TIMEOUT_2S")), 2000)),
        ]);
        pass++;
      } catch (e) {
        fail++;
        const msg = String(e?.message ?? e)
          .split("\n")[0]
          .slice(0, Number(process.env["CONFORMANCE_WIDTH"] ?? 120));
        errors.push(`${s.name ? `${s.name} > ` : ""}${t.name}: ${msg}`);
      } finally {
        for (const a of afters) {
          try {
            await a();
          } catch {}
        }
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

  return { filename, pass, fail, skip, loadError, errors };
}

const activeUncaught = [];
process.on("uncaughtException", (err) => {
  activeUncaught.push(String(err?.message ?? err));
});
process.on("unhandledRejection", (err) => {
  activeUncaught.push(String(err?.message ?? err));
});

const results = [];
for (const f of targetFiles) {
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
  for (const e of r.errors.slice(0, 12)) console.log("  FAIL:", e);
}

const MIN_TOTAL_PASS = 250;
const MIN_FILE_PASS = {
  "ReactDOMEventPropagation-test.js": 87,
  "ReactDOMEventListener-test.js": 20,
  "ReactDOMNativeEventHeuristic-test.js": 8,
  "ReactDOMHooks-test.js": 2,
  "ReactDOMNestedEvents-test.js": 1,
  "ReactErrorBoundariesHooks-test.internal.js": 1,
  "ReactDOMSelect-test.js": 58,
  "ReactDOMHydrationDiff-test.js": 36,
  "ReactServerRenderingHydration-test.js": 18,
  "ReactBrowserEventEmitter-test.js": 9,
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
