import { access, lstat, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { errnoCode } from "./fs-errors.ts";

/** `realpath` of the nearest existing ancestor plus the remaining segments. */
export async function canonicalPath(path: string): Promise<string> {
  const absolute = resolve(path);
  const tail: string[] = [];
  let current = absolute;
  for (;;) {
    try {
      return join(await realpath(current), ...tail);
    } catch {
      const parent = dirname(current);
      if (parent === current) return absolute;
      tail.unshift(basename(current));
      current = parent;
    }
  }
}

/** Whether nothing is at `path`; a path that cannot be read is not missing. */
export async function isMissing(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return false;
  } catch (error) {
    return errnoCode(error) === "ENOENT";
  }
}

export async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
