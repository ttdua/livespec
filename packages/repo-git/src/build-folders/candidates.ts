import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { dirname, join, posix } from "node:path";
import type { GitExec } from "../git-cli/exec.ts";
import { isLeftClosed, plainFolders } from "./rules.ts";

const MAX_GITIGNORE_BYTES = 1024 * 1024;
const LIST_IGNORED = [
  "ls-files",
  "--others",
  "--ignored",
  "--exclude-standard",
  "--directory",
  "-z",
];
const LIST_GITIGNORES = ["ls-files", "-z", "--", ".gitignore", "**/.gitignore"];
/** Neither follows a link nor waits for a pipe. */
const READ_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;

async function listed(
  exec: GitExec,
  root: string,
  args: readonly string[],
): Promise<readonly string[]> {
  const result = await exec.run(args, { cwd: root });
  if (!result.ok) throw new Error(result.error.message);
  return result.value.stdout.split("\0").filter((entry) => entry !== "");
}

async function readPatterns(path: string): Promise<string> {
  try {
    const folder = dirname(path);
    if ((await realpath(folder)).normalize() !== folder.normalize()) return "";
    await using file = await open(path, READ_FLAGS);
    const found = await file.stat();
    if (!found.isFile() || found.size > MAX_GITIGNORE_BYTES) return "";
    return await file.readFile("utf8");
  } catch {
    return "";
  }
}

async function namedFolders(root: string, gitignore: string): Promise<readonly string[]> {
  const patterns = await readPatterns(join(root, gitignore));
  return plainFolders(patterns).map((folder) => posix.join(posix.dirname(gitignore), folder));
}

/**
 * The folders of the worktree `root`, relative to it, that may be build folders: those git lists as
 * ignored and those a tracked `.gitignore` names plainly, without the ones the name rules keep
 * closed. Throws when git cannot list them.
 */
export async function candidateFolders(exec: GitExec, root: string): Promise<readonly string[]> {
  const ignored = await listed(exec, root, LIST_IGNORED);
  const gitignores = await listed(exec, root, LIST_GITIGNORES);
  const found = ignored.filter((entry) => entry.endsWith("/")).map((entry) => entry.slice(0, -1));
  for (const gitignore of gitignores) found.push(...(await namedFolders(root, gitignore)));
  return [...new Set(found)].filter((folder) => !isLeftClosed(folder));
}
