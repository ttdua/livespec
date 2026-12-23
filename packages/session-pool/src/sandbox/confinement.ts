import { isAbsolute, resolve, sep } from "node:path";
import type { SessionConfinement } from "@livespec/contracts";

/** Whether `path` is `folder` or lies below it. Both must be normalised. */
export const isWithin = (path: string, folder: string) =>
  path === folder || path.startsWith(folder.endsWith(sep) ? folder : `${folder}${sep}`);

/** Absolute, without `.`, `..`, doubled or trailing separators: text comparison is then safe. */
const isNormalised = (path: string) => isAbsolute(path) && resolve(path) === path;

/** Whether the confinement really takes writing away. Pure; it does not follow links. */
export function isLockingConfinement({ lockedPaths, scratch, tmp }: SessionConfinement): boolean {
  return (
    lockedPaths.length > 0 &&
    [...lockedPaths, scratch, tmp].every(isNormalised) &&
    // The scratch folder is writable, so it must not give a locked path back.
    !lockedPaths.some((locked) => isWithin(locked, scratch)) &&
    isWithin(tmp, scratch)
  );
}
