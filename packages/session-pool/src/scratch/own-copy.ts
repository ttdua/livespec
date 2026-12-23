import { access, constants, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isRealFolder, ScratchRefused, statIfAny } from "./folder.ts";

const EXCLUDE_MAX_BYTES = 1024 * 1024;

/** A branch or a commit id (SHA-1 or SHA-256), the only things `HEAD` holds. */
const HEAD_CONTENT = /^(ref: refs\/\S+|[0-9a-f]{40}([0-9a-f]{24})?)\n?$/;
const HEAD_MAX_BYTES = 4096;

/** A real folder that `access` lets the daemon search, access lists included. */
async function isSearchableFolder(path: string): Promise<boolean> {
  if (!(await isRealFolder(path))) return false;
  return access(path, constants.X_OK).then(
    () => true,
    () => false,
  );
}

/** Whether git takes `git` itself as a repository: a sound `HEAD`, searchable `objects` and `refs`. */
async function isUsableGitFolder(git: string): Promise<boolean> {
  for (const name of ["objects", "refs"]) {
    if (!(await isSearchableFolder(join(git, name)))) return false;
  }
  const head = await statIfAny(join(git, "HEAD"));
  if (head?.isFile() !== true || head.size > HEAD_MAX_BYTES) return false;
  return HEAD_CONTENT.test(await readFile(join(git, "HEAD"), "utf8"));
}

/** Whether rewriting the exclude file changes that file only and reading it stays bounded. */
async function isOwnExclude(path: string): Promise<boolean> {
  const stats = await statIfAny(path);
  if (stats === undefined) return true;
  const hardLinked = stats.nlink > 1;
  return stats.isFile() && !hardLinked && stats.size <= EXCLUDE_MAX_BYTES;
}

/**
 * Throws `ScratchRefused` unless `work`, `work/.git` and `work/.git/info` are real folders,
 * `info/exclude` is absent or a regular file of at most 1 MiB with one link, `.git/commondir` is
 * absent, `HEAD` names a branch or commit, and `objects` and `refs` are searchable real folders.
 * `.git/config` is not checked.
 */
export async function requireOwnCopy(work: string): Promise<void> {
  for (const folder of [work, join(work, ".git"), join(work, ".git/info")]) {
    if (!(await isRealFolder(folder))) {
      throw new ScratchRefused("the working copy is missing or was replaced");
    }
  }
  if (!(await isOwnExclude(join(work, ".git/info/exclude")))) {
    throw new ScratchRefused("the exclude file of the working copy was replaced");
  }
  if (
    (await statIfAny(join(work, ".git/commondir"))) !== undefined ||
    !(await isSearchableFolder(join(work, ".git"))) ||
    !(await isUsableGitFolder(join(work, ".git")))
  ) {
    throw new ScratchRefused("the working copy leads to another git folder");
  }
}
