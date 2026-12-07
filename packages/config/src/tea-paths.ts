import { join, resolve } from "node:path";
import type { ProcessInput } from "./app-config.ts";

export type TeaPathInput = {
  teaConfig: string | undefined;
  dataDir: string;
  env: ProcessInput["env"];
  platform: NodeJS.Platform;
  home: string;
};

/**
 * Where tea keeps its config, in lookup order. A configured path (relative ones resolve
 * against the data dir) replaces tea's own lookup; otherwise tea's XDG location comes first.
 */
export function resolveTeaConfigPaths(input: TeaPathInput): readonly string[] {
  if (input.teaConfig !== undefined) return [resolve(input.dataDir, input.teaConfig)];
  const xdg = input.env.XDG_CONFIG_HOME;
  const configHome =
    xdg !== undefined && xdg !== ""
      ? xdg
      : input.platform === "darwin"
        ? join(input.home, "Library", "Application Support")
        : join(input.home, ".config");
  return [join(configHome, "tea", "config.yml"), join(input.home, ".tea", "tea.yml")];
}
