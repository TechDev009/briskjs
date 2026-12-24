import type { createVitePlugin } from "@graftdom/compiler";

export function buildCompilerFuzzApp(options: {
  createPlugin: typeof createVitePlugin;
  dir: string;
  count: number;
  optimize: boolean;
}): Promise<string>;
