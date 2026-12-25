import { join } from "node:path";
import { isWithin } from "./confinement.ts";
import { readablePaths } from "./existing-paths.ts";

/**
 * Whether `folder` is, or holds, the home folder, or is one of `shared`: folders below it that hold
 * far more than one program or agent.
 */
export const isTooWide = (folder: string, home: string, shared: readonly string[]): boolean =>
  isWithin(home, folder) || shared.includes(folder);

/** Whether `path` is, holds or lies in one of the `programs` folders. */
export const reachesProgramFolder = (path: string, programs: readonly string[]): boolean =>
  programs.some((folder) => isWithin(path, folder) || isWithin(folder, path));

/** The `folders` of the home folder under every name they have, as written and real. */
export async function sharedFolders(
  home: string,
  folders: readonly string[],
): Promise<readonly string[]> {
  const written = folders.map((folder) => join(home, folder));
  return [...written, ...(await readablePaths(written, home))];
}
