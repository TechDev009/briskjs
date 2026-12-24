import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "@graftdom/core";

export function useSyncExternalStoreWithSelector<Snapshot, Selection>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => Snapshot,
  getServerSnapshot: undefined | null | (() => Snapshot),
  selector: (snapshot: Snapshot) => Selection,
  isEqual?: (a: Selection, b: Selection) => boolean,
): Selection {
  const instRef = useRef<{ hasValue: boolean; value: Selection } | null>(null);
  let inst = instRef.current;
  if (inst === null) {
    inst = { hasValue: false, value: undefined as unknown as Selection };
    instRef.current = inst;
  }

  const [getSelection, getServerSelection] = useMemo(() => {
    let hasMemo = false;
    let memoizedSnapshot: Snapshot;
    let memoizedSelection: Selection;

    const memoizedSelector = (nextSnapshot: Snapshot): Selection => {
      if (!hasMemo) {
        hasMemo = true;
        memoizedSnapshot = nextSnapshot;
        const nextSelection = selector(nextSnapshot);
        if (isEqual !== undefined && inst.hasValue && isEqual(inst.value, nextSelection)) {
          memoizedSelection = inst.value;
          return inst.value;
        }
        memoizedSelection = nextSelection;
        return nextSelection;
      }
      const prevSelection = memoizedSelection;
      if (Object.is(memoizedSnapshot, nextSnapshot)) {
        return prevSelection;
      }
      const nextSelection = selector(nextSnapshot);
      if (isEqual?.(prevSelection, nextSelection)) {
        memoizedSnapshot = nextSnapshot;
        return prevSelection;
      }
      memoizedSnapshot = nextSnapshot;
      memoizedSelection = nextSelection;
      return nextSelection;
    };

    const getSnap = (): Selection => memoizedSelector(getSnapshot());
    const getServerSnap =
      getServerSnapshot === undefined || getServerSnapshot === null
        ? undefined
        : (): Selection => memoizedSelector(getServerSnapshot());

    return [getSnap, getServerSnap] as const;
  }, [getSnapshot, getServerSnapshot, selector, isEqual]);

  const value = useSyncExternalStore(subscribe, getSelection, getServerSelection);
  useEffect(() => {
    inst.hasValue = true;
    inst.value = value;
  }, [value]);

  return useCallback(() => value, [value])();
}
