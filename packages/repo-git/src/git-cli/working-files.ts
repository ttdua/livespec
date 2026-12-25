import { lstat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { compareCodePoints } from "@livespec/contracts";
import { errnoCode } from "./fs-errors.ts";

/** NUL-separated path output of git (`-z`) → unique paths sorted by code point. */
export function parseNulPaths(out: string): string[] {
  return [...new Set(out.split("\0").filter((p) => p !== ""))].toSorted(compareCodePoints);
}

async function lstatOrNull(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    const code = errnoCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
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

/** True when the target itself is a symlink. */
export async function isSymlink(root: string, path: string): Promise<boolean> {
  return (await lstatOrNull(join(root, path)))?.isSymbolicLink() === true;
}
