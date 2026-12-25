import { type CompileOptions, compileJsxFastPath } from "./transform.ts";

export interface EnginePluginOptions {
  readonly aliasReact?: boolean;
  /** Lower provably safe JSX into template blocks. Client rendering only; off by default. */
  readonly optimize?: boolean;
  readonly optimizeNodeModules?: boolean;
}

/** A type alias: Vite's `alias` has an index signature, which an interface cannot satisfy. */
export type BundlerAliasMap = {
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
};

export function createEngineBundlerAliases(): BundlerAliasMap {
  // Vite takes the first alias that matches, so subpaths come before their package.
  return {
    "react/jsx-runtime": "@briskjs/core/jsx-runtime",
    "react/jsx-dev-runtime": "@briskjs/core/jsx-dev-runtime",
    react: "@briskjs/compat",
    "react-dom/client": "@briskjs/dom/client",
    "react-dom/server": "@briskjs/dom/server",
    "react-dom/server.edge": "@briskjs/dom/server.edge",
    "react-dom/server.browser": "@briskjs/dom/server.browser",
    "react-dom": "@briskjs/dom",
    "@vitejs/plugin-rsc/rsc/server": "@briskjs/compat/rsc",
    "@vitejs/plugin-rsc/ssr": "@briskjs/compat/rsc",
    "@vitejs/plugin-rsc/browser": "@briskjs/compat/rsc",
    "react-server-dom-webpack/server.edge": "@briskjs/compat/rsc",
    "react-server-dom-webpack/client.edge": "@briskjs/compat/rsc",
  };
}

export interface ViteCompatiblePlugin {
  readonly name: string;
  /** Must see JSX before the bundler's own JSX transform does. */
  readonly enforce: "pre";
  config(): { readonly resolve: { readonly alias: BundlerAliasMap } } | undefined;
  transform(
    code: string,
    id: string,
    options?: { readonly ssr?: boolean | undefined },
  ): { readonly code: string } | null;
}

/**
 * Drop-in Vite/Rollup/Rspack plugin that aliases React packages to `@briskjs/*`
 * and lowers eligible JSX subtrees to compiled fast-path blocks.
 */
export function createVitePlugin(options: EnginePluginOptions = {}): ViteCompatiblePlugin {
  const aliasReact = options.aliasReact ?? true;
  const optimize = options.optimize ?? false;
  const optimizeNodeModules = options.optimizeNodeModules ?? false;

  return {
    name: "engine-compiler",
    enforce: "pre",

    config(): { readonly resolve: { readonly alias: BundlerAliasMap } } | undefined {
      if (!aliasReact) return undefined;
      return {
        resolve: {
          alias: createEngineBundlerAliases(),
        },
      };
    },

    transform(code, id, transformOptions): { readonly code: string } | null {
      // Blocks clone live DOM templates, which a server render does not have.
      if (!optimize || transformOptions?.ssr === true) return null;
      const filename = id.split("?")[0] ?? id;
      if (!filename.endsWith(".tsx") && !filename.endsWith(".jsx")) return null;

      const compileOpts: CompileOptions = {
        filename,
        dev: false,
        optimizeNodeModules,
      };
      const result = compileJsxFastPath(code, compileOpts);
      if (result.fellBackToVdom) return null;
      return { code: result.code };
    },
  };
}
