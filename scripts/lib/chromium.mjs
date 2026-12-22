/** A minimal DevTools-protocol driver for a headless Chromium, with no dependencies. */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

export function findChromium() {
  const fromEnv = process.env["CHROME_PATH"];
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  for (const [cache, binary] of [
    ["Library/Caches/ms-playwright", "chrome-headless-shell-mac-arm64/chrome-headless-shell"],
    [".cache/ms-playwright", "chrome-headless-shell-linux64/chrome-headless-shell"],
  ]) {
    const dir = join(homedir(), cache);
    if (!existsSync(dir)) continue;
    const builds = readdirSync(dir)
      .filter((name) => name.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse();
    for (const build of builds) {
      const candidate = join(dir, build, binary);
      if (existsSync(candidate)) return candidate;
    }
  }
  return ["/usr/bin/google-chrome", "/usr/bin/chromium"].find((path) => existsSync(path)) ?? null;
}

/** Runs `use(page)` against a blank page, then shuts the browser down. */
export async function withPage(use) {
  const binary = findChromium();
  if (!binary) {
    throw new Error(
      "Chromium not found. Set CHROME_PATH or run `npx playwright install chromium`.",
    );
  }
  const profile = mkdtempSync(join(tmpdir(), "reactant-chromium-"));
  const browser = spawn(
    binary,
    ["--headless", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-sandbox"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  try {
    const url = await new Promise((resolve, reject) => {
      let log = "";
      browser.stderr.on("data", (chunk) => {
        log += chunk;
        const match = log.match(/DevTools listening on (ws:\/\/\S+)/);
        if (match) resolve(match[1]);
      });
      browser.once("exit", () => reject(new Error(`Chromium exited:\n${log}`)));
    });
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.onopen = resolve;
      socket.onerror = reject;
    });
    const waiting = new Map();
    let nextId = 0;
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      const handlers = waiting.get(message.id);
      if (!handlers) return;
      waiting.delete(message.id);
      if (message.error) handlers.reject(new Error(message.error.message));
      else handlers.resolve(message.result);
    };
    const send = (method, params, sessionId) =>
      new Promise((resolve, reject) => {
        nextId += 1;
        waiting.set(nextId, { resolve, reject });
        socket.send(JSON.stringify({ id: nextId, method, params, sessionId }));
      });

    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const page = {
      send: (method, params) => send(method, params, sessionId),
      async evaluate(expression) {
        const { result, exceptionDetails } = await send(
          "Runtime.evaluate",
          { expression, awaitPromise: true, returnByValue: true },
          sessionId,
        );
        if (exceptionDetails) {
          throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        }
        return result.value;
      },
    };
    const result = await use(page);
    socket.close();
    return result;
  } finally {
    const exited = new Promise((resolve) => browser.once("exit", resolve));
    browser.kill();
    await exited;
    rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}
