import { lstat, readlink, realpath } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { errnoCode } from "../git-cli/fs-errors.ts";
import { runProcess } from "../git-cli/runner.ts";

export type FolderObstacle = "link" | "not-a-folder" | "git-data";

/** Shell script that makes the folder `$2` in `$1` only when `$1` is its own physical path. */
const MKDIR_IN_REAL_PARENT = 'cd "$1" && [ "$(/bin/pwd -P)" = "$1" ] && exec /bin/mkdir "./$2"';
const MKDIR_TIMEOUT_MS = 10_000;
const SEARCH_TIMEOUT_MS = 60_000;
const MAX_LINK_HOPS = 40;

async function statIfPresent(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * Creates the folder `name` in `parent`, a real path, unless `parent` is reached through a link by
 * then. A failure or a timeout is silent; the caller looks up the result.
 */
export async function makeFolderIn(
  parent: string,
  name: string,
  run: typeof runProcess = runProcess,
): Promise<void> {
  await run(["/bin/sh", "-c", MKDIR_IN_REAL_PARENT, "sh", parent, name], {
    env: {},
    timeoutMs: MKDIR_TIMEOUT_MS,
  });
}

/**
 * What stops the existing part of `path`, relative to the real folder `root`, from being a chain of
 * real folders outside any other git repository; `undefined` when nothing does.
 */
export async function folderObstacle(
  root: string,
  path: string,
): Promise<FolderObstacle | undefined> {
  let current = root;
  for (const name of path.split("/")) {
    current = join(current, name);
    const found = await statIfPresent(current);
    if (found === undefined) return undefined;
    if (found.isSymbolicLink()) return "link";
    if (!found.isDirectory()) return "not-a-folder";
    if ((await statIfPresent(join(current, ".git"))) !== undefined) return "git-data";
  }
  return undefined;
}

/**
 * The folder `path`, relative to the real folder `root`, creating what is missing; `undefined` at
 * the first link or non-folder. Nothing is created through a link.
 */
export async function ensureFolderWithin(root: string, path: string): Promise<string | undefined> {
  let current = root;
  for (const name of path.split("/")) {
    const next = join(current, name);
    if ((await statIfPresent(next)) === undefined) await makeFolderIn(current, name);
    const found = await statIfPresent(next);
    if (found?.isDirectory() !== true) return undefined;
    current = next;
  }
  const real = await realpath(current);
  return real.normalize() === current.normalize() ? current : undefined;
}

/**
 * Whether a `.git` entry, in any case, lies at or below the absolute folder `path`; no link is
 * followed, `path` included, and a missing `path` holds none. Rejects when the search fails or
 * times out before it finds one.
 */
export async function holdsGitData(
  path: string,
  run: typeof runProcess = runProcess,
): Promise<boolean> {
  if ((await statIfPresent(path)) === undefined) return false;
  const search = ["-ignore_readdir_race", "-iname", ".git", "-print", "-quit"];
  const result = await run(["/usr/bin/find", path, ...search], {
    env: {},
    timeoutMs: SEARCH_TIMEOUT_MS,
  });
  if (result.stdout !== "") return true;
  if (result.code !== 0) throw new Error("the search for git data failed");
  return false;
}

/**
 * Every path that the absolute `path` goes through: itself, and the path after each symbolic link
 * on the way is replaced by its target. The targets may be missing.
 */
export async function linkTrail(path: string): Promise<readonly string[]> {
  const trail = [resolve(path)];
  for (let hop = 0; hop < MAX_LINK_HOPS; hop += 1) {
    const next = await followFirstLink(trail[trail.length - 1] ?? path);
    if (next === undefined) return trail;
    trail.push(next);
  }
  throw new Error("too many symbolic links");
}

async function followFirstLink(path: string): Promise<string | undefined> {
  const names = path.split(sep).slice(1);
  let current: string = sep;
  for (const [index, name] of names.entries()) {
    const next = join(current, name);
    const found = await statIfPresent(next);
    if (found === undefined) return undefined;
    if (found.isSymbolicLink()) {
      return resolve(dirname(next), await readlink(next), ...names.slice(index + 1));
    }
    current = next;
  }
  return undefined;
}
