import type { PriorityLane, ScheduledTask, Scheduler } from "./contracts.ts";

interface QueuedWork {
  readonly lane: PriorityLane;
  readonly work: () => void;
  canceled: boolean;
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
          if (!item.canceled) {
            item.work();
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

      const item: QueuedWork = { lane, work, canceled: false };
      queue.push(item);

      if (!scheduled && !flushing) {
        scheduled = true;
        enqueueMicrotask(flush);
      }

      return {
        cancel(): void {
          item.canceled = true;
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

/**
 * Priority time-sliced scheduler with O(1) head-pointer FIFO queues (zero splice/shift
 * allocations). Drains `"default"` before `"transition"` and yields back to the host
 * after `frameBudgetMs` (default 5 ms) when work remains.
 */
export function createTimeSlicedScheduler(options: TimeSlicedSchedulerOptions = {}): Scheduler {
  const budget = options.frameBudgetMs ?? 5;
  const now = options.now ?? (() => performance.now());
  const postSlice = options.scheduleMacrotask ?? createMacrotaskPoster();

  const defaultQueue: QueuedWork[] = [];
  const transitionQueue: QueuedWork[] = [];
  let defaultHead = 0;
  let transitionHead = 0;
  let scheduled = false;
  let flushing = false;

  const hasPending = (): boolean =>
    defaultHead < defaultQueue.length || transitionHead < transitionQueue.length;

  function compactIfEmpty(): void {
    if (defaultHead >= defaultQueue.length) {
      defaultQueue.length = 0;
      defaultHead = 0;
    }
    if (transitionHead >= transitionQueue.length) {
      transitionQueue.length = 0;
      transitionHead = 0;
    }
  }

  function nextTask(): QueuedWork | undefined {
    if (defaultHead < defaultQueue.length) {
      return defaultQueue[defaultHead++];
    }
    if (transitionHead < transitionQueue.length) {
      return transitionQueue[transitionHead++];
    }
    return undefined;
  }

  function drain(respectBudget: boolean): void {
    if (flushing) return;
    flushing = true;
    scheduled = false;
    const start = respectBudget ? now() : 0;
    try {
      while (hasPending()) {
        const item = nextTask();
        if (item !== undefined && !item.canceled) {
          item.work();
        }
        if (respectBudget && hasPending() && now() - start >= budget) {
          break;
        }
      }
      compactIfEmpty();
    } finally {
      flushing = false;
      if (hasPending() && !scheduled) {
        scheduled = true;
        postSlice(runSlice);
      }
    }
  }

  function runSlice(): void {
    drain(true);
  }

  return {
    schedule(lane: PriorityLane, work: () => void): ScheduledTask {
      if (lane === "sync") {
        work();
        return NOOP_TASK;
      }

      const item: QueuedWork = { lane, work, canceled: false };
      if (lane === "default") defaultQueue.push(item);
      else transitionQueue.push(item);

      if (!scheduled && !flushing) {
        scheduled = true;
        postSlice(runSlice);
      }

      return {
        cancel(): void {
          item.canceled = true;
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
    if (canceled) return;
    const end = Math.min(total, index + chunkSize);
    while (index < end && !canceled) {
      work(items[index] as T, index);
      index += 1;
    }
    if (!canceled && index < total) {
      activeTask = scheduler.schedule(lane, runChunk);
    } else if (!canceled) {
      options.onComplete?.();
    }
  };

  activeTask = scheduler.schedule(lane, runChunk);
  return {
    cancel(): void {
      canceled = true;
      activeTask.cancel();
    },
  };
}
