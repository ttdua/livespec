import { realpath } from "node:fs/promises";
import { PROGRAM_FOLDERS, type ToolchainCaches } from "../domain/toolchains.ts";
import { overlapsLockedPath } from "./confinement.ts";
import { existingOwnFiles, existingPaths } from "./existing-paths.ts";
import { isTooWide, reachesProgramFolder, sharedFolders } from "./width.ts";

/**
 * The real paths of the caches that exist and may be opened, as `write` folders and `writeFiles`;
 * `~/` stands for `home`. A link among the files is left out, and so is, without a report, anything
 * that equals, holds or lies in one of `lockedPaths` or a program folder, or is, or holds, the home
 * folder or `~/.local`.
 * Rejects when `home` does not exist or a path cannot be checked.
 */
export async function openableCaches(
  caches: ToolchainCaches,
  home: string,
  lockedPaths: readonly string[],
): Promise<ToolchainCaches> {
  const realHome = await realpath(home);
  const [write, writeFiles, shared, programs] = await Promise.all([
    existingPaths(caches.write, realHome),
    existingOwnFiles(caches.writeFiles, realHome),
    sharedFolders(realHome, [".local"]),
    sharedFolders(realHome, PROGRAM_FOLDERS),
  ]);
  const openable = (path: string) =>
    !isTooWide(path, realHome, shared) &&
    !overlapsLockedPath(path, lockedPaths) &&
    !reachesProgramFolder(path, programs);
  return { write: write.filter(openable), writeFiles: writeFiles.filter(openable) };
}
