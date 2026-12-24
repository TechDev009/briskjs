import { observable } from "@legendapp/state";
import { useSelector as useLegend } from "@legendapp/state/react";
import { useStore as useNanoStore } from "@nanostores/react";
import { computed, signal } from "@preact/signals-react";
import { useSignals } from "@preact/signals-react/runtime";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import { Store, useStore as useTanStore } from "@tanstack/react-store";
import { useMachine } from "@xstate/react";
import { produce } from "immer";
import { atom, useAtom } from "jotai";
import { makeAutoObservable, observable as mobxObservable, runInAction } from "mobx";
import { observer } from "mobx-react-lite";
import { atom as nanoAtom } from "nanostores";
import { useState, useSyncExternalStore } from "react";
import { Provider, useDispatch, useSelector } from "react-redux";
import { createContext, useContextSelector } from "use-context-selector";
import { useImmer } from "use-immer";
import { proxy, useSnapshot } from "valtio";
import { createActor, createMachine } from "xstate";
import { create } from "zustand";
import { demo } from "./demo.js";

/** Every demo counts, so one button and one number show the store reaching React. */
const Counter = ({ value, onAdd }) => (
  <button type="button" id="t" onClick={onAdd}>
    Count: {value}
  </button>
);
const click = ["click", "#t"];

const useZustand = create((set) => ({ n: 0, add: () => set((s) => ({ n: s.n + 1 })) }));
const jotaiAtom = atom(0);
const slice = createSlice({
  name: "n",
  initialState: 0,
  reducers: { add: (n) => n + 1 },
});
const reduxStore = configureStore({ reducer: slice.reducer });
const toolkitStore = configureStore({ reducer: slice.reducer });
const box = mobxObservable({ n: 0 });
class Tally {
  n = 0;
  constructor() {
    makeAutoObservable(this);
  }
  add() {
    this.n += 1;
  }
}
const tally = new Tally();
const state = proxy({ n: 0 });
const toggle = createMachine({
  initial: "off",
  states: { off: { on: { FLIP: "on" } }, on: { on: { FLIP: "off" } } },
});
const $count = nanoAtom(0);
const $plain = nanoAtom(0);
const legend = observable(0);
const count = signal(0);
const double = computed(() => count.value * 2);
const tanStore = new Store(0);
const Ctx = createContext(null);

function Redux() {
  const n = useSelector((s) => s);
  const dispatch = useDispatch();
  return <Counter value={n} onAdd={() => dispatch(slice.actions.add())} />;
}
function Selected() {
  const n = useContextSelector(Ctx, (v) => v[0]);
  const set = useContextSelector(Ctx, (v) => v[1]);
  return <Counter value={n} onAdd={() => set((x) => x + 1)} />;
}

export const demos = [
  demo(
    "zustand",
    () => {
      const { n, add } = useZustand();
      return <Counter value={n} onAdd={add} />;
    },
    click,
  ),
  demo(
    "jotai",
    () => {
      const [n, set] = useAtom(jotaiAtom);
      return <Counter value={n} onAdd={() => set(n + 1)} />;
    },
    click,
  ),
  demo(
    "@reduxjs/toolkit",
    () => {
      const n = useSyncExternalStore(toolkitStore.subscribe, toolkitStore.getState);
      return <Counter value={n} onAdd={() => toolkitStore.dispatch(slice.actions.add())} />;
    },
    click,
  ),
  demo(
    "react-redux",
    () => (
      <Provider store={reduxStore}>
        <Redux />
      </Provider>
    ),
    click,
  ),
  demo(
    "mobx",
    () => {
      const n = useSyncExternalStore(
        (notify) => {
          const timer = setInterval(notify, 30);
          return () => clearInterval(timer);
        },
        () => box.n,
      );
      return <Counter value={n} onAdd={() => runInAction(() => (box.n += 1))} />;
    },
    click,
  ),
  demo(
    "mobx-react-lite",
    observer(() => <Counter value={tally.n} onAdd={() => tally.add()} />),
    click,
  ),
  demo(
    "valtio",
    () => <Counter value={useSnapshot(state).n} onAdd={() => (state.n += 1)} />,
    click,
  ),
  demo(
    "xstate",
    () => {
      const [actor] = useState(() => createActor(toggle).start());
      const value = useSyncExternalStore(
        (notify) => actor.subscribe(notify).unsubscribe,
        () => actor.getSnapshot().value,
      );
      return <Counter value={value} onAdd={() => actor.send({ type: "FLIP" })} />;
    },
    click,
  ),
  demo(
    "@xstate/react",
    () => {
      const [snapshot, send] = useMachine(toggle);
      return <Counter value={snapshot.value} onAdd={() => send({ type: "FLIP" })} />;
    },
    click,
  ),
  demo(
    "nanostores",
    () => {
      const n = useSyncExternalStore(
        (notify) => $plain.listen(notify),
        () => $plain.get(),
      );
      return <Counter value={n} onAdd={() => $plain.set(n + 1)} />;
    },
    click,
  ),
  demo(
    "@nanostores/react",
    () => {
      const n = useNanoStore($count);
      return <Counter value={n} onAdd={() => $count.set(n + 1)} />;
    },
    click,
  ),
  demo(
    "@legendapp/state",
    () => <Counter value={useLegend(legend)} onAdd={() => legend.set((n) => n + 1)} />,
    click,
  ),
  demo(
    "@preact/signals-react",
    () => {
      useSignals();
      return (
        <Counter value={`${count.value}, doubled ${double.value}`} onAdd={() => count.value++} />
      );
    },
    click,
  ),
  demo(
    "@tanstack/react-store",
    () => (
      <Counter
        value={useTanStore(tanStore, (n) => n)}
        onAdd={() => tanStore.setState((n) => n + 1)}
      />
    ),
    click,
  ),
  demo(
    "immer",
    () => {
      const [list, set] = useState({ items: ["a"] });
      return (
        <Counter
          value={list.items.join("")}
          onAdd={() => set(produce((draft) => void draft.items.push("b")))}
        />
      );
    },
    click,
  ),
  demo(
    "use-immer",
    () => {
      const [value, update] = useImmer({ n: 0 });
      return <Counter value={value.n} onAdd={() => update((draft) => void (draft.n += 1))} />;
    },
    click,
  ),
  demo(
    "use-context-selector",
    () => (
      <Ctx.Provider value={useState(0)}>
        <Selected />
      </Ctx.Provider>
    ),
    click,
  ),
];
