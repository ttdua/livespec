import type { Stats } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { domainError, err, ok } from "@livespec/contracts";
import type { GitExec, GitResult } from "./exec.ts";
import { errnoCode } from "./fs-errors.ts";
import { parseSubmodulePaths } from "./parse.ts";

const ABSENT: ReadonlySet<string | undefined> = new Set(["ENOENT", "ENOTDIR"]);

/** What is at `path`, or null when nothing is; a path that cannot be read throws. */
async function statIfPresent(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch (error) {
    if (ABSENT.has(errnoCode(error))) return null;
    throw error;
  }
}

/**
 * Whether git refuses to remove the worktree at the top level `root` because of a submodule:
 * the folder `modulesDir`, the submodule repositories in its git directory, exists, or a submodule in its index
 * has a repository in its own folder. `failed` when that cannot be read.
 */
export async function hasInitialisedSubmodule(
  exec: GitExec,
  root: string,
  modulesDir: string,
): Promise<GitResult<boolean>> {
  try {
    if ((await statIfPresent(modulesDir))?.isDirectory() === true) return ok(true);
    const index = await exec.run(["ls-files", "--stage", "-z"], { cwd: root });
    if (!index.ok) return index;
    const folders = parseSubmodulePaths(index.value.stdout);
    const repositories = await Promise.all(
      folders.map((path) => statIfPresent(join(root, path, ".git"))),
    );
    return ok(repositories.some((found) => found !== null));
  } catch (error) {
    return err(domainError("failed", `cannot read the submodules: ${String(error)}`));
  }
}
