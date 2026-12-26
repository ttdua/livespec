import { mkdir, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  domainError,
  err,
  isWorkingPath,
  isWorkingPrefix,
  ok,
  type CloneOptions,
  type CommitInfo,
  type GitAuth,
  type GitErrorCode,
  type GitPort,
  type GitStatus,
  type Logger,
  type MergeOutcome,
  type Trailer,
  type WorkingFile,
  type WorktreeInfo,
} from "@livespec/contracts";
import type { Async } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import { plainArgs } from "./args.ts";
import { discardClone, targetState, type TargetState } from "./clone-cleanup.ts";
import { CloneReporter } from "./clone-reporter.ts";
import { isKnownAncestor, resolveCommit } from "./commits.ts";
import { appendExcludes } from "./exclude-file.ts";
import { asFailed, GitExec, type GitResult } from "./exec.ts";
import { errnoCode } from "./fs-errors.ts";
import { holdsMergedWork, unconfiguredEnv } from "./merged-work.ts";
import { canonicalPath, isAbsent } from "./paths.ts";
import { parseCommit, parseNumstat, parseStatus, parseWorktrees } from "./parse.ts";
import { projectHooksPath } from "./project-hooks.ts";
import { commonGitDir, repositoryRoot } from "./repo.ts";
import { hasInitialisedSubmodule } from "./submodules.ts";
import { hasSymlinkedAncestor, isFileOrLink, isSymlink, parseNulPaths } from "./working-files.ts";
import type { CommandRunner } from "./runner.ts";

export type GitCliOptions = {
  /** Receives the failures that do not change the result of a call. */
  readonly logger: Logger;
  readonly runner?: CommandRunner;
  readonly env?: Readonly<Record<string, string>>;
  /** Timeout of local commands; default 60 000. */
  readonly localTimeoutMs?: number;
  /** Timeout of `clone`, `fetch` and `push`; default 600 000. */
  readonly networkTimeoutMs?: number;
};

type G<T> = Async<T, GitErrorCode>;

/** `GitPort` over the system `git` binary. */
export class GitCli implements GitPort {
  readonly #exec: GitExec;
  /** Runs git without the configuration of the user, the system or the caller. */
  readonly #unconfigured: GitExec;
  readonly #logger: Logger;

  constructor(opts: GitCliOptions) {
    this.#logger = opts.logger;
    this.#exec = new GitExec(opts);
    this.#unconfigured = new GitExec({ ...opts, env: unconfiguredEnv(opts.env) });
  }

  async clone(url: string, dir: string, auth?: GitAuth, opts: CloneOptions = {}): G<void> {
    const plain = plainArgs(url, dir);
    if (!plain.ok) return plain;
    const target = await canonicalPath(dir);
    const before = await targetState(target);
    const { signal, onProgress } = opts;
    const reporter =
      onProgress === undefined ? undefined : new CloneReporter(onProgress, this.#logger);
    const args = ["clone", "--origin", "origin"];
    if (reporter !== undefined) args.push("--progress");
    // A field, not a `let`: the callback assigns it during the awaited call, which flow analysis cannot see.
    const spawn = { happened: false };
    try {
      const result = await this.#exec.run([...args, "--", url, target], {
        ...(auth === undefined ? {} : { auth }),
        network: true,
        ...(signal === undefined ? {} : { signal }),
        ...(reporter === undefined ? {} : { onStderr: reporter.pushStderr }),
        onSpawn: () => {
          spawn.happened = true;
        },
      });
      if (result.ok) {
        reporter?.finish();
        return ok(undefined);
      }
      if (spawn.happened)
        await this.#discardClone(target, before, result.error.details?.cancelled === true);
      return result;
    } finally {
      reporter?.close();
    }
  }

  /**
   * Cancel: undo what git wrote. Other failure: remove only a directory this call created. A
   * removal that fails is logged, so the caller keeps the result of the clone.
   */
  async #discardClone(target: string, before: TargetState, cancelled: boolean): Promise<void> {
    try {
      if (cancelled) await discardClone(target, before);
      else if (before === "absent") await rm(target, { recursive: true, force: true });
    } catch (error) {
      this.#logger.warn("clone clean-up failed", {
        code: errnoCode(error),
        error: errorName(error),
      });
    }
  }

  async getConfig(repoDir: string, key: string): G<string | null> {
    const plain = plainArgs(key);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    const result = await this.#exec.raw(["config", "--local", "--get", key], { cwd: cwd.value });
    if (!result.ok) return result;
    const { code, stdout, stderr } = result.value;
    if (code === 0) return ok(stdout.replace(/\n$/, ""));
    if (code === 1 && stderr.trim() === "") return ok(null);
    return err(this.#exec.failure(["config"], result.value));
  }

  async setConfig(repoDir: string, key: string, value: string): G<void> {
    const plain = plainArgs(key);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    return this.#discard(
      await this.#exec.run(["config", "--local", key, value], { cwd: cwd.value }),
    );
  }

  async addExcludes(repoDir: string, patterns: readonly string[]): G<void> {
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    const common = await commonGitDir(this.#exec, cwd.value);
    if (!common.ok) return common;
    try {
      await appendExcludes(common.value, patterns);
      return ok(undefined);
    } catch (error) {
      return err(domainError("failed", `cannot write exclude file: ${String(error)}`));
    }
  }

  async fetch(repoDir: string, auth?: GitAuth): G<void> {
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    return this.#discard(
      await this.#exec.run(["fetch", "--prune", "origin"], {
        cwd: cwd.value,
        ...(auth === undefined ? {} : { auth }),
        network: true,
      }),
    );
  }

  async addWorktree(
    repoDir: string,
    opts: { readonly path: string; readonly branch: string; readonly from: string },
  ): G<WorktreeInfo> {
    const plain = plainArgs(opts.branch, opts.from);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    const path = await canonicalPath(opts.path);
    const args = ["worktree", "add", "-b", opts.branch, path, opts.from];
    const added = await this.#runWithHooks(cwd.value, args, path);
    if (!added.ok) return added;
    const head = await this.#exec.run(["rev-parse", "HEAD"], { cwd: path });
    if (!head.ok) return head;
    return ok({ path, branch: opts.branch, head: head.value.stdout.trim() });
  }

  async listWorktrees(repoDir: string): G<readonly WorktreeInfo[]> {
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    const listed = await this.#exec.run(["worktree", "list", "--porcelain"], { cwd: cwd.value });
    if (!listed.ok) return listed;
    const entries = parseWorktrees(listed.value.stdout);
    return ok(
      await Promise.all(
        entries.map(async (entry) => ({ ...entry, path: await canonicalPath(entry.path) })),
      ),
    );
  }

  async removeWorktree(
    repoDir: string,
    path: string,
    opts?: { readonly force?: boolean },
  ): G<void> {
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    const listed = await this.listWorktrees(repoDir);
    if (!listed.ok) return listed;
    const target = await canonicalPath(path);
    const index = listed.value.findIndex((entry) => entry.path === target);
    if (index < 0) return err(domainError("not-found", `no worktree at ${path}`));
    if (index === 0) return err(domainError("failed", "the main worktree cannot be removed"));
    const force = opts?.force === true;
    if (!force && !(await isAbsent(target))) {
      const status = await this.status(target);
      if (!status.ok) {
        const { code, message, details } = status.error;
        const reason = `worktree cannot be read: ${path}: ${message}`;
        return err(domainError("dirty", reason, { ...details, statusCode: code }));
      }
      if (!status.value.clean) return err(domainError("dirty", `worktree has changes: ${path}`));
      if (status.value.hasSubmodules === true)
        return err(domainError("dirty", `worktree has an initialised submodule: ${path}`));
    }
    const args = force ? ["worktree", "remove", "--force", target] : ["worktree", "remove", target];
    return this.#discard(await this.#exec.run(args, { cwd: cwd.value }));
  }

  async deleteBranch(repoDir: string, branch: string): G<void> {
    const plain = plainArgs(branch);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, repoDir);
    if (!cwd.ok) return cwd;
    const known = await this.#exec.raw(
      ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`],
      {
        cwd: cwd.value,
      },
    );
    if (!known.ok) return known;
    if (known.value.code !== 0) return err(domainError("not-found", `no such branch: ${branch}`));
    const listed = await this.listWorktrees(repoDir);
    if (!listed.ok) return listed;
    if (listed.value.some((entry) => entry.branch === branch)) {
      return err(domainError("failed", `branch is checked out in a worktree: ${branch}`));
    }
    return this.#discard(await this.#exec.run(["branch", "-D", "--", branch], { cwd: cwd.value }));
  }

  async status(dir: string): G<GitStatus> {
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const read = await this.#exec.run(["rev-parse", "HEAD", "--git-path", "modules"], {
      cwd: cwd.value,
    });
    if (!read.ok) return read;
    const [head = "", ...modulesDir] = read.value.stdout.replace(/\n$/, "").split("\n");
    const [state, submodules] = await Promise.all([
      this.#exec.run(STATUS_ARGS, { cwd: cwd.value }),
      hasInitialisedSubmodule(this.#exec, cwd.value, resolve(cwd.value, modulesDir.join("\n"))),
    ]);
    if (!state.ok) return state;
    if (!submodules.ok) return submodules;
    const { branch, changed } = parseStatus(state.value.stdout);
    const mark: Pick<GitStatus, "hasSubmodules"> = submodules.value ? { hasSubmodules: true } : {};
    return ok({ branch, head, clean: changed.length === 0, changed, ...mark });
  }

  async commitAll(
    dir: string,
    opts: { readonly message: string; readonly trailers?: readonly Trailer[] },
  ): G<CommitInfo> {
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const staged = await this.#exec.run(["add", "-A"], { cwd: cwd.value });
    if (!staged.ok) return staged;
    const pending = await this.#exec.raw(["diff", "--cached", "--quiet"], { cwd: cwd.value });
    if (!pending.ok) return pending;
    if (pending.value.code === 0) return err(domainError("nothing-to-commit", "nothing to commit"));
    const trailers = (opts.trailers ?? []).flatMap((t) => ["--trailer", `${t.key}: ${t.value}`]);
    const made = await this.#runWithHooks(cwd.value, ["commit", "-m", opts.message, ...trailers]);
    if (!made.ok) return made;
    return this.readCommit(dir, "HEAD");
  }

  async readCommit(dir: string, ref: string): G<CommitInfo> {
    const plain = plainArgs(ref);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const format = "--format=%H%x00%P%x00%B%x00%(trailers:only,unfold)";
    const log = await this.#exec.run(["log", "-1", format, ref, "--"], { cwd: cwd.value });
    if (!log.ok) return log;
    const commit = parseCommit(log.value.stdout);
    return commit === null ? err(domainError("failed", "unreadable commit")) : ok(commit);
  }

  async resolveRef(dir: string, ref: string): G<string> {
    const plain = plainArgs(ref);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    return resolveCommit(this.#exec, cwd.value, ref);
  }

  async changedPaths(dir: string, ref: string): G<readonly string[]> {
    const sha = await this.resolveRef(dir, ref);
    if (!sha.ok) return sha;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const listed = await this.#exec.run([...CHANGED_PATHS_ARGS, sha.value, "--"], {
      cwd: cwd.value,
    });
    return listed.ok ? ok(parseNulPaths(listed.value.stdout)) : listed;
  }

  async isAncestor(dir: string, ancestor: string, descendant: string): G<boolean> {
    const plain = plainArgs(ancestor, descendant);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const result = await this.#exec.raw(["merge-base", "--is-ancestor", ancestor, descendant], {
      cwd: cwd.value,
    });
    if (!result.ok) return result;
    if (result.value.code === 0) return ok(true);
    if (result.value.code === 1) return ok(false);
    return err(this.#exec.failure(["merge-base"], result.value, { fallback: "not-found" }));
  }

  async containsWork(dir: string, commit: string, head: string): G<boolean> {
    const plain = plainArgs(commit, head);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return asFailed(cwd.error);
    const merged = await resolveCommit(this.#exec, cwd.value, commit);
    if (!merged.ok) return merged;
    const theirs = await resolveCommit(this.#exec, cwd.value, head);
    if (!theirs.ok) return theirs;
    const isMerged = await isKnownAncestor(this.#exec, cwd.value, theirs.value, merged.value);
    if (!isMerged.ok || isMerged.value) return isMerged;
    const args = ["rev-parse", "--show-object-format", "--git-path", "objects"];
    const read = await this.#exec.run(args, { cwd: cwd.value });
    if (!read.ok) return asFailed(read.error);
    const [objectFormat = "", ...path] = read.value.stdout.replace(/\n$/, "").split("\n");
    const query = {
      objectsDir: resolve(cwd.value, path.join("\n")),
      objectFormat,
      commit: merged.value,
      head: theirs.value,
    };
    return holdsMergedWork(this.#unconfigured, query, this.#logger);
  }

  async mergeBase(dir: string, a: string, b: string): G<string> {
    const plain = plainArgs(a, b);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const result = await this.#exec.raw(["merge-base", a, b], { cwd: cwd.value });
    if (!result.ok) return result;
    if (result.value.code === 0) return ok(result.value.stdout.trim());
    if (result.value.code === 1) {
      return err(domainError("not-found", `no common ancestor of ${a} and ${b}`));
    }
    return err(this.#exec.failure(["merge-base"], result.value, { fallback: "not-found" }));
  }

  async diffStat(
    dir: string,
    from: string,
    to: string,
  ): G<{ readonly files: number; readonly lines: number }> {
    const plain = plainArgs(from, to);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const args = ["diff", "--numstat", "--no-renames", "-z", from, to, "--"];
    const diff = await this.#exec.run(args, { cwd: cwd.value, fallback: "not-found" });
    return diff.ok ? ok(parseNumstat(diff.value.stdout)) : diff;
  }

  async merge(dir: string, ref: string, opts: { readonly message: string }): G<MergeOutcome> {
    const plain = plainArgs(ref);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const clean = await this.#requireClean(cwd.value);
    if (!clean.ok) return clean;
    const args = ["merge", "--no-ff", "-m", opts.message, ref];
    const hooksPath = await projectHooksPath(this.#exec, cwd.value);
    if (!hooksPath.ok) return hooksPath;
    const merged = await this.#exec.raw(args, { cwd: cwd.value, hooksPath: hooksPath.value });
    if (!merged.ok) return merged;
    if (merged.value.code !== 0) return this.#mergeFailure(cwd.value, args, merged.value);
    const head = await this.#exec.run(["rev-parse", "HEAD"], { cwd: cwd.value });
    return head.ok ? ok({ sha: head.value.stdout.trim() }) : head;
  }

  async fastForward(dir: string, ref: string): G<string> {
    const plain = plainArgs(ref);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const clean = await this.#requireClean(cwd.value);
    if (!clean.ok) return clean;
    const merged = await this.#runWithHooks(cwd.value, ["merge", "--ff-only", ref]);
    if (!merged.ok) return merged;
    const head = await this.#exec.run(["rev-parse", "HEAD"], { cwd: cwd.value });
    return head.ok ? ok(head.value.stdout.trim()) : head;
  }

  async push(
    dir: string,
    opts: { readonly url: string; readonly branch: string; readonly auth?: GitAuth },
  ): G<void> {
    const plain = plainArgs(opts.url, opts.branch);
    if (!plain.ok) return plain;
    const cwd = await repositoryRoot(this.#exec, dir);
    if (!cwd.ok) return cwd;
    const refspec = `refs/heads/${opts.branch}:refs/heads/${opts.branch}`;
    return this.#discard(
      await this.#exec.run(["push", "--no-verify", opts.url, refspec], {
        cwd: cwd.value,
        ...(opts.auth === undefined ? {} : { auth: opts.auth }),
        network: true,
      }),
    );
  }

  async listFiles(dir: string, prefix: string): G<readonly string[]> {
    if (!isWorkingPrefix(prefix)) return err(domainError("failed", `invalid prefix: ${prefix}`));
    const root = await repositoryRoot(this.#exec, dir);
    if (!root.ok) return root;
    const args = ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--"];
    const listed = await this.#exec.run([...args, `:(literal)${prefix}`], { cwd: root.value });
    if (!listed.ok) return listed;
    try {
      const present = await Promise.all(
        parseNulPaths(listed.value.stdout).map(async (p) =>
          (await isFileOrLink(root.value, p)) ? p : null,
        ),
      );
      return ok(present.filter((p): p is string => p !== null));
    } catch (error) {
      return err(domainError("failed", `cannot list files: ${String(error)}`));
    }
  }

  async writeFiles(dir: string, files: readonly WorkingFile[]): G<void> {
    const bad = files.find((f) => !isWorkingPath(f.path));
    if (bad !== undefined) return err(domainError("failed", `invalid path: ${bad.path}`));
    const root = await repositoryRoot(this.#exec, dir);
    if (!root.ok) return root;
    try {
      for (const f of files) {
        if (
          (await hasSymlinkedAncestor(root.value, f.path)) ||
          (await isSymlink(root.value, f.path))
        ) {
          return err(domainError("failed", `path is or is below a symlink: ${f.path}`));
        }
      }
      for (const f of files) {
        await mkdir(dirname(join(root.value, f.path)), { recursive: true });
        await Bun.write(join(root.value, f.path), f.content);
      }
      return ok(undefined);
    } catch (error) {
      return err(domainError("failed", `cannot write files: ${String(error)}`));
    }
  }

  async removeFiles(dir: string, paths: readonly string[]): G<void> {
    const bad = paths.find((p) => !isWorkingPath(p));
    if (bad !== undefined) return err(domainError("failed", `invalid path: ${bad}`));
    const root = await repositoryRoot(this.#exec, dir);
    if (!root.ok) return root;
    try {
      for (const p of paths) {
        if (await hasSymlinkedAncestor(root.value, p)) {
          return err(domainError("failed", `path is below a symlink: ${p}`));
        }
      }
      for (const p of paths) await rm(join(root.value, p), { force: true });
      return ok(undefined);
    } catch (error) {
      return err(domainError("failed", `cannot remove files: ${String(error)}`));
    }
  }

  /** Runs a command in the top level `cwd` with the project's hooks, which run in `checkout`. */
  async #runWithHooks(cwd: string, args: readonly string[], checkout = cwd) {
    const hooksPath = await projectHooksPath(this.#exec, cwd, checkout);
    if (!hooksPath.ok) return hooksPath;
    return this.#exec.run(args, { cwd, hooksPath: hooksPath.value });
  }

  #discard(result: GitResult<unknown>): GitResult<void> {
    return result.ok ? ok(undefined) : result;
  }

  async #changedPaths(cwd: string): Promise<GitResult<readonly string[]>> {
    const state = await this.#exec.run(STATUS_ARGS, { cwd });
    return state.ok ? ok(parseStatus(state.value.stdout).changed) : state;
  }

  async #requireClean(cwd: string): Promise<GitResult<void>> {
    const changed = await this.#changedPaths(cwd);
    if (!changed.ok) return changed;
    if (changed.value.length === 0) return ok(undefined);
    return err(domainError("dirty", "worktree has uncommitted changes"));
  }

  /** Abort a failed merge; conflicts are reported with their paths. */
  async #mergeFailure(
    cwd: string,
    args: readonly string[],
    merged: Parameters<GitExec["failure"]>[1],
  ): Promise<GitResult<never>> {
    const unmerged = await this.#exec.run(["diff", "--name-only", "--diff-filter=U"], { cwd });
    const paths = unmerged.ok ? unmerged.value.stdout.split("\n").filter((p) => p !== "") : [];
    // Best effort: no MERGE_HEAD may outlive a failed merge.
    await this.#exec.raw(["merge", "--abort"], { cwd });
    if (paths.length === 0) return err(this.#exec.failure(args, merged));
    return err(domainError("conflict", `merge conflict in ${paths.join(", ")}`, { paths }));
  }
}

const STATUS_ARGS = ["status", "--porcelain=v1", "-z", "--branch", "--untracked-files=all"];
/** Plumbing `diff-tree`, so that no `diff.*` or submodule setting changes which paths are listed. */
const CHANGED_PATHS_ARGS = [
  "diff-tree",
  "-r",
  "-z",
  "--root",
  "--no-commit-id",
  "--name-only",
  "--no-renames",
  "--ignore-submodules=none",
  "--diff-merges=first-parent",
];
