import { useCounter as useMantineCounter } from "@mantine/hooks";
import { useToggle as useHookzToggle } from "@react-hookz/web";
import { useToggle as useUiToggle } from "@uidotdev/usehooks";
import { useBoolean } from "ahooks";
import { useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { useInView } from "react-intersection-observer";
import { mergeRefs } from "react-merge-refs";
import { useMediaQuery } from "react-responsive";
import { useStopwatch } from "react-timer-hook";
import { useToggle as useReactUseToggle } from "react-use";
import useMeasure from "react-use-measure";
import useConstant from "use-constant";
import { useDebounce } from "use-debounce";
import useDeepCompareEffect from "use-deep-compare-effect";
import useLocalStorageState from "use-local-storage-state";
import { useMemoOne } from "use-memo-one";
import { useCounter } from "usehooks-ts";
import { demo } from "./demo.js";

const Press = ({ onClick, children }) => (
  <button type="button" id="t" onClick={onClick}>
    {children}
  </button>
);
const click = ["click", "#t"];
const word = (on) => (on ? "on" : "off");

export const demos = [
  demo(
    "@mantine/hooks",
    () => {
      const [n, { increment }] = useMantineCounter(0);
      return <Press onClick={increment}>Count: {n}</Press>;
    },
    click,
  ),
  demo(
    "ahooks",
    () => {
      const [on, { toggle }] = useBoolean(false);
      return <Press onClick={toggle}>Switch is {word(on)}</Press>;
    },
    click,
  ),
  demo(
    "react-use",
    () => {
      const [on, toggle] = useReactUseToggle(false);
      return <Press onClick={toggle}>Switch is {word(on)}</Press>;
    },
    click,
  ),
  demo(
    "usehooks-ts",
    () => {
      const { count, increment } = useCounter(0);
      return <Press onClick={increment}>Count: {count}</Press>;
    },
    click,
  ),
  demo(
    "@uidotdev/usehooks",
    () => {
      const [on, toggle] = useUiToggle(false);
      return <Press onClick={() => toggle()}>Switch is {word(on)}</Press>;
    },
    click,
  ),
  demo(
    "@react-hookz/web",
    () => {
      const [on, toggle] = useHookzToggle(false);
      return <Press onClick={() => toggle()}>Switch is {word(on)}</Press>;
    },
    click,
  ),
  demo(
    "use-debounce",
    () => {
      const [text, setText] = useState("");
      const [late] = useDebounce(text, 20);
      return (
        <>
          <input id="q" value={text} onChange={(e) => setText(e.target.value)} />
          <p>Debounced: {late}</p>
        </>
      );
    },
    ["type", "#q", "hello"],
  ),
  demo(
    "use-local-storage-state",
    () => {
      const [n, setN] = useLocalStorageState("gallery-count", { defaultValue: 5 });
      return <Press onClick={() => setN(n + 1)}>Stored: {n}</Press>;
    },
    click,
  ),
  demo("use-memo-one", () => <p>Memo: {useMemoOne(() => 6 * 7, [])}</p>),
  demo("use-constant", () => <p>Constant: {useConstant(() => "once")}</p>),
  demo(
    "use-deep-compare-effect",
    () => {
      const [n, setN] = useState(0);
      const [runs, setRuns] = useState(0);
      useDeepCompareEffect(() => setRuns((r) => r + 1), [{ fixed: true }]);
      return (
        <Press onClick={() => setN(n + 1)}>
          Renders {n}, effect runs {runs}
        </Press>
      );
    },
    click,
  ),
  demo(
    "react-hotkeys-hook",
    () => {
      const [n, setN] = useState(0);
      useHotkeys("k", () => setN((v) => v + 1));
      return <p>Pressed K {n} times</p>;
    },
    ["press", "k"],
  ),
  demo("react-intersection-observer", () => {
    const { ref, inView } = useInView();
    return <p ref={ref}>{inView ? "In view" : "Out of view"}</p>;
  }),
  demo("react-use-measure", () => {
    const [ref, bounds] = useMeasure();
    return (
      <div ref={ref} className="swatch" style={{ width: 200 }}>
        Measured width: {bounds.width}
      </div>
    );
  }),
  demo("react-responsive", () => (
    <p>{useMediaQuery({ minWidth: 200 }) ? "Wide enough" : "Narrow"}</p>
  )),
  demo(
    "react-timer-hook",
    () => {
      const watch = useStopwatch({ autoStart: false });
      return <Press onClick={watch.start}>{watch.isRunning ? "Running" : "Start timer"}</Press>;
    },
    click,
  ),
  demo("react-merge-refs", () => {
    const [seen, setSeen] = useState([]);
    const [ref] = useState(() =>
      mergeRefs(["first", "second"].map((n) => (el) => el && setSeen((s) => [...s, n]))),
    );
    return <p ref={ref}>Refs attached: {seen.join(", ")}</p>;
  }),
];
