import type { createVitePlugin } from "@reactant/compiler";

export function buildCompilerFuzzApp(options: {
  createPlugin: typeof createVitePlugin;
  dir: string;
  count: number;
  optimize: boolean;
}): Promise<string>;
