import browsers from "./browsers.json";
import results from "./results.json";

// Not published to npm yet.
export const NAME = "BriskJS";
export const SCOPE = "@briskjs";
export const REPO = "https://github.com/TechDev009/briskjs";

// Gzipped client, KB. React and Preact from `npm run bench`, ours from `npm run check:size`.
export const SIZE = { react: 67.32, ours: 28.65, preact: 4.56 };

export const RESULTS = results;
export const BROWSERS = browsers;

export const SOURCE = `npm ci
npm run typecheck
npm test`;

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
      "react": ["./node_modules/${SCOPE}/compat/dist/index.d.ts"],
      "react-dom": ["./node_modules/${SCOPE}/dom/dist/index.d.ts"],
      "react-dom/client": ["./node_modules/${SCOPE}/dom/dist/client.d.ts"],
      "react-dom/server": ["./node_modules/${SCOPE}/dom/dist/server.d.ts"]
    }
  }
}`,
  },
];
