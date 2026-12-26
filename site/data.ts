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
    code: `import { createVitePlugin } from "${SCOPE}/compiler";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    createVitePlugin(),
    // Optional: lower provably safe client JSX to cloned DOM templates.
    // createVitePlugin({ optimize: true }),
  ],
});`,
  },
  {
    id: "vite-alias",
    label: "Vite (aliases)",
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
    id: "nextjs",
    label: "Next.js",
    file: "next.config.mjs",
    code: `import { createRequire } from "node:module";
import { dirname } from "node:path";

const require = createRequire(import.meta.url);

/** @type {import("next").NextConfig} */
export default {
  webpack(config, { isServer }) {
    if (isServer) return config;
    const jsx = require.resolve("${SCOPE}/core/jsx-runtime");
    const react = require.resolve("${SCOPE}/compat");
    const client = require.resolve("${SCOPE}/dom/client");
    const dom = require.resolve("${SCOPE}/dom");

    config.resolve.alias = {
      ...config.resolve.alias,
      "react/jsx-runtime$": jsx,
      "react/jsx-dev-runtime$": jsx,
      react$: react,
      "react-dom/client$": client,
      "react-dom/server$": require.resolve("${SCOPE}/dom/server"),
      "react-dom$": dom,
    };

    const compiled = [
      [/next[\\\\/]dist[\\\\/]compiled[\\\\/]react(?:-experimental)?[\\\\/]jsx-(?:dev-)?runtime\\.js$/, jsx],
      [/next[\\\\/]dist[\\\\/]compiled[\\\\/]react(?:-experimental)?[\\\\/]index\\.js$/, react],
      [/next[\\\\/]dist[\\\\/]compiled[\\\\/]react-dom(?:-experimental)?[\\\\/]client\\.js$/, client],
      [/next[\\\\/]dist[\\\\/]compiled[\\\\/]react-dom(?:-experimental)?[\\\\/]index\\.js$/, dom],
    ];
    config.plugins.push({
      apply(compiler) {
        compiler.hooks.normalModuleFactory.tap("BriskJS", (nmf) => {
          nmf.hooks.afterResolve.tap("BriskJS", (data) => {
            const res = data.createData?.resource || "";
            for (const [re, target] of compiled) {
              if (!re.test(res)) continue;
              data.createData.resource = target;
              data.createData.userRequest = target;
              data.createData.context = dirname(target);
              return;
            }
          });
        });
      },
    });
    return config;
  },
};`,
  },
  {
    id: "webpack",
    label: "Webpack / Rspack",
    file: "webpack.config.js",
    code: `export default {
  resolve: {
    alias: {
      "react/jsx-runtime$": "${SCOPE}/core/jsx-runtime",
      "react/jsx-dev-runtime$": "${SCOPE}/core/jsx-dev-runtime",
      react$: "${SCOPE}/compat",
      "react-dom/client$": "${SCOPE}/dom/client",
      "react-dom/server.edge$": "${SCOPE}/dom/server.edge",
      "react-dom/server.browser$": "${SCOPE}/dom/server.browser",
      "react-dom/server$": "${SCOPE}/dom/server",
      "react-dom$": "${SCOPE}/dom",
    },
  },
};`,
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
