import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err, ok } from "@livespec/contracts";
import type { GitExec, GitFailure, GitResult } from "./exec.ts";

/** Two commits of a repository, by sha, and where its objects are. */
export type MergedWorkQuery = Readonly<{
  /** Absolute object folder that holds both commits with their history. */
  objectsDir: string;
  objectFormat: string;
  commit: string;
  head: string;
}>;

/**
 * `env` without any git variable, and with settings under which git reads no configuration and no
 * attributes of the user or the system.
 */
export function unconfiguredEnv(
  env: Readonly<Record<string, string>> = {},
): Readonly<Record<string, string>> {
  const kept = Object.entries(env).filter(([name]) => !name.startsWith("GIT_"));
  return {
    ...Object.fromEntries(kept),
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ATTR_NOSYSTEM: "1",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "core.attributesFile",
    GIT_CONFIG_VALUE_0: "/dev/null",
  };
}

const failed = ({ message, details }: GitFailure): GitResult<never> =>
  err(domainError("failed", message, details));

const linesOf = (text: string): string[] => text.split("\n").filter((line) => line !== "");

/** Git commands in one repository; every failure is `failed`, since both commits are known. */
class Repository {
  readonly #exec: GitExec;
  readonly #dir: string;

  constructor(exec: GitExec, dir: string) {
    this.#exec = exec;
    this.#dir = dir;
  }

  async lines(...args: readonly string[]): Promise<GitResult<readonly string[]>> {
    const result = await this.#exec.run(args, { cwd: this.#dir });
    return result.ok ? ok(linesOf(result.value.stdout)) : failed(result.error);
  }

  /** The tree of a merge of `theirs` into `ours`; `null` when they conflict. */
  async mergedTree(ours: string, theirs: string): Promise<GitResult<string | null>> {
    const args = ["merge-tree", "--write-tree", "--no-messages", ours, theirs];
    const result = await this.#exec.raw(args, { cwd: this.#dir });
    if (!result.ok) return failed(result.error);
    const [tree] = linesOf(result.value.stdout);
    if (tree !== undefined && result.value.code === 0) return ok(tree);
    if (tree !== undefined && result.value.code === 1) return ok(null);
    return failed(this.#exec.failure(args, result.value));
  }
}

/**
 * The commit that `commit` was merged onto; `undefined` when there is none. The commits a rebase
 * made for the work of `head` are skipped together.
 */
async function mergedOnto(
  repo: Repository,
  commit: string,
  head: string,
): Promise<GitResult<string | undefined>> {
  const range = `${commit}...${head}`;
  const marked = await repo.lines(
    "rev-list",
    "--left-right",
    "--cherry-mark",
    "--no-merges",
    range,
  );
  if (!marked.ok) return marked;
  const paired = new Set(
    marked.value.filter((line) => line.startsWith("=")).map((line) => line.slice(1)),
  );
  const limit = `--max-count=${paired.size + 1}`;
  const chain = await repo.lines("rev-list", "--first-parent", "--parents", limit, commit);
  if (!chain.ok) return chain;
  const commits = chain.value.map((line) => line.split(" "));
  const firstOther = commits.findIndex(([sha = ""]) => !paired.has(sha));
  const run = firstOther === -1 ? commits.length : firstOther;
  return ok(commits[Math.max(run, 1) - 1]?.[1]);
}

async function repeatsMerge(
  repo: Repository,
  { commit, head }: MergedWorkQuery,
): Promise<GitResult<boolean>> {
  const trees = await repo.lines("rev-parse", `${commit}^{tree}`, `${head}^{tree}`);
  if (!trees.ok) return trees;
  const [tree, headTree] = trees.value;
  const base = await mergedOnto(repo, commit, head);
  if (!base.ok) return base;
  if (base.value === undefined) return ok(headTree === tree);
  const again = await repo.mergedTree(base.value, head);
  return again.ok ? ok(again.value === tree) : again;
}

/**
 * Whether merging `head` again where `commit` was merged gives the files of `commit`. Runs in a
 * temporary repository that borrows the objects, so no configuration or attribute of the repository
 * counts and nothing is written to it. `exec` has to run with `unconfiguredEnv`.
 */
export async function holdsMergedWork(
  exec: GitExec,
  query: MergedWorkQuery,
): Promise<GitResult<boolean>> {
  let scratch: string | undefined;
  try {
    scratch = await mkdtemp(join(tmpdir(), "livespec-merged-work-"));
    const init = ["init", "--quiet", "--bare", `--object-format=${query.objectFormat}`, scratch];
    const made = await exec.run(init, { cwd: scratch });
    if (!made.ok) return failed(made.error);
    const info = join(scratch, "objects", "info");
    await mkdir(info, { recursive: true });
    await Bun.write(join(info, "alternates"), `${query.objectsDir}\n`);
    return await repeatsMerge(new Repository(exec, scratch), query);
  } catch (error) {
    return err(domainError("failed", `cannot check a merged head: ${String(error)}`));
  } finally {
    if (scratch !== undefined) await rm(scratch, { recursive: true, force: true });
  }
}
