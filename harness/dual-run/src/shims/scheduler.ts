export const unstable_NormalPriority = 3;
export const unstable_UserBlockingPriority = 2;
export const unstable_ImmediatePriority = 1;
export const unstable_LowPriority = 4;
export const unstable_IdlePriority = 5;

export function unstable_runWithPriority<T>(_priority: number, callback: () => T): T {
  return callback();
}
