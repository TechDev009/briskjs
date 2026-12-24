import { DndContext, useDraggable } from "@dnd-kit/core";
import { SortableContext, useSortable } from "@dnd-kit/sortable";
import { useAutoAnimate } from "@formkit/auto-animate/react";
import { animated, useSpring } from "@react-spring/web";
import { useDrag } from "@use-gesture/react";
import { motion } from "framer-motion";
import { useState } from "react";
import Confetti from "react-confetti";
import CountUpModule from "react-countup";
import { TypeAnimation } from "react-type-animation";
import { TransformComponent, TransformWrapper } from "react-zoom-pan-pinch";
import { StickToBottom } from "use-stick-to-bottom";
import { demo } from "./demo.js";

// CommonJS default export: under "type": "module" the import is the whole module object.
const CountUp = CountUpModule.default ?? CountUpModule;

function Draggable() {
  const { attributes, listeners, setNodeRef } = useDraggable({ id: "card" });
  return (
    <div ref={setNodeRef} className="swatch" {...listeners} {...attributes}>
      Drag me
    </div>
  );
}

function Row({ id }) {
  const { attributes, listeners, setNodeRef } = useSortable({ id });
  return (
    <li ref={setNodeRef} {...attributes} {...listeners}>
      {id}
    </li>
  );
}

export const demos = [
  demo(
    "framer-motion",
    () => {
      const [on, setOn] = useState(false);
      return (
        <>
          <button type="button" id="t" onClick={() => setOn(true)}>
            Move
          </button>
          <motion.div
            className="swatch"
            initial={{ x: 0, opacity: 0.5 }}
            animate={on ? { x: 60, opacity: 1 } : { x: 0, opacity: 0.5 }}
            transition={{ duration: 0 }}
          >
            Animated
          </motion.div>
        </>
      );
    },
    ["click", "#t"],
  ),
  demo("@react-spring/web", () => {
    const style = useSpring({ from: { opacity: 0 }, to: { opacity: 1 }, immediate: true });
    return (
      <animated.div style={style} className="swatch">
        Sprung
      </animated.div>
    );
  }),
  demo(
    "@formkit/auto-animate",
    () => {
      const [items, setItems] = useState(["One", "Two"]);
      const [ref] = useAutoAnimate({ duration: 1 });
      return (
        <>
          <button type="button" id="t" onClick={() => setItems([...items, "Three"])}>
            Add
          </button>
          <ul ref={ref}>
            {items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </>
      );
    },
    ["click", "#t"],
  ),
  demo("@use-gesture/react", () => {
    const bind = useDrag(() => {});
    return (
      <div {...bind()} className="swatch" style={{ touchAction: "none" }}>
        Gesture target
      </div>
    );
  }),
  demo("@dnd-kit/core", () => (
    <DndContext>
      <Draggable />
    </DndContext>
  )),
  demo("@dnd-kit/sortable", () => (
    <DndContext>
      <SortableContext items={["Design", "Build", "Ship"]}>
        <ul>
          {["Design", "Build", "Ship"].map((id) => (
            <Row key={id} id={id} />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  )),
  demo("react-countup", () => <CountUp end={1280} duration={0.1} separator="," />),
  demo("react-type-animation", () => (
    <TypeAnimation sequence={["Typed out"]} speed={99} cursor={false} />
  )),
  demo("react-confetti", () => (
    <Confetti width={240} height={120} numberOfPieces={0} recycle={false} />
  )),
  demo("react-zoom-pan-pinch", () => (
    <TransformWrapper>
      <TransformComponent>
        <div className="swatch">Pinch or scroll to zoom</div>
      </TransformComponent>
    </TransformWrapper>
  )),
  demo("use-stick-to-bottom", () => (
    <StickToBottom style={{ height: 90, overflow: "auto" }} initial="instant">
      <StickToBottom.Content>
        {Array.from({ length: 8 }, (_, i) => (
          <p key={i}>Message {i + 1}</p>
        ))}
      </StickToBottom.Content>
    </StickToBottom>
  )),
];
