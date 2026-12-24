// @vitest-environment happy-dom
import {
  createFromReadableStream,
  renderToReadableStream as renderFlightStream,
} from "@graftdom/compat/rsc";
import {
  ErrorBoundary,
  createContext,
  createElement,
  memo,
  useContext,
  useId,
  useLayoutEffect,
  useSyncExternalStore,
} from "@graftdom/core";
import { flushSync, hydrateRoot } from "@graftdom/dom";
import { renderToReadableStream } from "@graftdom/dom/server";
import { STRICT_SECURITY_POLICY } from "@graftdom/security";
import { afterEach, describe, expect, it } from "vitest";

async function readStreamText(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

describe("@nifrajs/web-react adapter compatibility patterns", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("streams SSR via renderToReadableStream and hydrates a memoized layout chain with useSyncExternalStore", async () => {
    interface RouteState {
      readonly routeId: "home" | "about";
      readonly title: string;
    }

    let current: RouteState = { routeId: "home", title: "Home Page" };
    const listeners = new Set<() => void>();
    const router = {
      snapshot: (): RouteState => current,
      subscribe(cb: () => void): () => void {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
      navigate(next: RouteState): void {
        current = next;
        for (const cb of listeners) cb();
      },
    };

    const ChainContext = createContext<{ readonly state: RouteState }>({
      state: current,
    });

    let layoutRenders = 0;
    const AppLayout = memo(function AppLayout(props: { readonly children?: unknown }): unknown {
      layoutRenders += 1;
      return createElement("div", { id: "nifra-layout" }, props.children);
    });

    function RouteView(): unknown {
      const { state } = useContext(ChainContext);
      return createElement("h1", { id: "nifra-heading" }, state.title);
    }

    function RouterShell(): unknown {
      const state = useSyncExternalStore(router.subscribe, router.snapshot, () => current);
      return createElement(
        ChainContext.Provider,
        { value: { state } },
        createElement(AppLayout, null, createElement(RouteView, null)),
      );
    }

    // 1. Edge streaming SSR (`react-dom/server.edge` equivalent)
    const stream = await renderToReadableStream(createElement(RouterShell, null));
    await stream.allReady;
    const ssrHtml = await readStreamText(stream);
    expect(ssrHtml).toBe('<div id="nifra-layout"><h1 id="nifra-heading">Home Page</h1></div>');

    // 2. Hydrate with React 19 `onRecoverableError` option signature
    layoutRenders = 0;
    const container = document.createElement("div");
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);
    const recoverableErrors: unknown[] = [];
    const root = hydrateRoot(container, createElement(RouterShell, null), {
      onRecoverableError: (err) => recoverableErrors.push(err),
    });
    flushSync();

    expect(recoverableErrors).toHaveLength(0);
    expect(container.querySelector("#nifra-heading")?.textContent).toBe("Home Page");
    expect(layoutRenders).toBe(1);

    // 3. Client navigation via router store triggers `useSyncExternalStore` update
    router.navigate({ routeId: "about", title: "About Nifra" });
    flushSync();
    expect(container.querySelector("#nifra-heading")?.textContent).toBe("About Nifra");

    // 4. ErrorBoundary fallback works cleanly inside the hydrated tree
    function Boom(): unknown {
      throw new Error("route-crash");
    }
    root.render(
      createElement(
        ErrorBoundary,
        { fallback: (err: unknown) => createElement("p", { id: "nifra-err" }, String(err)) },
        createElement(Boom, null),
      ),
    );
    flushSync();
    expect(container.querySelector("#nifra-err")?.textContent).toContain("route-crash");

    root.unmount();
  });

  it("supports identifierPrefix, allReady, signal abort, and onError digest on renderToReadableStream", async () => {
    function WithId(): unknown {
      const id = useId();
      return createElement("label", { htmlFor: id }, "Email");
    }

    const prefixed = await renderToReadableStream(createElement(WithId, null), {
      identifierPrefix: "nifra-",
    });
    await prefixed.allReady;
    const prefixedHtml = await readStreamText(prefixed);
    expect(prefixedHtml).toContain('for=":rnifra-');

    const controller = new AbortController();
    controller.abort(new Error("cancelled"));
    await expect(
      renderToReadableStream(createElement("div", null, "nope"), { signal: controller.signal }),
    ).rejects.toThrow("cancelled");

    function Failing(): unknown {
      throw new Error("server-boom");
    }
    const failed = await renderToReadableStream(createElement(Failing, null), {
      onError: () => "component_failed",
    });
    await failed.allReady;
    expect(await readStreamText(failed)).toBe("<!--component_failed-->");
  });

  it("round-trips a Server Component tree through RSC Flight stream and SSR", async () => {
    function ServerCard(props: { readonly title: string; readonly href: string }): unknown {
      return createElement(
        "article",
        { className: "card" },
        createElement("h2", null, props.title),
        createElement("a", { href: props.href }, "Open"),
      );
    }

    const flightStream = renderFlightStream(
      createElement(ServerCard, { title: "RSC Works", href: "https://example.com" }),
      { filterStackFrame: () => false, onError: () => "component_failed" },
    );

    const decoded = await createFromReadableStream(flightStream);
    const htmlStream = await renderToReadableStream(decoded, {
      identifierPrefix: "rsc-",
      onError: () => "component_failed",
    });
    await htmlStream.allReady;

    expect(await readStreamText(htmlStream)).toBe(
      '<article class="card"><h2>RSC Works</h2><a href="https://example.com">Open</a></article>',
    );
  });

  it("blocks __proto__ keys and sanitizes javascript: URLs in RSC Flight payloads", async () => {
    const encoder = new TextEncoder();
    const makeStream = (payload: string): ReadableStream<Uint8Array> =>
      new ReadableStream<Uint8Array>({
        start(controller): void {
          controller.enqueue(encoder.encode(payload));
          controller.close();
        },
      });

    // 1. Prototype-pollution key is strictly rejected under default policy
    const protoPayload =
      '0:{"$":"el","t":"div","p":{"__proto__":{"polluted":true},"title":"Bad"},"k":null}\n';
    await expect(createFromReadableStream(makeStream(protoPayload))).rejects.toThrow(
      'Blocked prototype-pollution prop key "__proto__".',
    );
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();

    // 2. Dangerous URLs are rejected under the strict policy
    const xssUrlPayload =
      '0:{"$":"el","t":"a","p":{"href":"javascript:alert(1)","title":"Bad"},"k":null}\n';
    await expect(
      createFromReadableStream(makeStream(xssUrlPayload), {
        securityPolicy: STRICT_SECURITY_POLICY,
      }),
    ).rejects.toThrow('Blocked disallowed URL scheme "javascript:" in attribute "href".');

    // 3. Inline event handlers are stripped while safe attributes pass through
    const eventHandlerPayload =
      '0:{"$":"el","t":"a","p":{"href":"https://example.com","onclick":"evil()","title":"Safe"},"k":null}\n';
    const decoded = await createFromReadableStream(makeStream(eventHandlerPayload));
    const htmlStream = await renderToReadableStream(decoded);
    const html = await readStreamText(htmlStream);

    expect(html).not.toContain("onclick");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('title="Safe"');
  });

  it("matches @nifrajs/web-react FlightRoot hydrate + progressive update + dispose flow", async () => {
    function ServerBadge(props: { readonly text: string }): unknown {
      return createElement("span", { id: "flight-badge" }, props.text);
    }

    const initialStream = renderFlightStream(createElement(ServerBadge, { text: "v1" }));
    const initialTree = await createFromReadableStream(initialStream);

    const htmlStream = await renderToReadableStream(initialTree, { identifierPrefix: "inst-" });
    await htmlStream.allReady;
    const container = document.createElement("div");
    container.innerHTML = await readStreamText(htmlStream);
    document.body.appendChild(container);

    const listeners = new Set<() => void>();
    let snapshot: unknown = initialTree;
    let readyCount = 0;

    function CurrentTree(): unknown {
      const value = useSyncExternalStore(
        (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        () => snapshot,
        () => initialTree,
      );
      useLayoutEffect(() => {
        readyCount += 1;
      });
      return value;
    }

    const root = hydrateRoot(container, createElement(CurrentTree, null), {
      identifierPrefix: "inst-",
      onRecoverableError: () => {
        throw new Error("unexpected_recoverable");
      },
      onUncaughtError: () => {
        throw new Error("unexpected_uncaught");
      },
    });
    flushSync();

    expect(container.querySelector("#flight-badge")?.textContent).toBe("v1");
    expect(readyCount).toBeGreaterThanOrEqual(1);

    // Progressive Flight payload update (same pattern as FlightRoot.publish)
    const nextStream = renderFlightStream(createElement(ServerBadge, { text: "v2" }));
    const nextTree = await createFromReadableStream(nextStream);
    flushSync(() => {
      snapshot = nextTree;
      for (const listener of listeners) listener();
    });

    expect(container.querySelector("#flight-badge")?.textContent).toBe("v2");

    root.unmount();
    listeners.clear();
    container.replaceChildren();
    expect(container.childNodes.length).toBe(0);
  });
});
