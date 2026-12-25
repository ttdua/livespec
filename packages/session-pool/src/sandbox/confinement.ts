import { isAbsolute, resolve, sep } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";

/** Whether `path` is `folder` or lies below it. Both must be normalised. */
export const isWithin = (path: string, folder: string) =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : `${folder}${sep}`);

/** Whether `path` is absolute, without `.`, `..`, doubled or trailing separators. */
const isNormalised = (path: string) => isAbsolute(path) && resolve(path) === path;

/** Whether `path` is, or holds, one of the locked paths. All must be normalised. */
export const reachesLockedPath = (path: string, lockedPaths: readonly string[]) =>
  lockedPaths.some((locked) => isWithin(locked, path));

/** Whether `path` equals, holds or lies in one of the locked paths. All must be normalised. */
export const overlapsLockedPath = (path: string, lockedPaths: readonly string[]) =>
  reachesLockedPath(path, lockedPaths) || lockedPaths.some((locked) => isWithin(path, locked));

/** Whether the confinement really takes writing away. Pure; it does not follow links. */
export function isLockingConfinement(c: SessionConfinement): boolean {
  const { lockedPaths, scratch, tmp } = c;
  const writable = [scratch, ...c.writablePaths, ...c.writableFiles];
  return (
    lockedPaths.length > 0 &&
    [...lockedPaths, ...writable, tmp].every(isNormalised) &&
    !writable.some((path) => reachesLockedPath(path, lockedPaths)) &&
    isWithin(tmp, scratch)
  );
}

/** The temporary folders that the sandbox's base profile opens for writing. */
const TEMPORARY_FOLDERS = {
  darwin: ["/tmp", "/private/tmp", "/var/folders", "/private/var/folders"],
  linux: ["/tmp", "/private/tmp"],
} as const;

/** Whether `path` lies in a temporary folder the sandbox opens on `platform`. */
export const isInTemporaryFolder = (path: string, platform: "darwin" | "linux"): boolean =>
  TEMPORARY_FOLDERS[platform].some((folder) => isWithin(path, folder));

/** Why the sandbox cannot lock the confinement's paths on `platform`; `undefined` when it can. */
export function temporaryFolderObjection(
  c: SessionConfinement,
  platform: "darwin" | "linux",
): string | undefined {
  const exposed = c.lockedPaths.some((path) => isInTemporaryFolder(path, platform));
  return exposed ? "the projects lie in a temporary folder" : undefined;
}
