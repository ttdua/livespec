import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/**
 * Resolves symlinks of the longest existing prefix of `path`, then re-appends the rest, so a
 * missing folder still compares against resolved roots (macOS `/var` → `/private/var`).
 */
async function resolvedPath(path: string): Promise<string> {
  const absolute = resolve(path);
  try {
    return await realpath(absolute);
  } catch {
    const parent = dirname(absolute);
    if (parent === absolute) return absolute;
    return join(await resolvedPath(parent), absolute.slice(parent.length));
  }
}

/**
 * True when `path` (symlinks resolved, `..` removed) is one of `roots` or inside one.
 * Compares path segments, so `/home/u` does not contain `/home/user2`.
 */
export async function isInsideRoots(path: string, roots: readonly string[]): Promise<boolean> {
  const target = await resolvedPath(path);
  for (const root of roots) {
    const rel = relative(await resolvedPath(root), target);
    if (rel === "") return true;
    if (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)) return true;
  }
  return false;
}
