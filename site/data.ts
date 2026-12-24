import browsers from "./browsers.json";
import results from "./results.json";

// Not published to npm yet.
export const NAME = "Graftdom";
export const SCOPE = "@graftdom";

// Gzipped client, KB. React and Preact from `npm run bench`, ours from `npm run check:size`.
export const SIZE = { react: 67.32, ours: 25.71, preact: 4.56 };

export const RESULTS = results;
export const BROWSERS = browsers;

export const SOURCE = `npm ci
npm run typecheck
npm test`;

export const LIBRARIES: Record<string, string[]> = {
  "UI and motion": [
    "framer-motion",
    "@radix-ui/react-dialog",
    "@radix-ui/react-tabs",
    "@radix-ui/react-accordion",
    "@radix-ui/react-toast",
    "@ariakit/react",
    "react-aria-components",
    "cmdk",
    "input-otp",
    "react-call",
    "react-zoom-pan-pinch",
    "lucide-react",
    "use-stick-to-bottom",
    "react-confetti",
  ],
  State: [
    "zustand",
    "@tanstack/react-store",
    "@xstate/react",
    "@preact/signals-react",
    "@legendapp/state",
    "jotai",
  ],
  "Forms and data": ["@tanstack/react-query", "react-hook-form"],
};

export const CONFIGS = [
  {
    id: "vite",
    label: "Vite",
    file: "vite.config.ts",
    // Vite takes the first alias that matches, so subpaths must come before their package.
    code: `import { defineConfig } from "vite";

export default defineConfig({
  resolve: {
    alias: {
      "react/jsx-runtime": "${SCOPE}/core/jsx-runtime",
      "react/jsx-dev-runtime": "${SCOPE}/core/jsx-dev-runtime",
      react: "${SCOPE}/compat",
      "react-dom/client": "${SCOPE}/dom/client",
      "react-dom/server.edge": "${SCOPE}/dom/server.edge",
      "react-dom/server.browser": "${SCOPE}/dom/server.browser",
      "react-dom/server": "${SCOPE}/dom/server",
      "react-dom": "${SCOPE}/dom",
    },
  },
});`,
  },
  {
    id: "esbuild",
    label: "esbuild",
    file: "build.mjs",
    code: `import { build } from "esbuild";

await build({
  entryPoints: ["src/main.tsx"],
  bundle: true,
  jsx: "automatic",
  jsxImportSource: "${SCOPE}/core",
  alias: {
    "react/jsx-runtime": "${SCOPE}/core/jsx-runtime",
    "react/jsx-dev-runtime": "${SCOPE}/core/jsx-dev-runtime",
    react: "${SCOPE}/compat",
    "react-dom": "${SCOPE}/dom",
    "react-dom/client": "${SCOPE}/dom/client",
    "react-dom/server": "${SCOPE}/dom/server",
  },
});`,
  },
  {
    id: "ts",
    label: "TypeScript",
    file: "tsconfig.json",
    code: `{
  "compilerOptions": {
    "jsx": "react-jsx",
    "jsxImportSource": "${SCOPE}/core",
    "paths": {
      "react": ["./node_modules/${SCOPE}/compat"],
      "react-dom": ["./node_modules/${SCOPE}/dom"],
      "react-dom/client": ["./node_modules/${SCOPE}/dom/client"],
      "react-dom/server": ["./node_modules/${SCOPE}/dom/server"]
    }
  }
}`,
  },
];
