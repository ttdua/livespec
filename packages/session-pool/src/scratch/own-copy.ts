import { access, constants, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isRealFolder, ScratchRefused, statIfAny } from "./folder.ts";

const EXCLUDE_MAX_BYTES = 1024 * 1024;

/** A branch or a commit id (SHA-1 or SHA-256), the only things `HEAD` holds. */
const HEAD_CONTENT = /^(ref: refs\/\S+|[0-9a-f]{40}([0-9a-f]{24})?)\n?$/;
const HEAD_MAX_BYTES = 4096;

/**
 * A real folder the daemon can search. The system is asked, as git asks it: an access list can
 * deny the search while the mode looks right.
 */
async function isSearchableFolder(path: string): Promise<boolean> {
  if (!(await isRealFolder(path))) return false;
  return access(path, constants.X_OK).then(
    () => true,
    () => false,
  );
}

/**
 * Git passes over a git folder without a sound `HEAD`, `objects` and `refs` and takes one
 * further up, which the agent may have made to lead to the clone.
 */
async function isUsableGitFolder(git: string): Promise<boolean> {
  for (const name of ["objects", "refs"]) {
    if (!(await isSearchableFolder(join(git, name)))) return false;
  }
  const head = await statIfAny(join(git, "HEAD"));
  if (head?.isFile() !== true || head.size > HEAD_MAX_BYTES) return false;
  return HEAD_CONTENT.test(await readFile(join(git, "HEAD"), "utf8"));
}

/**
 * The daemon runs git and writes excludes in the copy, outside the sandbox, on files the
 * agent controlled: nothing on that way may be a link or lead to another git folder.
 * Throws `ScratchRefused`.
 */
export async function requireOwnCopy(work: string): Promise<void> {
  for (const folder of [work, join(work, ".git"), join(work, ".git/info")]) {
    if (!(await isRealFolder(folder))) {
      throw new ScratchRefused("the working copy is missing or was replaced");
    }
  }
  const exclude = await statIfAny(join(work, ".git/info/exclude"));
  // A hard link is a link too: writing it would change the file it shares. The daemon reads
  // the whole file, so its size is bounded.
  if (
    exclude !== undefined &&
    (!exclude.isFile() || exclude.nlink > 1 || exclude.size > EXCLUDE_MAX_BYTES)
  ) {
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
