import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err, ok, type Logger } from "@livespec/contracts";
import { asFailed, type GitExec, type GitResult } from "./exec.ts";
import { errnoCode } from "./fs-errors.ts";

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
    return result.ok ? ok(linesOf(result.value.stdout)) : asFailed(result.error);
  }

  /** The tree of a merge of `theirs` into `ours`; `null` when they conflict or share no commit. */
  async mergedTree(ours: string, theirs: string): Promise<GitResult<string | null>> {
    const args = ["merge-tree", "--write-tree", "--no-messages", ours, theirs];
    const result = await this.#exec.raw(args, { cwd: this.#dir });
    if (!result.ok) return asFailed(result.error);
    const [tree] = linesOf(result.value.stdout);
    if (tree !== undefined && result.value.code === 0) return ok(tree);
    if (tree !== undefined && result.value.code === 1) return ok(null);
    const base = await this.#exec.raw(["merge-base", ours, theirs], { cwd: this.#dir });
    if (base.ok && base.value.code === 1) return ok(null);
    return asFailed(this.#exec.failure(args, result.value));
  }
}

const FIELD_END = "\0";
/** Author name, e-mail, author time and subject: what a rebase keeps when the patch changes. */
const AUTHORSHIP = "%an%x00%ae%x00%at%x00%s";

/** A commit that only the merge has, and whether the branch has one with the same patch. */
type MergeSideCommit = Readonly<{ hasSamePatch: boolean; authorship: string }>;

/** The commits, merges left out, that only `commit` has, by sha. */
async function mergeSide(
  repo: Repository,
  commit: string,
  head: string,
): Promise<GitResult<ReadonlyMap<string, MergeSideCommit>>> {
  const format = `--format=%m%H%x00${AUTHORSHIP}`;
  const options = ["--left-right", "--cherry-mark", "--no-merges", "--no-commit-header", format];
  const listed = await repo.lines("rev-list", ...options, `${commit}...${head}`);
  if (!listed.ok) return listed;
  const commits = listed.value
    .filter((line) => !line.startsWith(">"))
    .map((line) => {
      const end = line.indexOf(FIELD_END);
      const hasSamePatch = line.startsWith("=");
      return [line.slice(1, end), { hasSamePatch, authorship: line.slice(end + 1) }] as const;
    });
  return ok(new Map(commits));
}

/** How many commits, merges left out, only `head` has of each authorship. */
async function branchAuthorships(
  repo: Repository,
  commit: string,
  head: string,
): Promise<GitResult<Map<string, number>>> {
  const options = ["--no-merges", "--no-commit-header", `--format=${AUTHORSHIP}`];
  const listed = await repo.lines("rev-list", ...options, `${commit}..${head}`);
  if (!listed.ok) return listed;
  const counts = new Map<string, number>();
  for (const authorship of listed.value) counts.set(authorship, (counts.get(authorship) ?? 0) + 1);
  return ok(counts);
}

/**
 * The commit that `commit` was merged onto; `undefined` when there is none. The commits a rebase
 * made for the work of `head` are skipped together: from `commit` down, those with the patch of a
 * commit of the branch, or with its authorship, since lines changed nearby or a renamed file give a
 * rebased commit another patch. An authorship counts as often as the branch has it.
 */
async function mergedOnto(
  repo: Repository,
  commit: string,
  head: string,
): Promise<GitResult<string | undefined>> {
  const candidates = await mergeSide(repo, commit, head);
  if (!candidates.ok) return candidates;
  const unmatched = await branchAuthorships(repo, commit, head);
  if (!unmatched.ok) return unmatched;
  const limit = `--max-count=${candidates.value.size + 1}`;
  const chain = await repo.lines("rev-list", "--first-parent", "--parents", limit, commit);
  if (!chain.ok) return chain;
  let onto: string | undefined;
  for (const [depth, line] of chain.value.entries()) {
    const [sha = "", parent] = line.split(" ");
    const candidate = candidates.value.get(sha);
    const left = candidate === undefined ? 0 : (unmatched.value.get(candidate.authorship) ?? 0);
    const isRebased = candidate !== undefined && (candidate.hasSamePatch || left > 0);
    if (depth > 0 && !isRebased) break;
    onto = parent;
    if (candidate === undefined || !isRebased) break;
    unmatched.value.set(candidate.authorship, left - 1);
  }
  return ok(onto);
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
 * Removes the folder as far as that is possible; one that stays behind is no failure and is logged
 * as a warning with the error code.
 */
const discard = (dir: string, logger: Logger): Promise<void> =>
  rm(dir, { recursive: true, force: true }).catch((error: unknown) => {
    logger.warn("merge check folder not removed", { code: errnoCode(error) });
  });

/**
 * Whether merging `head` again where `commit` was merged gives the files of `commit`. Runs in a
 * temporary repository that borrows the objects, so no configuration or attribute of the repository
 * counts and nothing is written to it. `exec` has to run with `unconfiguredEnv`. A temporary folder
 * that cannot be removed is logged to `logger` and does not change the answer.
 */
export async function holdsMergedWork(
  exec: GitExec,
  query: MergedWorkQuery,
  logger: Logger,
): Promise<GitResult<boolean>> {
  let scratch: string | undefined;
  try {
    scratch = await mkdtemp(join(tmpdir(), "livespec-merged-work-"));
    const init = ["init", "--quiet", "--bare", `--object-format=${query.objectFormat}`, scratch];
    const made = await exec.run(init, { cwd: scratch });
    if (!made.ok) return asFailed(made.error);
    const info = join(scratch, "objects", "info");
    await mkdir(info, { recursive: true });
    await Bun.write(join(info, "alternates"), `${query.objectsDir}\n`);
    return await repeatsMerge(new Repository(exec, scratch), query);
  } catch (error) {
    return err(domainError("failed", `cannot check a merged head: ${String(error)}`));
  } finally {
    if (scratch !== undefined) await discard(scratch, logger);
  }
}
