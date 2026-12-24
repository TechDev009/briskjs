// One library rendered alone: frame.html?impl=react|graftdom&c=<category>&d=<library>
const query = new URLSearchParams(location.search);
const impl = query.get("impl") === "react" ? "react" : "graftdom";

// Both frames share an origin, so storage is kept per frame: neither sees the other's writes.
const memory = new Map();
Object.defineProperty(window, "localStorage", {
  value: {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => memory.set(key, String(value)),
    removeItem: (key) => memory.delete(key),
    clear: () => memory.clear(),
  },
});

window.__errors = [];
addEventListener("error", (event) => window.__errors.push(String(event.message)));
addEventListener("unhandledrejection", (event) => window.__errors.push(String(event.reason)));

function fail(error) {
  window.__errors.push(String(error?.message ?? error));
  document.getElementById("root").textContent = `Failed: ${error?.message ?? error}`;
}

try {
  const [{ mount }, { demos }] = await Promise.all([
    import(`./${impl}/mount.js`),
    import(`./${impl}/${query.get("c")}.js`),
  ]);
  const found = demos.find((d) => d.lib === query.get("d"));
  if (!found) throw new Error("Unknown demo");
  window.__steps = found.steps;
  mount(found.View, document.getElementById("root"), fail);
} catch (error) {
  fail(error);
}
window.__ready = true;
