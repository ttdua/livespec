import { lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isWorkingPath } from "@livespec/contracts";

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** NUL-separated `ls-files -z` output → unique paths sorted by code point. */
export function parseLsFiles(out: string): string[] {
  return [...new Set(out.split("\0").filter((p) => p !== ""))].sort(byCodePoint);
}

/** A listing prefix ends with `/` and names a working path. */
export function isWorkingPrefix(prefix: string): boolean {
  return prefix.endsWith("/") && isWorkingPath(prefix.slice(0, -1));
}

async function lstatOrNull(path: string) {
  try {
    return await lstat(path);
  } catch {
    return null;
  }
}

/** True when `path` exists under `root` as a file or a symlink (not a directory). */
export async function isFileOrLink(root: string, path: string): Promise<boolean> {
  const stat = await lstatOrNull(join(root, path));
  return stat !== null && (stat.isFile() || stat.isSymbolicLink());
}

/** True when an existing ancestor directory of `path` below `root` is a symlink. */
export async function hasSymlinkedAncestor(root: string, path: string): Promise<boolean> {
  for (let dir = dirname(path); dir !== "."; dir = dirname(dir)) {
    const stat = await lstatOrNull(join(root, dir));
    if (stat?.isSymbolicLink() === true) return true;
  }
  return false;
}
