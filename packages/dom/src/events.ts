import type { EventBoundary } from "@reactant/core";

export type DomEventHandler = (event: Event) => void;

export interface DomEventBridge {
  setHandler(
    el: Element,
    eventName: string,
    capture: boolean,
    handler: DomEventHandler | undefined,
  ): void;
  registerPortal(portalContainer: Element, reactParentHost: Element): EventBoundary;
  isComposing(el: Element): boolean;
  dispose(): void;
}

const handlerKey = (eventName: string, capture: boolean): string =>
  capture ? `${eventName}:capture` : eventName;

const isCaptureOnly = (n: string): boolean => n === "mouseenter" || n === "mouseleave";
const isTargetOnly = (n: string): boolean =>
  n === "scroll" || n === "scrollend" || n === "toggle" || n === "beforetoggle";
const NON_BUBBLING_ROOT =
  /^(abort|beforetoggle|cancel|canplay|canplaythrough|close|durationchange|emptied|encrypted|ended|error|invalid|load|loadeddata|loadedmetadata|loadstart|pause|play|playing|progress|ratechange|resize|scroll|scrollend|seeked|seeking|stalled|suspend|timeupdate|toggle|volumechange|waiting)$/;

const ENTER_LEAVE_SOURCE: Readonly<Record<string, string>> = {
  mouseenter: "mouseover",
  mouseleave: "mouseout",
  pointerenter: "pointerover",
  pointerleave: "pointerout",
  beforeinput: "textInput",
  select: "keydown",
};

const SYNTHETIC_FROM_NATIVE: Readonly<Record<string, readonly [name: string, topDown: boolean]>> = {
  mouseover: ["mouseenter", true],
  mouseout: ["mouseleave", false],
  pointerover: ["pointerenter", true],
  pointerout: ["pointerleave", false],
};

export function normalizeEventName(el: Element, name: string): string {
  if (name === "doubleclick") return "dblclick";
  if (name === "focus") return "focusin";
  if (name === "blur") return "focusout";
  if (name === "change") {
    const tag = el.tagName;
    if (
      tag === "TEXTAREA" ||
      (tag === "INPUT" &&
        (el as HTMLInputElement).type !== "checkbox" &&
        (el as HTMLInputElement).type !== "radio")
    ) {
      return "input";
    }
  }
  return name;
}

/**
 * Native delegated event bridge with React-tree Portal bubbling and lightweight
 * event normalization (`nativeEvent`, per-node `currentTarget`, `stopPropagation`,
 * `isPropagationStopped`, `isDefaultPrevented`, `persist`).
 * - Attaches at most one native listener per (container, eventName).
 * - Stores element handlers in a WeakMap (zero DOM expando leaks).
 * - Walks up the DOM tree and hops across Portal boundaries to the React parent host.
 */
const ROOT_REGISTRY_KEY = Symbol.for("reactant.roots");
const SELECTION_DOCS_KEY = Symbol.for("reactant.selectionDocs");
interface SelectionDocEntry {
  count: number;
  listener: EventListener;
}
function getShared<T extends object>(key: symbol, make: () => T): T {
  const g = globalThis as Record<symbol, T | undefined>;
  let val = g[key];
  if (val === undefined) {
    val = make();
    g[key] = val;
  }
  return val;
}

export function createDomEventBridge(rootContainer: Element | Document): DomEventBridge {
  const allRoots = getShared(ROOT_REGISTRY_KEY, () => new WeakSet<Node>());
  allRoots.add(rootContainer);
  const doc =
    rootContainer.nodeType === 9 ? (rootContainer as Document) : rootContainer.ownerDocument;
  const selDocs = getShared(SELECTION_DOCS_KEY, () => new WeakMap<Document, SelectionDocEntry>());
  if (doc !== null) {
    let entry = selDocs.get(doc);
    if (entry === undefined) {
      const listener: EventListener = (): void => {};
      entry = { count: 0, listener };
      selDocs.set(doc, entry);
      doc.addEventListener("selectionchange", listener, false);
    }
    entry.count += 1;
  }
  const handlersByElement = new WeakMap<Element, Map<string, DomEventHandler>>();
  const portalReactParent = new WeakMap<Element, Element>();
  const directListeners = new WeakMap<Element, Set<string>>();
  const directBubbleEvents = new WeakSet<Event>();
  const attachedContainers = new Set<Element | Document>();
  const portalCounts = new Map<Element | Document, number>();
  const delegatedEvents = new Set<string>();
  const containerListeners = new Map<Element | Document, Map<string, EventListener>>();
  let composingTarget: Element | null = null;
  let compositionAttached = false;

  const onCompStart: EventListener = (evt: Event): void => {
    composingTarget = evt.target instanceof Element ? evt.target : null;
  };
  const onCompEnd: EventListener = (): void => {
    composingTarget = null;
  };

  function buildDispatchPath(target: Element): Element[] {
    const path: Element[] = [];
    let current: Element | null = target;

    while (current !== null) {
      path.push(current);
      if (current === rootContainer) break;

      const portalParent = portalReactParent.get(current);
      if (portalParent !== undefined) {
        current = portalParent;
        continue;
      }
      current = current.parentElement;
    }

    return path;
  }

  function isNearestRoot(target: Element): boolean {
    for (let cur: Node | null = target; cur !== null; cur = cur.parentNode) {
      if (cur === rootContainer) return true;
      if (allRoots.has(cur)) return false;
    }
    return false;
  }

  function dispatchDelegated(eventName: string, nativeEvent: Event, capture: boolean): void {
    const rawTarget = nativeEvent.target;
    if (rawTarget === null || typeof rawTarget !== "object" || (rawTarget as Node).nodeType !== 1) {
      return;
    }
    const targetEl = rawTarget as Element;
    if (eventName === "loadstart" && targetEl.tagName !== "VIDEO" && targetEl.tagName !== "AUDIO") {
      return;
    }

    let propagationStopped = false;
    const origStopPropagation = nativeEvent.stopPropagation.bind(nativeEvent);
    const patchedEvent = nativeEvent as Event & {
      stopPropagation: () => void;
      isPropagationStopped?: () => boolean;
      isDefaultPrevented?: () => boolean;
      persist?: () => void;
      nativeEvent?: Event;
    };
    patchedEvent.stopPropagation = (): void => {
      propagationStopped = true;
      origStopPropagation();
    };
    patchedEvent.isPropagationStopped = (): boolean => propagationStopped;
    patchedEvent.isDefaultPrevented = (): boolean => nativeEvent.defaultPrevented;
    patchedEvent.persist = (): void => {};
    patchedEvent.nativeEvent = nativeEvent;

    const syntheticType =
      eventName === "focusin"
        ? "focus"
        : eventName === "focusout"
          ? "blur"
          : eventName === "textInput"
            ? "beforeinput"
            : undefined;
    if (syntheticType !== undefined) {
      Object.defineProperty(nativeEvent, "type", { value: syntheticType, configurable: true });
    }

    try {
      const path = buildDispatchPath(targetEl);
      const key = handlerKey(eventName === "textInput" ? "beforeinput" : eventName, capture);
      const start = capture ? path.length - 1 : 0;
      const end = capture ? -1 : isTargetOnly(eventName) ? 1 : path.length;
      const step = capture ? -1 : 1;
      let queued: Array<{ readonly node: Element; readonly fn: DomEventHandler }> | null = null;
      for (let i = start; i !== end; i += step) {
        const node = path[i];
        const elHandlers = node !== undefined ? handlersByElement.get(node) : undefined;
        const fn =
          elHandlers?.get(key) ??
          (eventName === "input" ? elHandlers?.get(handlerKey("change", capture)) : undefined);
        if (fn !== undefined && node !== undefined) {
          if (eventName === "mouseenter" || eventName === "mouseleave") {
            const related = (nativeEvent as MouseEvent).relatedTarget;
            if (related instanceof Node && node.contains(related)) continue;
          }
          if (queued === null) queued = [];
          queued.push({ node, fn });
        }
      }
      if (queued !== null) {
        let hasError = false;
        let firstError: unknown;
        for (const entry of queued) {
          if (patchedEvent.isPropagationStopped?.()) break;
          Object.defineProperty(nativeEvent, "currentTarget", {
            value: entry.node,
            configurable: true,
          });
          try {
            entry.fn(nativeEvent);
          } catch (err) {
            if (!hasError) {
              hasError = true;
              firstError = err;
            }
          }
        }
        if (hasError) throw firstError;
      }
      const synth = !capture ? SYNTHETIC_FROM_NATIVE[eventName] : undefined;
      if (synth !== undefined) {
        const [sName, topDown] = synth;
        const related = (nativeEvent as MouseEvent).relatedTarget;
        const sStart = topDown ? path.length - 1 : 0;
        const sEnd = topDown ? -1 : path.length;
        const sStep = topDown ? -1 : 1;
        let sQueued: Array<{ readonly node: Element; readonly fn: DomEventHandler }> | null = null;
        for (let i = sStart; i !== sEnd; i += sStep) {
          const node = path[i];
          if (node === undefined) continue;
          const fn = handlersByElement.get(node)?.get(sName);
          if (fn === undefined) continue;
          if (related instanceof Node && node.contains(related)) continue;
          if (sQueued === null) sQueued = [];
          sQueued.push({ node, fn });
        }
        if (sQueued !== null) {
          Object.defineProperty(nativeEvent, "type", { value: sName, configurable: true });
          try {
            for (const entry of sQueued) {
              Object.defineProperty(nativeEvent, "currentTarget", {
                value: entry.node,
                configurable: true,
              });
              entry.fn(nativeEvent);
            }
          } finally {
            Reflect.deleteProperty(nativeEvent, "type");
          }
        }
      }
      if (
        !capture &&
        eventName === "keydown" &&
        (targetEl.tagName === "INPUT" || targetEl.tagName === "TEXTAREA") &&
        doc?.activeElement === targetEl &&
        isNearestRoot(targetEl)
      ) {
        Object.defineProperty(nativeEvent, "type", { value: "select", configurable: true });
        try {
          for (const cap of [true, false]) {
            const sKey = handlerKey("select", cap);
            for (
              let i = cap ? path.length - 1 : 0;
              i !== (cap ? -1 : path.length);
              i += cap ? -1 : 1
            ) {
              const node = path[i];
              const fn = node !== undefined ? handlersByElement.get(node)?.get(sKey) : undefined;
              if (fn !== undefined && node !== undefined) {
                Object.defineProperty(nativeEvent, "currentTarget", {
                  value: node,
                  configurable: true,
                });
                fn(nativeEvent);
              }
            }
          }
        } finally {
          Reflect.deleteProperty(nativeEvent, "type");
        }
      }
    } finally {
      patchedEvent.stopPropagation = origStopPropagation;
      Reflect.deleteProperty(nativeEvent, "currentTarget");
      if (syntheticType !== undefined) {
        Reflect.deleteProperty(nativeEvent, "type");
      }
    }
  }

  function attachEventToContainer(container: Element | Document, eventName: string): void {
    let map = containerListeners.get(container);
    if (map === undefined) {
      map = new Map<string, EventListener>();
      containerListeners.set(container, map);
    }
    const capKey = `${eventName}:cap`;
    if (!map.has(capKey)) {
      const capListener: EventListener = (evt: Event): void => {
        dispatchDelegated(eventName, evt, true);
        if (isCaptureOnly(eventName)) {
          dispatchDelegated(eventName, evt, false);
        } else if (!evt.bubbles && !evt.cancelBubble) {
          const target = evt.target;
          if (target instanceof Element && isNearestRoot(target)) {
            target.addEventListener(
              eventName,
              (e: Event) => {
                if (!directBubbleEvents.has(e)) dispatchDelegated(eventName, e, false);
              },
              { once: true },
            );
          }
        }
      };
      container.addEventListener(eventName, capListener, true);
      map.set(capKey, capListener);
    }
    if (!isCaptureOnly(eventName) && !NON_BUBBLING_ROOT.test(eventName) && !map.has(eventName)) {
      const bubbleListener: EventListener = (evt: Event): void => {
        // Prevent duplicate dispatch when a Portal container is a DOM descendant of rootContainer.
        if (container !== rootContainer) {
          evt.stopPropagation();
        }
        dispatchDelegated(eventName, evt, false);
      };
      container.addEventListener(eventName, bubbleListener, false);
      map.set(eventName, bubbleListener);
    }
  }

  function ensureDelegated(eventName: string): void {
    if (eventName === "input" && !compositionAttached) {
      compositionAttached = true;
      rootContainer.addEventListener("compositionstart", onCompStart, true);
      rootContainer.addEventListener("compositionend", onCompEnd, true);
    }
    if (delegatedEvents.has(eventName)) return;
    delegatedEvents.add(eventName);
    for (const container of attachedContainers) {
      attachEventToContainer(container, eventName);
    }
  }

  function releaseContainer(container: Element): void {
    const count = (portalCounts.get(container) ?? 0) - 1;
    if (count > 0) {
      portalCounts.set(container, count);
      return;
    }
    portalCounts.delete(container);
    portalReactParent.delete(container);
    if (container === rootContainer) return;
    for (const [key, listener] of containerListeners.get(container) ?? []) {
      const capture = key.endsWith(":cap");
      container.removeEventListener(capture ? key.slice(0, -4) : key, listener, capture);
    }
    containerListeners.delete(container);
    attachedContainers.delete(container);
  }

  function registerContainer(container: Element | Document): void {
    if (attachedContainers.has(container)) return;
    attachedContainers.add(container);
    for (const eventName of delegatedEvents) {
      attachEventToContainer(container, eventName);
    }
  }

  registerContainer(rootContainer);

  return {
    setHandler(
      el: Element,
      eventName: string,
      capture: boolean,
      handler: DomEventHandler | undefined,
    ): void {
      const nativeName = normalizeEventName(el, eventName);
      let map = handlersByElement.get(el);
      const key = handlerKey(nativeName, capture);

      if (handler === undefined) {
        map?.delete(key);
        return;
      }

      if (map === undefined) {
        map = new Map<string, DomEventHandler>();
        handlersByElement.set(el, map);
      }
      map.set(key, handler);
      if (
        !capture &&
        !isCaptureOnly(nativeName) &&
        !isTargetOnly(nativeName) &&
        (el.tagName === "VIDEO" ||
          el.tagName === "AUDIO" ||
          el.tagName === "DIALOG" ||
          el.tagName === "IMG" ||
          nativeName === "invalid")
      ) {
        let attached = directListeners.get(el);
        if (attached === undefined) {
          attached = new Set<string>();
          directListeners.set(el, attached);
        }
        if (!attached.has(nativeName)) {
          attached.add(nativeName);
          el.addEventListener(
            nativeName,
            (e: Event) => {
              if (e.bubbles || directBubbleEvents.has(e)) return;
              directBubbleEvents.add(e);
              dispatchDelegated(nativeName, e, false);
            },
            false,
          );
        }
      }
      ensureDelegated(nativeName);
      const source = ENTER_LEAVE_SOURCE[nativeName];
      if (source !== undefined) ensureDelegated(source);
    },

    registerPortal(portalContainer: Element, reactParentHost: Element): EventBoundary {
      portalReactParent.set(portalContainer, reactParentHost);
      portalCounts.set(portalContainer, (portalCounts.get(portalContainer) ?? 0) + 1);
      registerContainer(portalContainer);
      return {
        parentBoundary: null,
        release(): void {
          releaseContainer(portalContainer);
        },
        dispatchSynthetic(eventType: string, nativeEvent: unknown): void {
          if (nativeEvent instanceof Event) {
            dispatchDelegated(eventType, nativeEvent, true);
            dispatchDelegated(eventType, nativeEvent, false);
          }
        },
      };
    },

    isComposing(el: Element): boolean {
      return composingTarget === el;
    },

    dispose(): void {
      allRoots.delete(rootContainer);
      if (doc !== null) {
        const entry = selDocs.get(doc);
        if (entry !== undefined) {
          entry.count -= 1;
          if (entry.count <= 0) {
            doc.removeEventListener("selectionchange", entry.listener, false);
            selDocs.delete(doc);
          }
        }
      }
      if (compositionAttached) {
        rootContainer.removeEventListener("compositionstart", onCompStart, true);
        rootContainer.removeEventListener("compositionend", onCompEnd, true);
        compositionAttached = false;
      }
      composingTarget = null;
      for (const [container, listeners] of containerListeners) {
        for (const [key, listener] of listeners) {
          const isCap = key.endsWith(":cap");
          container.removeEventListener(isCap ? key.slice(0, -4) : key, listener, isCap);
        }
      }
      containerListeners.clear();
      attachedContainers.clear();
      delegatedEvents.clear();
    },
  };
}
