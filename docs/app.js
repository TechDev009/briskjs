const LIBRARIES = [
  { name: "framer-motion", category: "ui" },
  { name: "@radix-ui/react-dialog", category: "ui" },
  { name: "@radix-ui/react-tabs", category: "ui" },
  { name: "@radix-ui/react-accordion", category: "ui" },
  { name: "@radix-ui/react-toast", category: "ui" },
  { name: "@ariakit/react", category: "ui" },
  { name: "react-aria-components", category: "ui" },
  { name: "cmdk", category: "ui" },
  { name: "input-otp", category: "ui" },
  { name: "react-call", category: "ui" },
  { name: "react-zoom-pan-pinch", category: "ui" },
  { name: "lucide-react", category: "ui" },
  { name: "use-stick-to-bottom", category: "ui" },
  { name: "react-confetti", category: "ui" },
  { name: "zustand", category: "state" },
  { name: "@tanstack/react-store", category: "state" },
  { name: "@xstate/react", category: "state" },
  { name: "@preact/signals-react", category: "state" },
  { name: "@legendapp/state", category: "state" },
  { name: "jotai", category: "state" },
  { name: "@tanstack/react-query", category: "data" },
  { name: "react-hook-form", category: "data" },
];

function renderLibraries(filter) {
  const grid = document.getElementById("eco-grid");
  if (!grid) return;
  const items = filter === "all" ? LIBRARIES : LIBRARIES.filter((lib) => lib.category === filter);
  grid.innerHTML = "";
  for (const lib of items) {
    const card = document.createElement("div");
    card.className = "eco-item";

    const name = document.createElement("span");
    name.className = "eco-name";
    name.textContent = lib.name;

    const badge = document.createElement("span");
    badge.className = "eco-pass";
    badge.textContent = "PASS";

    card.append(name, badge);
    grid.append(card);
  }
}

function initTabs() {
  const buttons = document.querySelectorAll("[data-tab]");
  const panels = document.querySelectorAll("[data-panel]");
  for (const btn of buttons) {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-tab");
      for (const b of buttons) {
        b.classList.toggle("active", b === btn);
        b.setAttribute("aria-selected", b === btn ? "true" : "false");
      }
      for (const p of panels) {
        p.classList.toggle("active", p.getAttribute("data-panel") === target);
      }
    });
  }
}

function initFilters() {
  const chips = document.querySelectorAll("[data-filter]");
  for (const chip of chips) {
    chip.addEventListener("click", () => {
      const filter = chip.getAttribute("data-filter") ?? "all";
      for (const c of chips) {
        c.classList.toggle("active", c === chip);
      }
      renderLibraries(filter);
    });
  }
}

function initCopyButtons() {
  const buttons = document.querySelectorAll("[data-copy]");
  for (const btn of buttons) {
    btn.addEventListener("click", async () => {
      const targetId = btn.getAttribute("data-copy");
      const el = targetId ? document.getElementById(targetId) : null;
      if (!el) return;
      const text = el.textContent?.trim() ?? "";
      try {
        await navigator.clipboard.writeText(text);
        const original = btn.textContent;
        btn.textContent = "Copied";
        btn.classList.add("copied");
        window.setTimeout(() => {
          btn.textContent = original;
          btn.classList.remove("copied");
        }, 1600);
      } catch {
        btn.textContent = "Press Ctrl+C";
      }
    });
  }
}

renderLibraries("all");
initTabs();
initFilters();
initCopyButtons();
