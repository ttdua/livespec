import { chmod, lstat, readdir, rm } from "node:fs/promises";
import { join } from "node:path";

/**
 * Gives the owner full access to every real folder of the tree; links are never followed.
 * Best effort: what it cannot open is left for `rm` to judge.
 */
async function openFolders(path: string): Promise<void> {
  const stats = await lstat(path);
  if (!stats.isDirectory()) return;
  if ((stats.mode & 0o700) !== 0o700) await chmod(path, stats.mode | 0o700).catch(() => {});
  const names = await readdir(path);
  await Promise.allSettled(names.map((name) => openFolders(join(path, name))));
}

/**
 * Removes a file, a link or a folder with everything in it, read-only folders included.
 * Nothing behind a symbolic link is removed or has its mode changed. A missing path is fine.
 * No sandboxed process may be able to write `path`, or it could swap a link in under the walk.
 */
export async function removeTree(path: string): Promise<void> {
  await openFolders(path).catch(() => {});
  await rm(path, { recursive: true, force: true });
}
