import { domainError, type DomainError } from "../../../src/kernel/errors.ts";
import { err, ok, type Result } from "../../../src/kernel/result.ts";
import { CommitGraph, type Commit, type Tree } from "./parts/commit-graph.ts";
import { mergeTrees } from "./parts/merge-trees.ts";
import { containsWork } from "./parts/merged-work.ts";
import { RemoteRegistry } from "./parts/remotes.ts";
import {
  compareCodePoints,
  isWorkingPath,
  isWorkingPrefix,
} from "../../../src/ports/git/parts/working-paths.ts";
import { isExcluded, WorkingTree } from "./parts/working-tree.ts";
import type {
  CloneOptions,
  CommitInfo,
  GitAuth,
  GitErrorCode,
  GitPort,
  GitStatus,
  MergeOutcome,
  Trailer,
  WorkingFile,
  WorktreeInfo,
} from "../../../src/ports/git/port.ts";

type R<T> = Result<T, DomainError<GitErrorCode>>;

/** A remote: commits and branches only. */
type Bare = { readonly graph: CommitGraph; readonly branches: Map<string, string> };

/** A clone: branches shared by its worktrees, `origin/<b>` tracking refs. */
type Repo = Bare & {
  readonly remoteRefs: Map<string, string>;
  readonly config: Map<string, string>;
  readonly excludes: string[];
  readonly worktrees: Map<string, WorkingTree>;
  readonly mainDir: string;
};

type Located = { readonly repo: Repo; readonly wt: WorkingTree };

const DEFAULT_BRANCH = "main";
const EMPTY: Tree = new Map();

const fail = (code: GitErrorCode, message: string, details?: Record<string, unknown>) =>
  err(domainError(code, message, details));

const isAborted = (opts?: CloneOptions): boolean => opts?.signal?.aborted === true;

const cancelled = () => fail("failed", "clone cancelled", { cancelled: true });

/** `https://user:token@host/x` → `https://host/x`; other strings unchanged. */
function withoutCredentials(url: string): string {
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, "$1");
}

/**
 * Deterministic snapshot git (design D9): commits are path → content maps,
 * shas are `c<n>` from one counter per instance, remotes are bare in-memory
 * repositories addressed by URL. Every returned value is a fresh copy.
 */
export class InMemoryGit implements GitPort {
  readonly #remotes = new RemoteRegistry<Bare>();
  /** Every clone or worktree directory → its repository. */
  readonly #dirs = new Map<string, Repo>();
  #seq = 0;
  readonly #next = () => ++this.#seq;
  readonly #scripts = new Map<string, readonly number[]>();
  readonly #holds = new Map<string, Promise<void>>();

  // --- control hooks ---

  /** Remote with branch `main` holding one commit of `files`. */
  createRemote(url: string, files: Record<string, string>, auth?: GitAuth): void {
    const graph = new CommitGraph(this.#next);
    const sha = graph.add({
      tree: new Map(Object.entries(files)),
      parents: [],
      message: "initial",
      trailers: [],
    });
    this.#remotes.add(url, { graph, branches: new Map([[DEFAULT_BRANCH, sha]]) }, auth);
  }

  /** Percents reported as `receiving` by clones of `url` (default `[100]`). */
  scriptCloneProgress(url: string, percents: readonly number[]): void {
    this.#scripts.set(url, [...percents]);
  }

  /** Clones of `url` wait until the returned function is called. */
  holdClone(url: string): () => void {
    let release!: () => void;
    this.#holds.set(
      url,
      new Promise<void>((done) => {
        release = () => {
          this.#holds.delete(url);
          done();
        };
      }),
    );
    return release;
  }

  async writeFile(dir: string, path: string, content: string): Promise<void> {
    this.#mustLocate(dir).wt.files.set(path, content);
  }

  /** Creates branch `branch` with one commit of `a.txt` that has no parent. */
  addUnrelatedBranch(dir: string, branch: string): void {
    const { repo } = this.#mustLocate(dir);
    const tree = new Map([["a.txt", "a"]]);
    const sha = repo.graph.add({ tree, parents: [], message: "unrelated", trailers: [] });
    repo.branches.set(branch, sha);
  }

  async readFile(dir: string, path: string): Promise<string | null> {
    return this.#mustLocate(dir).wt.files.get(path) ?? null;
  }

  /** Commits a submodule at `path` that is not initialised in `dir`. */
  async addSubmodule(dir: string, path: string): Promise<void> {
    await this.writeFile(dir, ".gitmodules", `[submodule "${path}"]\n\tpath = ${path}\n`);
    const made = await this.commitAll(dir, { message: `add ${path}` });
    if (!made.ok) throw new Error(made.error.message);
  }

  /** Marks a submodule of the worktree `dir` as initialised there. */
  async initSubmodule(dir: string): Promise<void> {
    this.#mustLocate(dir).wt.hasSubmodules = true;
  }

  // --- repositories and worktrees ---

  async clone(url: string, dir: string, auth?: GitAuth, opts?: CloneOptions): Promise<R<void>> {
    if (isAborted(opts)) return cancelled();
    const hold = this.#holds.get(url);
    if (hold !== undefined) {
      await hold;
      if (isAborted(opts)) return cancelled();
    }
    if (this.#dirs.has(dir)) return fail("exists", `${dir} already exists`);
    const remote = this.#remotes.check(url, auth);
    if (!remote.ok) return remote;
    const head = remote.value.branches.get(DEFAULT_BRANCH);
    if (head === undefined) return fail("not-found", `remote has no ${DEFAULT_BRANCH}`);
    const repo: Repo = {
      graph: new CommitGraph(this.#next),
      branches: new Map([[DEFAULT_BRANCH, head]]),
      remoteRefs: new Map(),
      config: new Map([["remote.origin.url", withoutCredentials(url)]]),
      excludes: [],
      worktrees: new Map(),
      mainDir: dir,
    };
    copyBranches(remote.value, repo);
    repo.worktrees.set(dir, new WorkingTree(DEFAULT_BRANCH, head, this.#tree(repo, head)));
    this.#dirs.set(dir, repo);
    for (const percent of this.#scripts.get(url) ?? [100]) {
      opts?.onProgress?.({ phase: "receiving", percent });
    }
    opts?.onProgress?.({ phase: "resolving", percent: 100 });
    return ok(undefined);
  }

  async getConfig(repoDir: string, key: string): Promise<R<string | null>> {
    const at = this.#locate(repoDir);
    return at.ok ? ok(at.value.repo.config.get(key) ?? null) : at;
  }

  async setConfig(repoDir: string, key: string, value: string): Promise<R<void>> {
    const at = this.#locate(repoDir);
    if (!at.ok) return at;
    at.value.repo.config.set(key, value);
    return ok(undefined);
  }

  async addExcludes(repoDir: string, patterns: readonly string[]): Promise<R<void>> {
    const at = this.#locate(repoDir);
    if (!at.ok) return at;
    const { excludes } = at.value.repo;
    for (const p of patterns) if (!excludes.includes(p)) excludes.push(p);
    return ok(undefined);
  }

  /** Control hook: the exclude patterns of the repository at `repoDir`. */
  async readExcludes(repoDir: string): Promise<readonly string[]> {
    return [...this.#mustLocate(repoDir).repo.excludes];
  }

  async fetch(repoDir: string, auth?: GitAuth): Promise<R<void>> {
    const at = this.#locate(repoDir);
    if (!at.ok) return at;
    const url = at.value.repo.config.get("remote.origin.url");
    if (url === undefined) return fail("not-found", "no origin");
    const remote = this.#remotes.check(url, auth);
    if (!remote.ok) return remote;
    copyBranches(remote.value, at.value.repo);
    return ok(undefined);
  }

  async addWorktree(
    repoDir: string,
    opts: { readonly path: string; readonly branch: string; readonly from: string },
  ): Promise<R<WorktreeInfo>> {
    const at = this.#locate(repoDir);
    if (!at.ok) return at;
    const { repo } = at.value;
    if (this.#dirs.has(opts.path)) return fail("exists", `${opts.path} already exists`);
    if (repo.branches.has(opts.branch)) return fail("exists", `branch ${opts.branch} exists`);
    const from = resolve(repo, at.value.wt, opts.from);
    if (!from.ok) return from;
    const wt = new WorkingTree(opts.branch, from.value, this.#tree(repo, from.value));
    repo.branches.set(opts.branch, from.value);
    repo.worktrees.set(opts.path, wt);
    this.#dirs.set(opts.path, repo);
    return ok(infoOf(opts.path, wt));
  }

  async listWorktrees(repoDir: string): Promise<R<readonly WorktreeInfo[]>> {
    const at = this.#locate(repoDir);
    if (!at.ok) return at;
    return ok([...at.value.repo.worktrees].map(([path, wt]) => infoOf(path, wt)));
  }

  async removeWorktree(
    repoDir: string,
    path: string,
    opts?: { readonly force?: boolean },
  ): Promise<R<void>> {
    const at = this.#locate(repoDir);
    if (!at.ok) return at;
    const { repo } = at.value;
    const wt = repo.worktrees.get(path);
    if (wt === undefined) return fail("not-found", `no worktree at ${path}`);
    if (path === repo.mainDir) return fail("failed", "cannot remove the main worktree");
    if (opts?.force !== true && (wt.hasSubmodules || this.#changed(repo, wt).length > 0)) {
      return fail("dirty", `${path} has uncommitted changes or an initialised submodule`);
    }
    repo.worktrees.delete(path);
    this.#dirs.delete(path);
    return ok(undefined);
  }

  async deleteBranch(repoDir: string, branch: string): Promise<R<void>> {
    const at = this.#locate(repoDir);
    if (!at.ok) return at;
    const { repo } = at.value;
    if (!repo.branches.has(branch)) return fail("not-found", `no branch ${branch}`);
    if ([...repo.worktrees.values()].some((wt) => wt.branch === branch)) {
      return fail("failed", `branch ${branch} is checked out in a worktree`);
    }
    repo.branches.delete(branch);
    return ok(undefined);
  }

  // --- commits and history ---

  async status(dir: string): Promise<R<GitStatus>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    const { repo, wt } = at.value;
    const changed = this.#changed(repo, wt);
    return ok({
      branch: wt.branch,
      head: wt.head,
      clean: changed.length === 0,
      changed,
      ...(wt.hasSubmodules ? { hasSubmodules: true } : {}),
    });
  }

  async commitAll(
    dir: string,
    opts: { readonly message: string; readonly trailers?: readonly Trailer[] },
  ): Promise<R<CommitInfo>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    const { repo, wt } = at.value;
    const changed = this.#changed(repo, wt);
    if (changed.length === 0) return fail("nothing-to-commit", "working tree clean");
    const tree = new Map(this.#tree(repo, wt.head));
    for (const path of changed) {
      const content = wt.files.get(path);
      if (content === undefined) tree.delete(path);
      else tree.set(path, content);
    }
    const commit: Commit = {
      tree,
      parents: [wt.head],
      message: opts.message,
      trailers: (opts.trailers ?? []).map((t) => ({ key: t.key, value: t.value })),
    };
    const sha = repo.graph.add(commit);
    moveHead(repo, wt, sha);
    return ok(infoOfCommit(sha, commit));
  }

  async readCommit(dir: string, ref: string): Promise<R<CommitInfo>> {
    const sha = await this.resolveRef(dir, ref);
    if (!sha.ok) return sha;
    const commit = this.#mustLocate(dir).repo.graph.get(sha.value);
    return commit === undefined
      ? fail("not-found", `no commit ${sha.value}`)
      : ok(infoOfCommit(sha.value, commit));
  }

  async changedPaths(dir: string, ref: string): Promise<R<readonly string[]>> {
    const sha = await this.resolveRef(dir, ref);
    if (!sha.ok) return sha;
    const { repo } = this.#mustLocate(dir);
    const after = this.#tree(repo, sha.value);
    const parent = repo.graph.get(sha.value)?.parents[0];
    const before = parent === undefined ? EMPTY : this.#tree(repo, parent);
    const paths = new Set([...before.keys(), ...after.keys()]);
    const changed = [...paths].filter((path) => before.get(path) !== after.get(path));
    return ok(changed.toSorted(compareCodePoints));
  }

  async resolveRef(dir: string, ref: string): Promise<R<string>> {
    const at = this.#locate(dir);
    return at.ok ? resolve(at.value.repo, at.value.wt, ref) : at;
  }

  async isAncestor(dir: string, ancestor: string, descendant: string): Promise<R<boolean>> {
    const a = await this.resolveRef(dir, ancestor);
    if (!a.ok) return a;
    const d = await this.resolveRef(dir, descendant);
    if (!d.ok) return d;
    return ok(this.#mustLocate(dir).repo.graph.isAncestor(a.value, d.value));
  }

  async containsWork(dir: string, commit: string, head: string): Promise<R<boolean>> {
    const at = this.#locate(dir);
    if (!at.ok) return fail("failed", at.error.message);
    const merged = await this.resolveRef(dir, commit);
    if (!merged.ok) return merged;
    const theirs = await this.resolveRef(dir, head);
    if (!theirs.ok) return theirs;
    return ok(containsWork(this.#mustLocate(dir).repo.graph, merged.value, theirs.value));
  }

  async mergeBase(dir: string, a: string, b: string): Promise<R<string>> {
    const first = await this.resolveRef(dir, a);
    if (!first.ok) return first;
    const second = await this.resolveRef(dir, b);
    if (!second.ok) return second;
    const base = this.#mustLocate(dir).repo.graph.mergeBase(first.value, second.value);
    return base === undefined ? fail("not-found", `no common ancestor of ${a} and ${b}`) : ok(base);
  }

  async diffStat(
    dir: string,
    from: string,
    to: string,
  ): Promise<R<{ readonly files: number; readonly lines: number }>> {
    const before = await this.resolveRef(dir, from);
    if (!before.ok) return before;
    const after = await this.resolveRef(dir, to);
    if (!after.ok) return after;
    const { repo } = this.#mustLocate(dir);
    return ok(diffTrees(this.#tree(repo, before.value), this.#tree(repo, after.value)));
  }

  // --- merges and pushes ---

  /** Always a merge commit (`--no-ff`); already merged → current head, no commit. */
  async merge(
    dir: string,
    ref: string,
    opts: { readonly message: string },
  ): Promise<R<MergeOutcome>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    const { repo, wt } = at.value;
    const theirs = resolve(repo, wt, ref);
    if (!theirs.ok) return theirs;
    if (this.#changed(repo, wt).length > 0) return fail("dirty", `${dir} has local changes`);
    const ours = wt.head;
    if (repo.graph.isAncestor(theirs.value, ours)) return ok({ sha: ours });
    const base = repo.graph.mergeBase(ours, theirs.value);
    if (base === undefined) return fail("failed", "unrelated histories");
    const merged = mergeTrees(
      this.#tree(repo, base),
      this.#tree(repo, ours),
      this.#tree(repo, theirs.value),
    );
    if ("conflicts" in merged) {
      return fail("conflict", `merge of ${ref} conflicts`, { paths: merged.conflicts });
    }
    const sha = repo.graph.add({
      tree: merged.tree,
      parents: [ours, theirs.value],
      message: opts.message,
      trailers: [],
    });
    moveHead(repo, wt, sha);
    return ok({ sha });
  }

  async fastForward(dir: string, ref: string): Promise<R<string>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    const { repo, wt } = at.value;
    const target = resolve(repo, wt, ref);
    if (!target.ok) return target;
    if (this.#changed(repo, wt).length > 0) return fail("dirty", `${dir} has local changes`);
    if (!repo.graph.isAncestor(wt.head, target.value)) {
      return fail("not-fast-forward", `${ref} has diverged`);
    }
    moveHead(repo, wt, target.value);
    return ok(target.value);
  }

  /** Pushes the local branch to the same name; the remote head must be an ancestor. */
  async push(
    dir: string,
    opts: { readonly url: string; readonly branch: string; readonly auth?: GitAuth },
  ): Promise<R<void>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    const { repo } = at.value;
    const remote = this.#remotes.check(opts.url, opts.auth);
    if (!remote.ok) return remote;
    const local = repo.branches.get(opts.branch);
    if (local === undefined) return fail("not-found", `no branch ${opts.branch}`);
    const remoteHead = remote.value.branches.get(opts.branch);
    if (remoteHead !== undefined && !repo.graph.isAncestor(remoteHead, local)) {
      return fail("rejected", `non-fast-forward update of ${opts.branch}`);
    }
    remote.value.graph.copyMissing(repo.graph, local);
    remote.value.branches.set(opts.branch, local);
    return ok(undefined);
  }

  // --- working files ---

  async listFiles(dir: string, prefix: string): Promise<R<readonly string[]>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    if (!isWorkingPrefix(prefix)) return fail("failed", `invalid listing prefix ${prefix}`);
    const { repo, wt } = at.value;
    const paths = [...wt.files.keys()].filter(
      (p) => p.startsWith(prefix) && !isExcluded(p, repo.excludes),
    );
    return ok(paths.toSorted(compareCodePoints));
  }

  async writeFiles(dir: string, files: readonly WorkingFile[]): Promise<R<void>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    const bad = files.find((f) => !isWorkingPath(f.path));
    if (bad !== undefined) return fail("failed", `invalid working path ${bad.path}`);
    for (const f of files) at.value.wt.files.set(f.path, f.content);
    return ok(undefined);
  }

  async removeFiles(dir: string, paths: readonly string[]): Promise<R<void>> {
    const at = this.#locate(dir);
    if (!at.ok) return at;
    const bad = paths.find((p) => !isWorkingPath(p));
    if (bad !== undefined) return fail("failed", `invalid working path ${bad}`);
    for (const p of paths) at.value.wt.files.delete(p);
    return ok(undefined);
  }

  // --- internals ---

  #locate(dir: string): R<Located> {
    const repo = this.#dirs.get(dir);
    const wt = repo?.worktrees.get(dir);
    if (repo === undefined || wt === undefined) return fail("not-found", `no repository at ${dir}`);
    return ok({ repo, wt });
  }

  /** Control hooks on an unknown directory are a test-setup defect. */
  #mustLocate(dir: string): Located {
    const at = this.#locate(dir);
    if (!at.ok) throw new Error(`InMemoryGit: no repository at ${dir}`);
    return at.value;
  }

  #tree(repo: Bare, sha: string): Tree {
    return repo.graph.get(sha)?.tree ?? EMPTY;
  }

  #changed(repo: Repo, wt: WorkingTree): string[] {
    return wt.status(this.#tree(repo, wt.head), repo.excludes);
  }
}

function diffTrees(before: Tree, after: Tree): { files: number; lines: number } {
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
    (path) => before.get(path) !== after.get(path),
  );
  const lines = changed.reduce(
    (sum, path) => sum + changedLines(before.get(path) ?? "", after.get(path) ?? ""),
    0,
  );
  return { files: changed.length, lines };
}

/** Lines only one side has, outside a longest common subsequence; 0 for binary content. */
function changedLines(before: string, after: string): number {
  if (before.includes("\0") || after.includes("\0")) return 0;
  const a = linesOf(before);
  const b = linesOf(after);
  return a.length + b.length - 2 * commonLines(a, b);
}

/** Lines with their terminator, so adding a final newline changes the last line. */
function linesOf(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** Length of the longest common subsequence. */
function commonLines(a: readonly string[], b: readonly string[]): number {
  let row = Array.from({ length: b.length + 1 }, () => 0);
  for (const line of a) {
    const next = [0];
    for (const [j, other] of b.entries()) {
      next.push(line === other ? (row[j] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** Copy every remote branch's history and set `origin/<b>`. */
function copyBranches(remote: Bare, repo: Repo): void {
  for (const [branch, sha] of remote.branches) {
    repo.graph.copyMissing(remote.graph, sha);
    repo.remoteRefs.set(`origin/${branch}`, sha);
  }
}

/** `HEAD`, a full or short branch name, `origin/<b>` or a known sha. */
function resolve(repo: Repo, wt: WorkingTree, ref: string): R<string> {
  const sha =
    ref === "HEAD"
      ? wt.head
      : ref.startsWith("refs/heads/")
        ? repo.branches.get(ref.slice("refs/heads/".length))
        : ref.startsWith("refs/remotes/")
          ? repo.remoteRefs.get(ref.slice("refs/remotes/".length))
          : (repo.branches.get(ref) ??
            repo.remoteRefs.get(ref) ??
            (repo.graph.get(ref) === undefined ? undefined : ref));
  return sha === undefined ? fail("not-found", `unknown ref ${ref}`) : ok(sha);
}

/** Move the worktree (and its branch) to `sha`, keeping excluded files. */
function moveHead(repo: Repo, wt: WorkingTree, sha: string): void {
  const kept = [...wt.files].filter(([path]) => isExcluded(path, repo.excludes));
  if (wt.branch !== null) repo.branches.set(wt.branch, sha);
  wt.head = sha;
  wt.reset(repo.graph.get(sha)?.tree ?? EMPTY);
  for (const [path, content] of kept) if (!wt.files.has(path)) wt.files.set(path, content);
}

function infoOf(path: string, wt: WorkingTree): WorktreeInfo {
  return { path, branch: wt.branch, head: wt.head };
}

function infoOfCommit(sha: string, commit: Commit): CommitInfo {
  return {
    sha,
    message: commit.message,
    trailers: commit.trailers.map((t) => ({ key: t.key, value: t.value })),
    parents: [...commit.parents],
  };
}
