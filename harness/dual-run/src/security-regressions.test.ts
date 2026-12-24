// @vitest-environment happy-dom
import { cache, isValidElement } from "@graftdom/compat";
import {
  createFromReadableStream,
  decodeReply,
  encodeReply,
  renderToReadableStream as renderFlight,
} from "@graftdom/compat/rsc";
import { Suspense, createElement, use } from "@graftdom/core";
import { createDomCompiledBlockFactory } from "@graftdom/dom";
import { createRoot, flushSync } from "@graftdom/dom/client";
import {
  renderToPipeableStream,
  renderToReadableStream,
  renderToString,
} from "@graftdom/dom/server";
import { SecurityViolationError } from "@graftdom/security";
import { afterEach, describe, expect, it, vi } from "vitest";

const JS_URL = "javascript:alert(1)";

function mount(element: unknown): HTMLElement {
  const host = document.createElement("div");
  createRoot(host).render(element);
  return host;
}

function mountBlockSpread(props: Record<string, unknown>): HTMLElement {
  const host = document.createElement("div");
  createDomCompiledBlockFactory("<a></a>", [{ kind: "spread", path: [] }])([props]).mount(
    host,
    null,
  );
  return host;
}

function suspendOn(promise: Promise<unknown>): unknown {
  const Waiting = (): unknown => {
    use(promise);
    return createElement("b", null, "ready");
  };
  return createElement(Suspense, { fallback: "wait" }, createElement(Waiting, null));
}

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10));

describe("markup injection", () => {
  it("SSR drops attribute names that would break out of the tag", () => {
    for (const name of ["x onmouseover=alert(1) y", 'a"b', "a>b", "a/b", "a b", ""]) {
      expect(renderToString(createElement("div", { [name]: "1" }))).toBe("<div></div>");
    }
    expect(renderToString(createElement("div", { "data-a_1.b:c": "1" }))).toBe(
      '<div data-a_1.b:c="1"></div>',
    );
  });

  it("SSR rejects tag names that would inject markup", () => {
    for (const tag of ["img src=x onerror=alert(1)", "a><script", "", "1a"]) {
      expect(() => renderToString(createElement(tag, null))).toThrow("Invalid tag");
    }
    expect(renderToString(createElement("my-el.v2:x_1", null))).toBe(
      "<my-el.v2:x_1></my-el.v2:x_1>",
    );
  });

  it("never emits an inline handler, whatever the casing of the name", () => {
    for (const name of ["onclick", "ONCLICK", "OnClick", "oNerror"]) {
      const props = { [name]: "alert(1)" };
      expect(renderToString(createElement("a", props))).toBe("<a></a>");
      expect(mount(createElement("a", props)).innerHTML).toBe("<a></a>");
      expect(mountBlockSpread(props).innerHTML).toBe("<a></a>");
    }
  });
});

describe("URL sanitizing", () => {
  const disguised: ReadonlyArray<Record<string, unknown>> = [
    { href: [JS_URL] },
    { href: { toString: () => JS_URL } },
    { Href: JS_URL },
    { HREF: JS_URL },
    { formaction: JS_URL },
    { "xlink:href": JS_URL },
  ];

  it("replaces disguised javascript: URLs on every sink", () => {
    for (const props of disguised) {
      const element = createElement("a", props);
      for (const out of [
        renderToString(element),
        mount(element).innerHTML,
        mountBlockSpread(props).innerHTML,
        String(encodeReply(element)),
      ]) {
        expect(out).toContain("React has blocked a javascript: URL");
        expect(out).not.toContain("alert(1)");
      }
    }
  });

  it("stringifies a URL object once, so what is checked is what is written", () => {
    let calls = 0;
    const shifty = { toString: () => (calls++ === 0 ? "/safe" : JS_URL) };
    expect(renderToString(createElement("a", { href: shifty }))).toBe('<a href="/safe"></a>');
    calls = 0;
    expect(mount(createElement("a", { href: shifty })).innerHTML).toBe('<a href="/safe"></a>');
  });
});

describe("RSC element forging", () => {
  const forged = { $: "el", t: "iframe", p: { srcdoc: "<script>alert(1)</script>" }, k: null };

  it("keeps element-shaped data as data across Flight", async () => {
    const data = { comment: forged, list: [{ $: "fr", c: "x" }], err: { $: "err" }, $$: 1 };
    const out = await createFromReadableStream<typeof data>(renderFlight(data));
    expect(isValidElement(out.comment)).toBe(false);
    expect(out).toEqual(data);
  });

  it("keeps real elements working across Flight", async () => {
    const tree = createElement("p", { title: "t" }, "hi");
    const out = await createFromReadableStream(renderFlight(tree));
    expect(renderToString(out)).toBe('<p title="t">hi</p>');
  });

  it("refuses to build elements from a client reply", () => {
    expect(() => decodeReply(JSON.stringify(forged))).toThrow(SecurityViolationError);
    expect(() => decodeReply(JSON.stringify([{ a: { $: "fr", c: "x" } }]))).toThrow(
      SecurityViolationError,
    );
    expect(decodeReply(encodeReply({ a: forged }))).toEqual({ a: forged });
  });
});

describe("cross-request isolation", () => {
  it("cache() does not carry a result from one request into the next", () => {
    let user = "alice";
    const currentUser = cache(() => user);
    expect(currentUser()).toBe("alice");
    user = "bob";
    expect(currentUser()).toBe("bob");
  });
});

describe("streaming SSR teardown", () => {
  const unhandled: unknown[] = [];
  const record = (reason: unknown): void => {
    unhandled.push(reason);
  };
  afterEach(() => {
    process.off("unhandledRejection", record);
    unhandled.length = 0;
  });

  it("survives a consumer cancelling while Suspense is pending", async () => {
    process.on("unhandledRejection", record);
    let release: (value: unknown) => void = () => {};
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const stream = await renderToReadableStream(suspendOn(pending));
    await stream.cancel();
    release(1);
    await tick();
    expect(unhandled).toEqual([]);
  });

  it("abort() ends a pipeable response whose promise never settles", async () => {
    const chunks: string[] = [];
    const end = vi.fn();
    const onAllReady = vi.fn();
    const onError = vi.fn(() => undefined);
    const stream = renderToPipeableStream(suspendOn(new Promise(() => {})), {
      onAllReady,
      onError,
    });
    stream.pipe({
      write: (chunk) => {
        chunks.push(new TextDecoder().decode(chunk as Uint8Array));
        return true;
      },
      end,
    });
    await tick();
    expect(end).not.toHaveBeenCalled();
    stream.abort("timeout");
    await tick();
    expect(end).toHaveBeenCalledTimes(1);
    expect(onAllReady).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith("timeout");
    expect(chunks.join("")).toContain("wait");
  });

  it("still sends the shell when aborted before pipe()", async () => {
    const chunks: string[] = [];
    const end = vi.fn();
    const stream = renderToPipeableStream(suspendOn(new Promise(() => {})));
    stream.abort();
    stream.pipe({
      write: (chunk) => {
        chunks.push(new TextDecoder().decode(chunk as Uint8Array));
        return true;
      },
      end,
    });
    await tick();
    expect(end).toHaveBeenCalledTimes(1);
    expect(chunks.join("")).toContain("wait");
  });

  it("treats <object data> as a URL, and data elsewhere as plain text", () => {
    const url = "javascript:alert(1)";
    expect(renderToString(createElement("object", { data: url }))).toContain(
      "React has blocked a javascript: URL",
    );
    const host = document.createElement("div");
    const root = createRoot(host);
    flushSync(() => root.render(createElement("object", { data: url })));
    expect(host.innerHTML).toContain("React has blocked a javascript: URL");
    expect(renderToString(createElement("div", { data: url }))).toContain(url);
  });
});
