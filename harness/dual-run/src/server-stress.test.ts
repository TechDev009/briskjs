/** Streaming SSR over real sockets: concurrency, disconnects, slow readers and aborts. */
import { type IncomingMessage, type Server, createServer, get } from "node:http";
import type { AddressInfo } from "node:net";
import { Suspense, createContext, createElement, use, useContext, useId } from "@briskjs/core";
import { type RenderToPipeableStreamOptions, renderToPipeableStream } from "@briskjs/dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const User = createContext("nobody");

/** A thenable per key, stable across retries, as a real data cache would be. */
function resource(): (key: string, ms: number) => string {
  const cache = new Map<string, Promise<string>>();
  return (key, ms) => {
    let pending = cache.get(key);
    if (pending === undefined) {
      pending = sleep(ms).then(() => key);
      cache.set(key, pending);
    }
    return use(pending);
  };
}

function Page({ load, rows }: { load: ReturnType<typeof resource>; rows: number }): unknown {
  const Row = ({ n }: { n: number }): unknown => {
    const user = useContext(User);
    const first = load(`${n}-first`, n % 7);
    const second = load(`${n}-second`, (n * 3) % 5);
    return createElement("li", { id: useId() }, `${user}:${first}:${second}`);
  };
  return createElement(
    "ul",
    null,
    Array.from({ length: rows }, (_, n) =>
      createElement(
        Suspense,
        { key: n, fallback: createElement("li", null, "wait") },
        createElement(
          Suspense,
          { fallback: createElement("li", null, "deeper") },
          createElement(Row, { n }),
        ),
      ),
    ),
  );
}

let server: Server;
let origin = "";
const errors: unknown[] = [];
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};
let settled = 0;

beforeAll(async () => {
  process.on("unhandledRejection", onUnhandled);
  server = createServer((request, response) => {
    const query = new URL(request.url ?? "/", "http://local").searchParams;
    const user = query.get("user") ?? "anon";
    const rows = Number(query.get("rows") ?? 5);
    const hang = query.has("hang");
    const load = resource();
    const Never = (): unknown => use(new Promise(() => {}));
    const tree = createElement(
      User.Provider,
      { value: user },
      createElement(Page, { load, rows }),
      hang ? createElement(Suspense, { fallback: "hanging" }, createElement(Never, null)) : null,
    );
    const options: RenderToPipeableStreamOptions = {
      onShellReady: () => {
        response.setHeader("content-type", "text/html");
        stream.pipe(response);
      },
      onError: (error) => {
        errors.push(error);
        return undefined;
      },
    };
    const stream = renderToPipeableStream(tree, options);
    response.on("close", () => {
      settled += 1;
    });
    const timeout = Number(query.get("timeout") ?? 0);
    if (timeout > 0 && timeout <= 1_000) setTimeout(() => stream.abort("timeout"), timeout);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  process.off("unhandledRejection", onUnhandled);
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  errors.length = 0;
  unhandled.length = 0;
});

function open(path: string): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    get(`${origin}${path}`, resolve).on("error", reject);
  });
}

async function text(path: string): Promise<string> {
  let body = "";
  for await (const chunk of await open(path)) body += chunk;
  return body;
}

const count = (body: string, pattern: RegExp): number => body.match(pattern)?.length ?? 0;

describe("streaming SSR under load", () => {
  it("keeps 200 concurrent users apart", async () => {
    const bodies = await Promise.all(
      Array.from({ length: 200 }, (_, i) => text(`/?user=u${i}&rows=10`)),
    );
    bodies.forEach((body, i) => {
      expect(count(body, new RegExp(`>u${i}:`, "g"))).toBe(10);
      expect(count(body, />u\d+:/g)).toBe(10);
      const ids = [...body.matchAll(/<li id="([^"]+)"/g)].map((match) => match[1]);
      expect(new Set(ids).size).toBe(10);
    });
    expect(errors).toEqual([]);
  });

  it("delivers every boundary to a client that reads slowly", async () => {
    const response = await open("/?user=slow&rows=2000");
    let body = "";
    response.on("data", (chunk) => {
      body += chunk;
      response.pause();
      setTimeout(() => response.resume(), 0);
    });
    await new Promise((resolve) => response.on("end", resolve));
    expect(count(body, />slow:/g)).toBe(2000);
    expect(errors).toEqual([]);
  }, 20_000);

  it("survives clients that disconnect mid-stream", async () => {
    const before = settled;
    await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        const response = await open(`/?user=gone${i}&rows=200&hang`);
        await new Promise((resolve) => response.once("data", resolve));
        response.destroy();
      }),
    );
    await sleep(100);
    expect(settled - before).toBe(50);
    expect(unhandled).toEqual([]);
    // Each abandoned render is told to stop instead of waiting on its promises forever.
    expect(errors).toHaveLength(50);
    expect(await text("/?user=after&rows=1")).toContain(">after:");
  });

  it("ends every response when the deadline passes", async () => {
    const bodies = await Promise.all(
      Array.from({ length: 20 }, (_, i) => text(`/?user=t${i}&rows=3&hang&timeout=60`)),
    );
    for (const body of bodies) expect(body).toContain("hanging");
    expect(errors).toEqual(Array(20).fill("timeout"));
    expect(unhandled).toEqual([]);
  });
});
