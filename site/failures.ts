// Why each React test fails. Each was reproduced against React 19 in Chromium, or re-run with only
// its log or warning count relaxed. A failure not listed here shows as unexplained.

export const KINDS = [
  { id: "legacy", label: "Legacy API not provided", affects: "Only React 18 code that uses it" },
  { id: "timing", label: "Same screen, different timing", affects: "No visible difference" },
  { id: "warning", label: "Missing development warning", affects: "No, development only" },
  { id: "harness", label: "Test setup, not the runtime", affects: "No" },
  { id: "internal", label: "Tests React's private code", affects: "No" },
] as const;

export type Kind = (typeof KINDS)[number]["id"];

type Reason = readonly [Kind, string, readonly string[]];

const badMarkup = "with client render on top of bad server markup";

const REASONS: readonly Reason[] = [
  [
    "legacy",
    "findDOMNode was removed in React 19. React 18 libraries that still call it will not work.",
    [
      "should not get confused by disappearing elements",
      "can call legacy findDOMNode() in a suspended component commit phase (#2)",
    ],
  ],
  [
    "timing",
    "The screen is the same. React renders the error or fallback twice, Graftdom once.",
    [
      "sync errors in form actions can be captured by an error boundary",
      "async errors in form actions can be captured by an error boundary",
      "useActionState: error handling (sync action)",
      "useActionState: error handling (async action)",
      "useActionState: when an action errors, subsequent actions are canceled",
      "useActionState warns if async action is dispatched outside of a transition",
    ],
  ],
  [
    "timing",
    "The screen is the same. Graftdom hydrates during hydrateRoot, React a moment later, so the test sees a different order.",
    ["warns but works if setState is called before commit in a dehydrated component"],
  ],
  [
    "timing",
    "The same events fire. Graftdom replays a waiting hover one step sooner than the test expects.",
    ["Outer hydrates first then Inner"],
  ],
  [
    "timing",
    "The result is the same. React can pause part way through hydrating a boundary; Graftdom hydrates it in one go, so a very large one blocks input for longer.",
    [
      "hydrates before an update even if hydration moves away from it",
      "regression test: can unwind context on selective hydration interruption",
    ],
  ],
  [
    "timing",
    "The result is the same. Graftdom hydrates hidden Activity content at once instead of later.",
    ["a hidden Activity component is skipped over during server rendering"],
  ],
  [
    "warning",
    "Everything else in the test passes. React also logs a warning in development, which Graftdom does not.",
    [
      `renders with a warning for useState inside useMemo ${badMarkup}`,
      `renders with a warning for useRef inside useState ${badMarkup}`,
      `renders with a warning inside useMemo and useReducer ${badMarkup}`,
      `renders a select with a value and no onChange/readOnly ${badMarkup}`,
      `renders a select value overriding defaultValue ${badMarkup}`,
      `renders a select with options that use dangerouslySetInnerHTML ${badMarkup}`,
      `renders a select value overriding defaultValue no matter the prop order ${badMarkup}`,
    ],
  ],
  [
    "harness",
    "Behaves like React in a real browser. The simulated DOM used by the tests does not fire formdata here.",
    ["can read the clicked button in the formdata event"],
  ],
  [
    "harness",
    "Behaves like React in a real browser. The simulated DOM reads noscript content as elements.",
    ["should ignore noscript content on the client and not warn about mismatches"],
  ],
  [
    "harness",
    "Behaves like React in a real browser: the same error is raised on click. The simulated DOM does not report it.",
    ["should prevent non-function listeners, at dispatch"],
  ],
  [
    "harness",
    "Behaves like React in a real browser: the error reaches onUncaughtError. The test runner sees it earlier.",
    ["useActionState: dispatch throws if called during render"],
  ],
  [
    "harness",
    "Behaves like React in a real browser: one selectionchange listener per document. An earlier test had already added it.",
    ["should not subscribe to selectionchange twice"],
  ],
  [
    "harness",
    "Needs a helper our test runner lacks. The same clicks across two roots behave like React in a real browser.",
    [
      "should batch between handlers from different roots (discrete)",
      "should batch between handlers from different roots (continuous)",
    ],
  ],
  [
    "internal",
    "Imports a module inside React that is not part of its public API.",
    ["returns correctly for base case", "returns correctly for fuzz test"],
  ],
];

export const reasonFor = (name: string): { kind: Kind; why: string } | undefined => {
  const found = REASONS.find(([, , names]) => names.includes(name));
  return found && { kind: found[0], why: found[1] };
};
