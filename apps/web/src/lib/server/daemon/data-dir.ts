import { chmod, mkdir } from "node:fs/promises";

const DIR_MODE = 0o700;

/** Creates the data directory if missing and forces mode 0700 on it. */
export async function ensureDataDir(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true, mode: DIR_MODE });
  await chmod(dir, DIR_MODE);
}
