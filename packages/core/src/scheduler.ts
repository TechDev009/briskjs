import type { PriorityLane, ScheduledTask, Scheduler } from "./contracts.ts";

interface QueuedWork {
  readonly w: () => void;
  c: boolean;
}

const NOOP_TASK: ScheduledTask = { cancel() {} };

/**
 * Microtask-batched scheduler.
 * - "sync" lane executes immediately or on flushSync().
 * - "default" / "transition" lanes batch into a single microtask flush.
 */
export function createMicrotaskScheduler(
  enqueueMicrotask: (fn: () => void) => void = (fn) => {
    void Promise.resolve().then(fn);
  },
): Scheduler {
  const queue: QueuedWork[] = [];
  let scheduled = false;
  let flushing = false;

  function flush(): void {
    if (flushing) return;
    flushing = true;
    scheduled = false;
    try {
      while (queue.length > 0) {
        const batch = queue.splice(0, queue.length);
        for (const item of batch) {
          if (!item.c) {
            item.w();
          }
        }
      }
    } finally {
      flushing = false;
      if (queue.length > 0 && !scheduled) {
        scheduled = true;
        enqueueMicrotask(flush);
      }
    }
  }

  return {
    schedule(lane: PriorityLane, work: () => void): ScheduledTask {
      if (lane === "sync") {
        work();
        return NOOP_TASK;
      }

      const item: QueuedWork = { w: work, c: false };
      queue.push(item);

      if (!scheduled && !flushing) {
        scheduled = true;
        enqueueMicrotask(flush);
      }

      return {
        cancel(): void {
          item.c = true;
        },
      };
    },

    flushSync(): void {
      flush();
    },
  };
}

export interface TimeSlicedSchedulerOptions {
  readonly frameBudgetMs?: number;
  readonly now?: () => number;
  readonly scheduleMacrotask?: (fn: () => void) => void;
}

function createMacrotaskPoster(): (fn: () => void) => void {
  if (typeof MessageChannel !== "undefined") {
    const channel = new MessageChannel();
    let pending: (() => void) | null = null;
    channel.port1.onmessage = (): void => {
      const fn = pending;
      pending = null;
      fn?.();
    };
    return (fn: () => void): void => {
      pending = fn;
      channel.port2.postMessage(null);
    };
  }
  return (fn: () => void): void => {
    setTimeout(fn, 0);
  };
}

/** Runs `fn` after the host has had a turn to paint and handle input. */
export function yieldToHost(fn: () => void): void {
  if (typeof MessageChannel === "undefined") {
    setTimeout(fn, 0);
    return;
  }
  const channel = new MessageChannel();
  channel.port1.onmessage = (): void => {
    // Closed each time: an open port would keep a Node process alive.
    channel.port1.close();
    fn();
  };
  channel.port2.postMessage(null);
}

/**
 * Priority time-sliced scheduler with O(1) head-pointer FIFO queues (zero splice/shift
 * allocations). Drains `"default"` before `"transition"` and yields back to the host
 * after `frameBudgetMs` (default 5 ms) when work remains.
 */
export function createTimeSlicedScheduler(options: TimeSlicedSchedulerOptions = {}): Scheduler {
  const budget = options.frameBudgetMs ?? 5;
  const now = options.now ?? (() => performance.now());
  const postSlice = options.scheduleMacrotask ?? createMacrotaskPoster();

  const queues: [QueuedWork[], QueuedWork[]] = [[], []];
  const heads: [number, number] = [0, 0];
  let scheduled = false;
  let flushing = false;

  const hasPending = (): boolean => heads[0] < queues[0].length || heads[1] < queues[1].length;

  function drain(respectBudget: boolean): void {
    if (flushing) return;
    flushing = true;
    scheduled = false;
    const start = respectBudget ? now() : 0;
    try {
      while (hasPending()) {
        const i = heads[0] < queues[0].length ? 0 : 1;
        const item = queues[i][heads[i]++];
        if (item !== undefined && !item.c) item.w();
        if (respectBudget && hasPending() && now() - start >= budget) break;
      }
      for (const i of [0, 1] as const) {
        if (heads[i] >= queues[i].length) {
          queues[i].length = 0;
          heads[i] = 0;
        }
      }
    } finally {
      flushing = false;
      if (hasPending() && !scheduled) {
        scheduled = true;
        postSlice(runSlice);
      }
    }
  }

  const runSlice = (): void => drain(true);

  return {
    schedule(lane: PriorityLane, work: () => void): ScheduledTask {
      if (lane === "sync") {
        work();
        return NOOP_TASK;
      }

      const item: QueuedWork = { w: work, c: false };
      queues[lane === "default" ? 0 : 1].push(item);

      if (!scheduled && !flushing) {
        scheduled = true;
        postSlice(runSlice);
      }

      return {
        cancel(): void {
          item.c = true;
        },
      };
    },

    flushSync(): void {
      drain(false);
    },
  };
}

/**
 * Cooperatively processes a large list of items across scheduler slices so UI input
 * remains responsive. Canceling the returned task stops any remaining items cleanly.
 */
export function scheduleChunked<T>(
  scheduler: Scheduler,
  items: readonly T[],
  work: (item: T, index: number) => void,
  options: {
    readonly lane?: PriorityLane;
    readonly chunkSize?: number;
    readonly onComplete?: () => void;
  } = {},
): ScheduledTask {
  const lane = options.lane ?? "transition";
  const chunkSize = Math.max(1, options.chunkSize ?? 64);
  const total = items.length;
  let index = 0;
  let canceled = false;
  let activeTask: ScheduledTask = NOOP_TASK;

  if (total === 0) {
    options.onComplete?.();
    return NOOP_TASK;
  }

  const runChunk = (): void => {
    const end = Math.min(total, index + chunkSize);
    while (index < end && !canceled) work(items[index] as T, index++);
    if (canceled) return;
    if (index < total) activeTask = scheduler.schedule(lane, runChunk);
    else options.onComplete?.();
  };

  activeTask = scheduler.schedule(lane, runChunk);
  return {
    cancel(): void {
      canceled = true;
      activeTask.cancel();
    },
  };
}
