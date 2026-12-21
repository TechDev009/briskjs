import { type CompileOptions, compileJsxFastPath } from "./transform.ts";

export interface EnginePluginOptions {
  readonly aliasReact?: boolean;
  readonly optimize?: boolean;
  readonly optimizeNodeModules?: boolean;
}

export interface BundlerAliasMap {
  readonly react: string;
  readonly "react/jsx-runtime": string;
  readonly "react/jsx-dev-runtime": string;
  readonly "react-dom": string;
  readonly "react-dom/client": string;
  readonly "react-dom/server": string;
  readonly "react-dom/server.edge": string;
  readonly "react-dom/server.browser": string;
  readonly "@vitejs/plugin-rsc/rsc/server": string;
  readonly "@vitejs/plugin-rsc/ssr": string;
  readonly "@vitejs/plugin-rsc/browser": string;
  readonly "react-server-dom-webpack/server.edge": string;
  readonly "react-server-dom-webpack/client.edge": string;
}

export function createEngineBundlerAliases(): BundlerAliasMap {
  return {
    react: "@reactant/compat",
    "react/jsx-runtime": "@reactant/core/jsx-runtime",
    "react/jsx-dev-runtime": "@reactant/core/jsx-dev-runtime",
    "react-dom": "@reactant/dom",
    "react-dom/client": "@reactant/dom/client",
    "react-dom/server": "@reactant/dom/server",
    "react-dom/server.edge": "@reactant/dom/server.edge",
    "react-dom/server.browser": "@reactant/dom/server.browser",
    "@vitejs/plugin-rsc/rsc/server": "@reactant/compat/rsc",
    "@vitejs/plugin-rsc/ssr": "@reactant/compat/rsc",
    "@vitejs/plugin-rsc/browser": "@reactant/compat/rsc",
    "react-server-dom-webpack/server.edge": "@reactant/compat/rsc",
    "react-server-dom-webpack/client.edge": "@reactant/compat/rsc",
  };
}

export interface ViteCompatiblePlugin {
  readonly name: string;
  config(): { readonly resolve: { readonly alias: BundlerAliasMap } } | undefined;
  transform(code: string, id: string): { readonly code: string } | null;
}

/**
 * Drop-in Vite/Rollup/Rspack plugin that aliases React packages to `@reactant/*`
 * and lowers eligible JSX subtrees to compiled fast-path blocks.
 */
export function createVitePlugin(options: EnginePluginOptions = {}): ViteCompatiblePlugin {
  const aliasReact = options.aliasReact ?? true;
  const optimize = options.optimize ?? true;
  const optimizeNodeModules = options.optimizeNodeModules ?? false;

  return {
    name: "engine-compiler",

    config(): { readonly resolve: { readonly alias: BundlerAliasMap } } | undefined {
      if (!aliasReact) return undefined;
      return {
        resolve: {
          alias: createEngineBundlerAliases(),
        },
      };
    },

    transform(code: string, id: string): { readonly code: string } | null {
      if (!optimize) return null;
      if (!id.endsWith(".tsx") && !id.endsWith(".jsx")) return null;

      const compileOpts: CompileOptions = {
        filename: id,
        dev: false,
        optimizeNodeModules,
      };
      const result = compileJsxFastPath(code, compileOpts);
      if (result.fellBackToVdom) return null;
      return { code: result.code };
    },
  };
}
