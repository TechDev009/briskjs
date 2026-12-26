import { useEffect, useRef, useState } from "react";
import { Copy } from "./code.tsx";
import { BROWSERS, NAME, REPO, SIZE } from "./data.ts";

const CLONE = `git clone ${REPO}`;

/** Streaks of light behind the headline. Decorative, paused off screen and for reduced motion. */
function Streaks() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const style = getComputedStyle(document.documentElement);
    const colors = ["--color-cyan", "--color-blue", "--color-violet"].map((name) =>
      style.getPropertyValue(name).trim(),
    );
    // Fixed pseudo-random layout, so the picture does not differ between visits.
    const noise = (n: number) => (Math.sin(n * 91.7) * 43758.5453) % 1;
    const streaks = Array.from({ length: 46 }, (_, i) => ({
      x: Math.abs(noise(i + 1)),
      y: Math.abs(noise(i + 57)),
      length: 60 + Math.abs(noise(i + 13)) * 220,
      speed: 0.04 + Math.abs(noise(i + 29)) * 0.12,
      color: colors[i % colors.length] ?? "",
    }));
    let frame = 0;
    let visible = true;
    const draw = (time: number) => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const { clientWidth: width, clientHeight: height } = canvas;
      if (canvas.width !== Math.round(width * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      for (const streak of streaks) {
        const span = width + streak.length;
        const head = (streak.x * span + time * streak.speed) % span;
        const y = streak.y * height;
        const fade = context.createLinearGradient(head - streak.length, y, head, y);
        fade.addColorStop(0, "transparent");
        fade.addColorStop(1, streak.color);
        context.fillStyle = fade;
        context.fillRect(head - streak.length, y, streak.length, 1.25);
      }
      if (!still && visible) frame = requestAnimationFrame(draw);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting === true;
      cancelAnimationFrame(frame);
      if (visible) frame = requestAnimationFrame(draw);
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  // biome-ignore lint/a11y/noAriaHiddenOnFocusable: a canvas without tabIndex takes no focus.
  return <canvas ref={ref} className="streaks" aria-hidden="true" />;
}

const median = (name: string, runtime: "react" | "briskjs") =>
  BROWSERS.browsers.chromium.ops.find((op) => op.name === name)?.[runtime].total.median ?? 0;

const METRICS = [
  {
    label: "Gzipped client",
    unit: "KB",
    react: SIZE.react,
    ours: SIZE.ours,
    digits: 2,
  },
  {
    label: "Swap 2 of 1,000 rows",
    unit: "ms",
    react: median("swap 2 rows", "react"),
    ours: median("swap 2 rows", "briskjs"),
    digits: 2,
  },
  {
    label: "Create 10,000 rows",
    unit: "ms",
    react: median("create 10,000 rows", "react"),
    ours: median("create 10,000 rows", "briskjs"),
    digits: 0,
  },
];

const ALIASES = [
  ["react", "@briskjs/compat"],
  ["react-dom", "@briskjs/dom"],
  ["react-dom/client", "@briskjs/dom/client"],
  ["react/jsx-runtime", "@briskjs/core/jsx-runtime"],
] as const;

/** One switch changes the aliases and every number that follows from them. */
function Console() {
  const [picked, setPicked] = useState("");
  const [swapped, setSwapped] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSwapped(true), 1400);
    return () => clearTimeout(timer);
  }, []);
  const ours = (picked || (swapped ? "ours" : "react")) === "ours";
  return (
    <div className={`console ${ours ? "is-ours" : "is-react"}`}>
      <div className="console-head">
        <span className="console-file">vite.config.ts</span>
        <fieldset className="segmented" aria-label="Runtime">
          <button type="button" aria-pressed={!ours} onClick={() => setPicked("react")}>
            React 19
          </button>
          <button type="button" aria-pressed={ours} onClick={() => setPicked("ours")}>
            {NAME}
          </button>
        </fieldset>
      </div>
      <div className="console-body">
        <pre className="diff">
          <code>
            <span className="line">
              <span className="tok-keyword">export default</span> defineConfig({"{"}
            </span>
            <span className="line">{"  resolve: {"}</span>
            <span className="line">{"    alias: {"}</span>
            {ALIASES.map(([from, to]) => (
              <span key={from} className={ours ? "line added" : "line muted"}>
                {"      "}
                <span className="tok-string">"{from}"</span>:{" "}
                <span className="tok-string">"{ours ? to : from}"</span>,
              </span>
            ))}
            <span className="line">{"    },"}</span>
            <span className="line">{"  },"}</span>
            <span className="line">{"});"}</span>
          </code>
        </pre>
        <dl className="metrics" aria-live="polite">
          {METRICS.map((metric) => {
            const value = ours ? metric.ours : metric.react;
            return (
              <div key={metric.label}>
                <dt>{metric.label}</dt>
                <dd>
                  <span className="value">
                    {value.toFixed(metric.digits)} <small>{metric.unit}</small>
                  </span>
                  <span className="gain">{(metric.react / metric.ours).toFixed(1)}× less</span>
                </dd>
                <span className="meter-track" aria-hidden="true">
                  <span style={{ transform: `scaleX(${value / metric.react})` }} />
                </span>
              </div>
            );
          })}
        </dl>
      </div>
      <p className="console-foot">
        Times are Chromium {BROWSERS.browsers.chromium.version.split(".")[0]}, median of{" "}
        {BROWSERS.rounds}, measured {BROWSERS.date}. <a href="#numbers">All 16 operations</a>
      </p>
    </div>
  );
}

export function Hero() {
  return (
    <section className="hero">
      <Streaks />
      <div className="wrap hero-in">
        <p className="pill">
          <span className="dot" aria-hidden="true" />
          Pre-release · React 18 and 19
        </p>
        <h1>
          React, <span className="gradient">without the weight.</span>
        </h1>
        <p className="lead">
          Alias <code>react</code> and <code>react-dom</code> to {NAME}. Your components stay the
          same. The runtime your users download gets {(SIZE.react / SIZE.ours).toFixed(1)}× smaller.
        </p>
        <div className="actions">
          <a className="btn btn-primary" href="#switch">
            Get started <span aria-hidden="true">→</span>
          </a>
          <a className="btn" href={REPO}>
            Star on GitHub
          </a>
        </div>
        <div className="clone">
          <code>
            <span aria-hidden="true">$ </span>
            {CLONE}
          </code>
          <Copy text={CLONE} />
        </div>
        <Console />
      </div>
    </section>
  );
}
