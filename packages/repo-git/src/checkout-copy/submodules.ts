import { lstat, rm } from "node:fs/promises";
import { join } from "node:path";
import { errnoCode } from "../git-cli/fs-errors.ts";

/** Runs a git command and gives its output; a failure throws. */
type Git = { run(cwd: string, ...args: string[]): Promise<string> };

const SUBMODULE_ENTRY = /^160000 [^\t]*\t(?<path>.+)$/s;
/** Git lists such a path from a damaged index; it leads out of the copy or to its own `.git`. */
const UNSAFE_NAMES: ReadonlySet<string> = new Set(["", ".", ".."]);

/** Paths of the submodules in the index of `repo`, relative to it. */
async function submodulePaths(git: Git, repo: string): Promise<string[]> {
  const entries = (await git.run(repo, "ls-files", "--stage", "-z")).split("\0");
  return entries.flatMap((entry) => SUBMODULE_ENTRY.exec(entry)?.groups?.["path"] ?? []);
}

/** Whether `path` is a folder itself, not a link to one. */
async function isRealFolder(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isDirectory();
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return false;
    throw error;
  }
}

/** The folder at `path` below `root`, or null when it is missing or not reached by folders alone. */
async function folderWithin(root: string, path: string): Promise<string | null> {
  let folder = root;
  for (const name of path.split("/")) {
    if (UNSAFE_NAMES.has(name)) return null;
    folder = join(folder, name);
    // One after the other: a check below a link would already follow it.
    if (!(await isRealFolder(folder))) return null;
  }
  return folder;
}

/**
 * Removes the `.git` entry of every submodule in `copy` and keeps the submodule's files. The entry
 * points to git data that is not copied, and git commands fail on it; without it git treats the
 * submodule as not initialised.
 */
export async function dropSubmoduleGit(git: Git, copy: string): Promise<void> {
  for (const path of await submodulePaths(git, copy)) {
    const folder = await folderWithin(copy, path);
    if (folder !== null) await rm(join(folder, ".git"), { recursive: true, force: true });
  }
}
