import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";

const DIR_MODE = 0o700;

/** Resolves the per-user application data directory (no filesystem access). */
export function resolveDataDir(
  env: Record<string, string | undefined>,
  platform: NodeJS.Platform,
  home: string,
): string {
  const override = env.LIVESPEC_DATA_DIR;
  if (override) return override;
  if (platform === "darwin") return join(home, "Library", "Application Support", "livespec");
  const xdg = env.XDG_DATA_HOME;
  return join(xdg || join(home, ".local", "share"), "livespec");
}

/** Creates the data directory if missing and forces mode 0700 on it. */
export async function ensureDataDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: DIR_MODE });
  await chmod(dir, DIR_MODE);
}
