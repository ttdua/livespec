import { chmod, lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { errorCode } from "../error-name.ts";

const ignoreMissing = (error: unknown) => {
  if (errorCode(error) !== "ENOENT") throw error;
};

/** Gives the owner full access to every real folder of the tree; links are never followed. */
async function openFolders(path: string): Promise<void> {
  const stats = await lstat(path);
  if (!stats.isDirectory()) return;
  // shortcut: chmod follows a link swapped in after the lstat, which needs a process of the ended session still running; open without following once Bun can do that on a closed folder (issue: pending)
  if ((stats.mode & 0o700) !== 0o700) await chmod(path, stats.mode | 0o700);
  const names = await readdir(path);
  await Promise.all(names.map((name) => openFolders(join(path, name)).catch(ignoreMissing)));
}

/**
 * Removes a file, a link or a folder with everything in it, read-only folders included.
 * Nothing behind a symbolic link is removed or has its mode changed. A missing path is fine.
 */
export async function removeTree(path: string): Promise<void> {
  await openFolders(path).catch(ignoreMissing);
  await rm(path, { recursive: true, force: true });
}
