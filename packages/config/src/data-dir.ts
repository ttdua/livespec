import { isAbsolute, join } from "node:path";
import { ConfigError } from "./errors.ts";

/** Resolves the per-user application data directory (no filesystem access). */
export function resolveDataDir(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform,
  home: string,
): string {
  const override = env.LIVESPEC_DATA_DIR;
  if (override !== undefined && override !== "") {
    if (!isAbsolute(override)) {
      throw new ConfigError([
        { source: "LIVESPEC_DATA_DIR", path: "", message: "must be an absolute path" },
      ]);
    }
    return override;
  }
  if (platform === "darwin") return join(home, "Library", "Application Support", "livespec");
  const xdg = env.XDG_DATA_HOME;
  return join(xdg !== undefined && xdg !== "" ? xdg : join(home, ".local", "share"), "livespec");
}
