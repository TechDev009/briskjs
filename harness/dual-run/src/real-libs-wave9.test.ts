// @vitest-environment happy-dom
import { DndContext } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useStore } from "@nanostores/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import * as HoverCard from "@radix-ui/react-hover-card";
import * as NavigationMenu from "@radix-ui/react-navigation-menu";
import { Slot } from "@radix-ui/react-slot";
import * as Toolbar from "@radix-ui/react-toolbar";
import { createElement } from "@reactant/core";
import { createRoot, flushSync } from "@reactant/dom";
import useEmblaCarousel from "embla-carousel-react";
import { atom } from "nanostores";
import Skeleton, { SkeletonTheme } from "react-loading-skeleton";
import { afterEach, describe, expect, it } from "vitest";

describe("Real unpatched npm library compatibility — Wave 9 (9 more popular libraries)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("runs unpatched @radix-ui/react-slot (merges props & classes onto child element)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Slot as unknown as (props: never) => unknown,
        { className: "slot-class", "data-slot": "true" },
        createElement("button", { id: "slot-btn", className: "inner-class" }, "Action"),
      ),
    );
    flushSync();

    const btn = container.querySelector("#slot-btn") as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.className).toContain("slot-class");
    expect(btn.className).toContain("inner-class");
    expect(btn.getAttribute("data-slot")).toBe("true");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-alert-dialog (trigger opens dialog & cancel closes)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        AlertDialog.Root as unknown as (props: never) => unknown,
        null,
        createElement(
          AlertDialog.Trigger as unknown as (props: never) => unknown,
          { id: "ad-open" },
          "Delete",
        ),
        createElement(
          AlertDialog.Portal as unknown as (props: never) => unknown,
          null,
          createElement(
            AlertDialog.Content as unknown as (props: never) => unknown,
            { id: "ad-content" },
            createElement(
              AlertDialog.Title as unknown as (props: never) => unknown,
              null,
              "Are you sure?",
            ),
            createElement(
              AlertDialog.Cancel as unknown as (props: never) => unknown,
              { id: "ad-cancel" },
              "Cancel",
            ),
          ),
        ),
      ),
    );
    flushSync();

    expect(document.body.querySelector("#ad-content")).toBeNull();
    (container.querySelector("#ad-open") as HTMLButtonElement).click();
    flushSync();
    expect(document.body.querySelector("#ad-content")?.textContent).toContain("Are you sure?");

    (document.body.querySelector("#ad-cancel") as HTMLButtonElement).click();
    flushSync();
    expect(document.body.querySelector("#ad-content")).toBeNull();
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-toolbar (mounts toolbar role with buttons)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        Toolbar.Root as unknown as (props: never) => unknown,
        { "aria-label": "Formatting" },
        createElement(
          Toolbar.Button as unknown as (props: never) => unknown,
          { id: "tb-bold" },
          "Bold",
        ),
        createElement(Toolbar.Separator as unknown as (props: never) => unknown, null),
        createElement(
          Toolbar.Button as unknown as (props: never) => unknown,
          { id: "tb-italic" },
          "Italic",
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("[role='toolbar']")).not.toBeNull();
    expect(container.querySelector("#tb-bold")?.textContent).toBe("Bold");
    expect(container.querySelector("#tb-italic")?.textContent).toBe("Italic");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-hover-card (renders trigger & controlled content)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        HoverCard.Root as unknown as (props: never) => unknown,
        { open: true },
        createElement(
          HoverCard.Trigger as unknown as (props: never) => unknown,
          { id: "hc-trigger", href: "#profile" },
          "@alice",
        ),
        createElement(
          HoverCard.Portal as unknown as (props: never) => unknown,
          null,
          createElement(
            HoverCard.Content as unknown as (props: never) => unknown,
            { id: "hc-content" },
            "Alice Profile",
          ),
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#hc-trigger")?.textContent).toBe("@alice");
    expect(document.body.querySelector("#hc-content")?.textContent).toContain("Alice Profile");
    root.unmount();
  });

  it("runs unpatched @radix-ui/react-navigation-menu (renders nav & items)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        NavigationMenu.Root as unknown as (props: never) => unknown,
        { "aria-label": "Main" },
        createElement(
          NavigationMenu.List as unknown as (props: never) => unknown,
          null,
          createElement(
            NavigationMenu.Item as unknown as (props: never) => unknown,
            null,
            createElement(
              NavigationMenu.Link as unknown as (props: never) => unknown,
              { id: "nm-home", href: "#home" },
              "Home",
            ),
          ),
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("nav")).not.toBeNull();
    expect(container.querySelector("#nm-home")?.textContent).toBe("Home");
    root.unmount();
  });

  it("runs unpatched @dnd-kit/sortable (SortableContext + useSortable items)", () => {
    function SortableItem(props: { readonly id: string }): unknown {
      const { attributes, listeners, setNodeRef } = useSortable({ id: props.id });
      return createElement(
        "li",
        { ref: setNodeRef, id: `dnd-${props.id}`, ...attributes, ...listeners },
        props.id,
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        DndContext as unknown as (props: never) => unknown,
        null,
        createElement(
          SortableContext as unknown as (props: never) => unknown,
          { items: ["a", "b"], strategy: verticalListSortingStrategy },
          createElement(
            "ul",
            null,
            createElement(SortableItem, { id: "a" }),
            createElement(SortableItem, { id: "b" }),
          ),
        ),
      ),
    );
    flushSync();

    expect(container.querySelector("#dnd-a")?.textContent).toBe("a");
    expect(container.querySelector("#dnd-b")?.textContent).toBe("b");
    expect(container.querySelector("#dnd-a")?.getAttribute("role")).toBe("button");
    root.unmount();
  });

  it("runs unpatched embla-carousel-react (initializes viewport ref & slides)", () => {
    function Carousel(): unknown {
      const [emblaRef] = useEmblaCarousel();
      return createElement(
        "div",
        { ref: emblaRef, id: "embla-vp" },
        createElement(
          "div",
          null,
          createElement("div", { className: "slide" }, "One"),
          createElement("div", { className: "slide" }, "Two"),
        ),
      );
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Carousel, null));
    flushSync();

    expect(container.querySelectorAll(".slide").length).toBe(2);
    expect(container.querySelector("#embla-vp")?.textContent).toContain("One");
    root.unmount();
  });

  it("runs unpatched react-loading-skeleton (SkeletonTheme + count)", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(
      createElement(
        SkeletonTheme as unknown as (props: never) => unknown,
        { baseColor: "#eee", highlightColor: "#fff" },
        createElement(Skeleton as unknown as (props: never) => unknown, { count: 3 }),
      ),
    );
    flushSync();

    expect(container.querySelectorAll(".react-loading-skeleton").length).toBe(3);
    root.unmount();
  });

  it("runs unpatched @nanostores/react (atom update re-renders subscriber)", () => {
    const countAtom = atom(0);
    function Counter(): unknown {
      const count = useStore(countAtom);
      return createElement("span", { id: "ns-count" }, String(count));
    }

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    root.render(createElement(Counter, null));
    flushSync();
    expect(container.querySelector("#ns-count")?.textContent).toBe("0");

    countAtom.set(7);
    flushSync();
    expect(container.querySelector("#ns-count")?.textContent).toBe("7");
    root.unmount();
  });
});
