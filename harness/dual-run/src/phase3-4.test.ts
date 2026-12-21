// @vitest-environment happy-dom
import { createCompiledBlockVNode, createElement, useState } from "@reactant/core";
import { createDomCompiledBlockFactory, createRoot, flushSync, hydrateRoot } from "@reactant/dom";
import { renderToReadableStream, renderToString } from "@reactant/dom/server";
import { SecurityViolationError } from "@reactant/security";
import { afterEach, describe, expect, it } from "vitest";

describe("Phase 3 compiled fast-path & Phase 4 SSR/hydration", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts and patches CompiledBlock RenderNodes in O(1) while preserving DOM identity alongside VDOM", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const cardBlock = createDomCompiledBlockFactory(
      '<article class="card"><h2> </h2><a class="link">Open</a></article>',
      [
        { kind: "text", path: [0, 0] },
        { kind: "attr", path: [1], attrName: "href" },
      ],
    );

    const controls: { setTitle?: (next: string) => void } = {};
    function Dashboard(): unknown {
      const [title, setTitle] = useState("Initial");
      controls.setTitle = setTitle;
      return createElement(
        "section",
        null,
        createCompiledBlockVNode(cardBlock, [title, "https://example.com/item"]),
        createElement("footer", { id: "vdom-sibling" }, "VDOM footer"),
      );
    }

    root.render(createElement(Dashboard, null));
    const article = container.querySelector("article.card");
    expect(article).not.toBeNull();
    expect(article?.querySelector("h2")?.textContent).toBe("Initial");
    expect(article?.querySelector("a")?.getAttribute("href")).toBe("https://example.com/item");
    expect(container.querySelector("#vdom-sibling")?.textContent).toBe("VDOM footer");

    controls.setTitle?.("Updated");
    flushSync();

    // Same exact cloned DOM node reused; only the text slot mutated.
    expect(container.querySelector("article.card")).toBe(article);
    expect(article?.querySelector("h2")?.textContent).toBe("Updated");

    // Verify compiled block attr slots also enforce SecuritySink
    expect(() =>
      root.render(createCompiledBlockVNode(cardBlock, ["Bad", "javascript:alert(1)"])),
    ).toThrow(SecurityViolationError);

    root.unmount();
    expect(container.innerHTML).toBe("");
  });

  it("renders streaming SSR via renderToReadableStream, escapes XSS, and hydrates interactively", async () => {
    function Page(props: Record<string, unknown>): unknown {
      const [clicks, setClicks] = useState(0);
      return createElement(
        "main",
        { className: "page" },
        createElement("h1", null, String(props["heading"])),
        createElement(
          "button",
          { id: "cta", onClick: () => setClicks((c) => c + 1) },
          `Clicks:${clicks}`,
        ),
      );
    }

    const xssHeading = '<script>alert("xss")</script>';
    const ssrHtml = renderToString(createElement(Page, { heading: xssHeading }));
    expect(ssrHtml).toBe(
      '<main class="page"><h1>&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;</h1><button id="cta">Clicks:0</button></main>',
    );

    // Streaming SSR via Web Streams ReadableStream<Uint8Array>
    const stream = await renderToReadableStream(createElement(Page, { heading: "Streamed" }));
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let streamed = "";
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      streamed += decoder.decode(chunk.value, { stream: true });
    }
    expect(streamed).toContain("<h1>Streamed</h1>");

    // SSR also hard-blocks javascript: URIs
    expect(() =>
      renderToString(createElement("a", { href: "javascript:alert(1)" }, "evil")),
    ).toThrow(SecurityViolationError);

    // Hydrate into live interactive root
    const host = document.createElement("div");
    host.innerHTML = streamed;
    document.body.appendChild(host);

    const root = hydrateRoot(host, createElement(Page, { heading: "Streamed" }));
    const btn = host.querySelector("#cta") as HTMLButtonElement;
    btn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    flushSync();

    expect(btn.textContent).toBe("Clicks:1");
    root.unmount();
  });
});
