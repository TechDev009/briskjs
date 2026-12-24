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
    "react/jsx-runtime": "@graftdom/core/jsx-runtime",
    "react/jsx-dev-runtime": "@graftdom/core/jsx-dev-runtime",
    react: "@graftdom/compat",
    "react-dom/client": "@graftdom/dom/client",
    "react-dom/server": "@graftdom/dom/server",
    "react-dom/server.edge": "@graftdom/dom/server.edge",
    "react-dom/server.browser": "@graftdom/dom/server.browser",
    "react-dom": "@graftdom/dom",
    "@vitejs/plugin-rsc/rsc/server": "@graftdom/compat/rsc",
    "@vitejs/plugin-rsc/ssr": "@graftdom/compat/rsc",
    "@vitejs/plugin-rsc/browser": "@graftdom/compat/rsc",
    "react-server-dom-webpack/server.edge": "@graftdom/compat/rsc",
    "react-server-dom-webpack/client.edge": "@graftdom/compat/rsc",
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
 * Drop-in Vite/Rollup/Rspack plugin that aliases React packages to `@graftdom/*`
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
