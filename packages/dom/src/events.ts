import type { EventBoundary } from "@graftdom/core";

export type DomEventHandler = (event: Event) => void;

export interface DomEventBridge {
  sh(el: Element, eventName: string, capture: boolean, handler: DomEventHandler | undefined): void;
  sf?(handler: ((form: Element, event: Event) => void) | undefined): void;
  sp?(handler: ((target: Element, replay?: (() => void) | false) => boolean) | undefined): void;
  rp(portalContainer: Element, reactParentHost: Element): EventBoundary;
  ic(el: Element): boolean;
  /** Calls `restore` with a controlled field once an edit to it has been reported. */
  ct?(restore: (target: Element) => void): void;
  ds(): void;
}

const handlerKey = (eventName: string, capture: boolean): string =>
  capture ? `${eventName}:capture` : eventName;

// Only ever derived from over/out: a browser also sends the native enter/leave, which would run
// each handler again.
const isEnterLeave = (n: string): boolean => /^(mouse|pointer)(enter|leave)$/.test(n);
const isTargetOnly = (n: string): boolean =>
  n === "scroll" || n === "scrollend" || n === "toggle" || n === "beforetoggle";
const NON_BUBBLING_ROOT =
  /^(abort|beforetoggle|cancel|canplay|canplaythrough|close|durationchange|emptied|encrypted|ended|error|invalid|load|loadeddata|loadedmetadata|loadstart|pause|play|playing|progress|ratechange|resize|scroll|scrollend|seeked|seeking|stalled|suspend|timeupdate|toggle|volumechange|waiting)$/;
const POLYFILLED = /^(textInput|composition(start|end|update))$/;

/** `onSelect` is derived from whatever can move a selection, as in React. */
const SELECT_SOURCES = [
  "focusin",
  "focusout",
  "mousedown",
  "mouseup",
  "contextmenu",
  "dragend",
  "keydown",
  "keyup",
] as const;
const SELECTABLE_INPUT = /^(text|search|tel|url|password)$/;

/** Text fields report edits through `input`; React gives them `onChange` then, not on blur. */
function isTextControl(el: Element): boolean {
  if (el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && !/^(checkbox|radio|file)$/.test((el as HTMLInputElement).type);
}

function selectionOf(el: Element): readonly unknown[] | null {
  const field = el as HTMLInputElement;
  if (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && SELECTABLE_INPUT.test(field.type))) {
    return [el, field.selectionStart, field.selectionEnd, field.selectionDirection];
  }
  if (!(el as HTMLElement).isContentEditable) return null;
  const range = el.ownerDocument.getSelection();
  if (range === null) return null;
  return [el, range.anchorNode, range.anchorOffset, range.focusNode, range.focusOffset];
}

interface Queued {
  readonly n: Element;
  readonly f: DomEventHandler;
}

export function normalizeEventName(el: Element, name: string): string {
  if (name === "doubleclick") return "dblclick";
  if (name === "focus") return "focusin";
  if (name === "blur") return "focusout";
  if (
    name === "change" &&
    (el.tagName === "TEXTAREA" ||
      (el.tagName === "INPUT" && !/^(checkbox|radio)$/.test((el as HTMLInputElement).type)))
  ) {
    return "input";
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
const ROOT_REGISTRY_KEY = Symbol.for("graftdom.roots");
const SELECTION_DOCS_KEY = Symbol.for("graftdom.selectionDocs");
interface SelectionDocEntry {
  c: number;
  l: EventListener;
  readonly s: Set<EventListener>;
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

/** Adds the methods of React's synthetic event; returns whether a handler has stopped it. */
function adapt(event: Event): () => boolean {
  let stopped = false;
  const stop = event.stopPropagation.bind(event);
  const synthetic = event as Event & { isPropagationStopped?: () => boolean };
  Object.assign(synthetic, {
    stopPropagation(): void {
      stopped = true;
      stop();
    },
    isPropagationStopped: (): boolean => stopped,
    isDefaultPrevented: (): boolean => event.defaultPrevented,
    persist(): void {},
    nativeEvent: event,
  });
  // Asked of the event, as React does, so a handler may override the answer.
  return () => synthetic.isPropagationStopped?.() === true;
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
      const s = new Set<EventListener>();
      const l: EventListener = (event): void => {
        for (const subscriber of s) subscriber(event);
      };
      entry = { c: 0, l, s };
      selDocs.set(doc, entry);
      doc.addEventListener("selectionchange", l, false);
    }
    entry.c += 1;
  }
  const handlersByElement = new WeakMap<Element, Map<string, DomEventHandler>>();
  const portalReactParent = new WeakMap<Element, Element>();
  const directListeners = new WeakMap<Element, Set<string>>();
  const directBubbleEvents = new WeakSet<Event>();
  const attachedContainers = new Set<Element | Document>();
  const portalCounts = new Map<Element | Document, number>();
  const delegatedEvents = new Set<string>();
  const containerListeners = new Map<Element | Document, Map<string, EventListener>>();
  // As in React, `textInput` stands for `beforeinput` wherever it exists.
  const hasTextEvent = doc?.defaultView != null && "TextEvent" in doc.defaultView;
  let lastSelection: readonly unknown[] | null = null;
  // While a button or key is down, its release reports the selection, as in React.
  let selecting = false;
  let keyHeld = false;
  let selectionListener: EventListener | null = null;
  let formSubmitHandler: ((form: Element, event: Event) => void) | undefined;
  let pendingHydrationHandler:
    | ((target: Element, replay?: (() => void) | false) => boolean)
    | undefined;
  const replayed = new WeakSet<Event>();
  let composingTarget: Element | null = null;
  let compositionAttached = false;

  const onCompStart: EventListener = (evt: Event): void => {
    composingTarget = evt.target instanceof Element ? evt.target : null;
  };
  let restore: ((target: Element) => void) | undefined;
  const onCompEnd: EventListener = (evt: Event): void => {
    composingTarget = null;
    const target = evt.target;
    // Later, since Firefox sends the composed `input` after this.
    if (target instanceof Element) setTimeout(() => restore?.(target), 0);
  };
  /** A text field reports an edit through `input`, every other control through `change`. */
  const settle = (evt: Event): void => {
    const target = evt.target;
    if (restore === undefined || !(target instanceof Element) || composingTarget === target) return;
    if (evt.type === (isTextControl(target) ? "input" : "change")) restore(target);
  };

  function buildDispatchPath(target: Element): Element[] {
    const path: Element[] = [];
    let current: Element | null = target;

    while (current !== null) {
      path.push(current);
      if (current === rootContainer) break;

      // A portal container that is itself the target was rendered where it stands.
      const portalParent: Element | undefined =
        current === target ? undefined : portalReactParent.get(current);
      if (portalParent !== undefined) {
        current = portalParent;
        continue;
      }
      current = current.parentElement;
    }

    return path;
  }

  /**
   * One container dispatches each event: the innermost one around its target. A portal into
   * `document.body` would otherwise dispatch every event of the app a second time.
   */
  function owns(container: Element | Document, target: EventTarget | null): boolean {
    for (let cur = target as Node | null; cur !== null; cur = cur.parentNode) {
      // A portal does not claim events on its own container, such as `document.body` itself.
      if (cur === target && cur !== rootContainer) continue;
      if (attachedContainers.has(cur as Element)) return cur === container;
      if (container !== rootContainer && allRoots.has(cur)) return false;
    }
    // Removed by an earlier handler, or the target is outside: the root dispatches it, once.
    return container === rootContainer;
  }

  /** Whether `node` is inside what this bridge renders. */
  function holds(node: EventTarget | null): boolean {
    for (let cur = node as Node | null; cur !== null; cur = cur.parentNode) {
      const ownContainer = cur === node && cur !== rootContainer;
      if (!ownContainer && attachedContainers.has(cur as Element)) return true;
      if (allRoots.has(cur) && cur !== rootContainer) return false;
    }
    return false;
  }

  /** Handlers along `path`, outermost first when capturing. */
  function collect(
    path: readonly Element[],
    name: string,
    capture: boolean,
    length = path.length,
  ): Queued[] {
    const key = handlerKey(name, capture);
    const queued: Queued[] = [];
    for (let i = 0; i < length; i += 1) {
      const node = path[capture ? path.length - 1 - i : i];
      const fn = node === undefined ? undefined : handlersByElement.get(node)?.get(key);
      if (fn !== undefined && node !== undefined) queued.push({ n: node, f: fn });
    }
    return queued;
  }

  /** Both phases as one event, for those React makes up: `onChange` and `onSelect`. */
  const bothPhases = (path: readonly Element[], name: string): Queued[] => [
    ...collect(path, name, true),
    ...collect(path, name, false),
  ];

  const def = (o: object, k: string, value: unknown): void => {
    Object.defineProperty(o, k, { value, configurable: true });
  };
  const del = (o: object, k: string): void => {
    Reflect.deleteProperty(o, k);
  };

  /** Runs every handler until one stops propagation; the first error is rethrown after. */
  function run(event: Event, queued: readonly Queued[], stopped: () => boolean): void {
    let failed: { readonly error: unknown } | null = null;
    let previous: Element | undefined;
    for (const entry of queued) {
      // As in React, one element's other handler still runs after it stops the event.
      if (entry.n !== previous && stopped()) break;
      previous = entry.n;
      def(event, "currentTarget", entry.n);
      try {
        entry.f(event);
      } catch (error) {
        failed ??= { error };
      }
    }
    if (failed !== null) throw failed.error;
  }

  /** Runs `queued` with the event presenting itself as `overrides` describes. */
  function runAs(
    event: Event,
    overrides: Record<string, unknown>,
    queued: readonly Queued[],
  ): void {
    if (queued.length === 0) return;
    for (const key in overrides) def(event, key, overrides[key]);
    try {
      run(event, queued, adapt(event));
    } finally {
      for (const key in overrides) del(event, key);
    }
  }

  /**
   * React's enter/leave: `out` leaves and enters up to the common ancestor, and `over` only
   * enters when the pointer came from outside everything React renders.
   */
  function dispatchEnterLeave(
    event: MouseEvent,
    path: readonly Element[],
    out: boolean,
    replaying = false,
  ): void {
    const kind = event.type.startsWith("pointer") ? "pointer" : "mouse";
    // A plain `Event` has no `relatedTarget` at all.
    const related = event.relatedTarget ?? null;
    const known = !replaying && related !== null && holds(related);
    if (!out && known) return;
    const toPath = out && known ? buildDispatchPath(related as Element) : [];
    if (out) {
      const left = path.filter((node) => !toPath.includes(node));
      runAs(event, { type: `${kind}leave` }, collect(left, `${kind}leave`, false));
    }
    const entered = out ? toPath.filter((node) => !path.includes(node)) : path;
    const queued = collect(entered, `${kind}enter`, false).reverse();
    const flipped = out ? { target: related, relatedTarget: path[0] } : {};
    runAs(event, { type: `${kind}enter`, ...flipped }, queued);
  }

  function dispatchSelect(event: Event): void {
    const el = doc?.activeElement ?? null;
    if (el === null || selecting || !holds(el)) return;
    const next = selectionOf(el);
    if (next === null || lastSelection?.every((part, i) => part === next[i]) === true) return;
    lastSelection = next;
    const path = buildDispatchPath(el);
    runAs(event, { type: "select", target: el }, bothPhases(path, "select"));
  }

  function trackSelection(eventName: string, event: Event): void {
    if (eventName === "focusin" || eventName === "focusout") {
      lastSelection = null;
      keyHeld = false;
    } else if (eventName === "mousedown") selecting = true;
    else if (eventName === "keydown" || eventName === "keyup") {
      keyHeld = eventName === "keydown";
      dispatchSelect(event);
    } else {
      selecting = false;
      dispatchSelect(event);
    }
  }

  function isNearestRoot(target: Element): boolean {
    for (let cur: Node | null = target; cur !== null; cur = cur.parentNode) {
      if (cur === rootContainer) return true;
      if (allRoots.has(cur)) return false;
    }
    // Portal content never meets the root container on the way up.
    return true;
  }

  function dispatchDelegated(eventName: string, nativeEvent: Event, capture: boolean): boolean {
    const replaying = replayed.has(nativeEvent);
    const rawTarget = nativeEvent.target;
    if (rawTarget === null || typeof rawTarget !== "object" || (rawTarget as Node).nodeType !== 1) {
      return false;
    }
    const targetEl = rawTarget as Element;
    if (eventName === "loadstart" && targetEl.tagName !== "VIDEO" && targetEl.tagName !== "AUDIO") {
      return false;
    }

    if (eventName === "beforeinput" && hasTextEvent) return false;

    const origStopPropagation = nativeEvent.stopPropagation.bind(nativeEvent);
    const stopped = adapt(nativeEvent);

    const syntheticType =
      eventName === "focusin"
        ? "focus"
        : eventName === "focusout"
          ? "blur"
          : eventName === "textInput"
            ? "beforeinput"
            : undefined;
    if (syntheticType !== undefined) def(nativeEvent, "type", syntheticType);

    try {
      const over = eventName === "mouseover" || eventName === "pointerover";
      const out = eventName === "mouseout" || eventName === "pointerout";
      if (pendingHydrationHandler !== undefined && capture && !replaying) {
        // A real event, as in React, so a root nested inside or around this one sees it too.
        const replay = over
          ? (): void => {
              const Clone = nativeEvent.constructor as new (type: string, init: Event) => Event;
              const clone = new Clone(eventName, nativeEvent);
              replayed.add(clone);
              targetEl.dispatchEvent(clone);
            }
          : out
            ? false
            : undefined;
        if (pendingHydrationHandler(targetEl, replay) === true) {
          nativeEvent.stopPropagation();
          return true;
        }
      }
      const path = buildDispatchPath(targetEl);
      const name = eventName === "textInput" ? "beforeinput" : eventName;
      const length = !capture && isTargetOnly(eventName) ? 1 : path.length;
      // A text field's `change` is noise: it already had `onChange` for each edit.
      if (!(eventName === "change" && isTextControl(targetEl))) {
        run(nativeEvent, collect(path, name, capture, length), stopped);
      }
      // As in React, only the innermost root reports an edit as `onChange`.
      if (!capture && eventName === "input" && isTextControl(targetEl) && isNearestRoot(targetEl)) {
        runAs(nativeEvent, { type: "change" }, bothPhases(path, "change"));
      }
      if (!capture) {
        if (out || over) {
          dispatchEnterLeave(nativeEvent as MouseEvent, path, out, replaying);
        }
        if (
          selectionListener !== null &&
          (SELECT_SOURCES as readonly string[]).includes(eventName)
        ) {
          trackSelection(eventName, nativeEvent);
        }
        if (
          eventName === "submit" &&
          formSubmitHandler !== undefined &&
          !nativeEvent.defaultPrevented
        ) {
          const formEl = targetEl.tagName === "FORM" ? targetEl : targetEl.closest("form");
          if (formEl !== null) formSubmitHandler(formEl, nativeEvent);
        }
      }
      return stopped();
    } finally {
      nativeEvent.stopPropagation = origStopPropagation;
      del(nativeEvent, "currentTarget");
      if (syntheticType !== undefined) del(nativeEvent, "type");
    }
  }

  function attachEventToContainer(container: Element | Document, eventName: string): void {
    let map = containerListeners.get(container);
    if (map === undefined) {
      map = new Map<string, EventListener>();
      containerListeners.set(container, map);
    }
    const poly = POLYFILLED.test(eventName);
    const capKey = `${eventName}:cap`;
    if (!poly && !map.has(capKey)) {
      const capListener: EventListener = (evt: Event): void => {
        if (!owns(container, evt.target)) return;
        dispatchDelegated(eventName, evt, true);
        if (!evt.bubbles && !evt.cancelBubble) {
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
        // Stopped here, the event never reaches the bubble listener.
        if (evt.cancelBubble) settle(evt);
      };
      container.addEventListener(eventName, capListener, true);
      map.set(capKey, capListener);
    }
    if (!NON_BUBBLING_ROOT.test(eventName) && !map.has(eventName)) {
      const bubbleListener: EventListener = (evt: Event): void => {
        if (!owns(container, evt.target)) return;
        if (poly) {
          if (!dispatchDelegated(eventName, evt, true)) dispatchDelegated(eventName, evt, false);
        } else {
          dispatchDelegated(eventName, evt, false);
        }
        settle(evt);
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

  const unlisten = (c: Element | Document): void => {
    for (const [k, l] of containerListeners.get(c) ?? []) {
      const cap = k.endsWith(":cap");
      c.removeEventListener(cap ? k.slice(0, -4) : k, l, cap);
    }
  };

  function releaseContainer(container: Element): void {
    const count = (portalCounts.get(container) ?? 0) - 1;
    if (count > 0) {
      portalCounts.set(container, count);
      return;
    }
    portalCounts.delete(container);
    portalReactParent.delete(container);
    if (container === rootContainer) return;
    unlisten(container);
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
    sh(
      el: Element,
      eventName: string,
      capture: boolean,
      handler: DomEventHandler | undefined,
    ): void {
      // Kept apart from `input`, so one element can have both `onInput` and `onChange`.
      const nativeName = eventName === "change" ? eventName : normalizeEventName(el, eventName);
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
      if (isEnterLeave(nativeName)) {
        const kind = nativeName.startsWith("pointer") ? "pointer" : "mouse";
        ensureDelegated(`${kind}over`);
        ensureDelegated(`${kind}out`);
        return;
      }
      if (nativeName === "select") {
        for (const source of SELECT_SOURCES) ensureDelegated(source);
        if (selectionListener === null && doc !== null) {
          selectionListener = (event: Event): void => {
            // As in React, a change reported on a field is left to the key or mouse that made it.
            if (!keyHeld && !holds(event.target)) dispatchSelect(event);
          };
          // As in React, a `document` root never hears `selectionchange`.
          if (rootContainer !== doc) selDocs.get(doc)?.s.add(selectionListener);
        }
        return;
      }
      if (nativeName === "beforeinput") {
        ensureDelegated("textInput");
        ensureDelegated("beforeinput");
        return;
      }
      if (nativeName === "change") ensureDelegated("input");
      if (
        !capture &&
        !isTargetOnly(nativeName) &&
        (/^(VIDEO|AUDIO|DIALOG|IMG)$/.test(el.tagName) || nativeName === "invalid")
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
    },

    sf(handler: ((form: Element, event: Event) => void) | undefined): void {
      formSubmitHandler = handler;
      if (handler !== undefined) ensureDelegated("submit");
    },

    sp(handler: ((target: Element, replay?: (() => void) | false) => boolean) | undefined): void {
      pendingHydrationHandler = handler;
      if (handler !== undefined) {
        ensureDelegated("click");
        ensureDelegated("mouseover");
      }
    },

    rp(portalContainer: Element, reactParentHost: Element): EventBoundary {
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

    ic(el: Element): boolean {
      return composingTarget === el;
    },

    ct(fn: (target: Element) => void): void {
      restore = fn;
      ensureDelegated("input");
      ensureDelegated("change");
    },

    ds(): void {
      allRoots.delete(rootContainer);
      const entry = doc !== null ? selDocs.get(doc) : undefined;
      if (entry !== undefined) {
        if (selectionListener !== null) {
          entry.s.delete(selectionListener);
          selectionListener = null;
        }
        entry.c -= 1;
        if (entry.c <= 0) {
          doc?.removeEventListener("selectionchange", entry.l, false);
          selDocs.delete(doc as Document);
        }
      }
      if (compositionAttached) {
        rootContainer.removeEventListener("compositionstart", onCompStart, true);
        rootContainer.removeEventListener("compositionend", onCompEnd, true);
        compositionAttached = false;
      }
      composingTarget = null;
      for (const c of containerListeners.keys()) unlisten(c);
      containerListeners.clear();
      attachedContainers.clear();
      delegatedEvents.clear();
    },
  };
}
