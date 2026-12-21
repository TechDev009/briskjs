import { type CreateRootOptions, type DomRoot, hydrateRoot } from "./client.ts";

export { hydrateRoot };

const REPLAYABLE_EVENTS: readonly string[] = ["click", "input", "change", "keydown", "submit"];

export interface HydrationReplayController {
  replay(): void;
  dispose(): void;
}

/**
 * Captures discrete user interactions targeting `container` while hydration or
 * async Suspense boundaries are pending, then safely replays them onto the
 * hydrated DOM nodes and immediately detaches capture listeners.
 */
export function createHydrationEventQueue(container: Element): HydrationReplayController {
  const queue: Event[] = [];

  const capture: EventListener = (ev: Event): void => {
    if (ev.target !== null) queue.push(ev);
  };

  for (const name of REPLAYABLE_EVENTS) {
    container.addEventListener(name, capture, true);
  }

  let disposed = false;

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const name of REPLAYABLE_EVENTS) {
      container.removeEventListener(name, capture, true);
    }
  };

  return {
    dispose,
    replay(): void {
      dispose();
      const EventCtor = container.ownerDocument?.defaultView?.Event ?? globalThis.Event;
      for (const ev of queue) {
        const target = ev.target;
        if (target === null) continue;
        if (target instanceof Node && !container.contains(target)) continue;
        target.dispatchEvent(new EventCtor(ev.type, { bubbles: ev.bubbles, cancelable: true }));
      }
      queue.length = 0;
    },
  };
}

/**
 * Hydrates a container while capturing and replaying any discrete events that
 * arrived during initial mount/hydration commit.
 */
export function hydrateRootWithReplay(
  container: Element,
  initialChildren: unknown,
  options: CreateRootOptions = {},
): DomRoot {
  const queue = createHydrationEventQueue(container);
  try {
    return hydrateRoot(container, initialChildren, options);
  } finally {
    queue.replay();
  }
}
