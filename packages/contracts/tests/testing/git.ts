import { describe, expect, test } from "bun:test";
import type { DomainError } from "../../src/kernel/errors.ts";
import type { Result } from "../../src/kernel/result.ts";
import type { CloneProgress, GitAuth, GitErrorCode, GitPort } from "../../src/ports/git/port.ts";

/** An options fragment carrying `auth` only when present (exactOptionalPropertyTypes). */
const withAuth = (auth: GitAuth | undefined): { auth?: GitAuth } =>
  auth === undefined ? {} : { auth };

export type GitSubject = {
  git: GitPort;
  /** Remote with branch `main` holding one commit that contains `README.md`. */
  remoteUrl: string;
  auth?: GitAuth;
  /**
   * Empty directory; the suite creates subdirectories in it. Must be a canonical
   * (realpath) directory because adapters compare worktree paths exactly.
   */
  workDir: string;
  writeFile(dir: string, path: string, content: string): Promise<void>;
  readFile(dir: string, path: string): Promise<string | null>;
  /** Non-empty, non-comment lines of the exclude file of the repository at `repoDir`. */
  readExcludes(repoDir: string): Promise<readonly string[]>;
  /** Creates branch `branch` with one commit of `a.txt` that has no parent. */
  addUnrelatedBranch(repoDir: string, branch: string): Promise<void>;
  /** Commits a submodule at `path` in the worktree `dir`, not initialised there. */
  addSubmodule(dir: string, path: string): Promise<void>;
  /** Initialises the submodule at `path` in the worktree `dir`. */
  initSubmodule(dir: string, path: string): Promise<void>;
};

type R<T> = Result<T, DomainError<GitErrorCode>>;

function must<T>(result: R<T>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`);
  return result.value;
}

function codeOf<T>(result: R<T>): GitErrorCode | "ok" {
  return result.ok ? "ok" : result.error.code;
}

async function cloneFresh(s: GitSubject, name: string): Promise<string> {
  const dir = `${s.workDir}/${name}`;
  must(await s.git.clone(s.remoteUrl, dir, s.auth));
  return dir;
}

/** Worktree `${workDir}/wt-<name>` on new branch `branch` cut from `from`. */
async function branchOff(
  s: GitSubject,
  repo: string,
  name: string,
  branch: string,
  from = "main",
): Promise<string> {
  const path = `${s.workDir}/wt-${name}`;
  must(await s.git.addWorktree(repo, { path, branch, from }));
  return path;
}

async function commitFile(s: GitSubject, dir: string, path: string, content: string) {
  await s.writeFile(dir, path, content);
  return must(await s.git.commitAll(dir, { message: `write ${path}` }));
}

/** Behaviour every `GitPort` must satisfy; run against each adapter and fake. */
export function describeGitContract(label: string, setup: () => GitSubject | Promise<GitSubject>) {
  describe(`GitPort contract: ${label}`, () => {
    test("clone checks out the default branch", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const status = must(await s.git.status(clone));
      expect(status.branch).toBe("main");
      expect(status.clean).toBe(true);
      expect(status.head).toBe(must(await s.git.resolveRef(clone, "origin/main")));
      const url = must(await s.git.getConfig(clone, "remote.origin.url"));
      expect(url).not.toBeNull();
      // Credentials embed in a URL as `user:token@`; a short token may occur elsewhere.
      if (s.auth !== undefined) expect(url).not.toContain(`${s.auth.token}@`);
    });

    test("clone reports ordered progress", async () => {
      const s = await setup();
      const reports: CloneProgress[] = [];
      const dir = `${s.workDir}/progress`;
      must(await s.git.clone(s.remoteUrl, dir, s.auth, { onProgress: (p) => reports.push(p) }));
      expect(reports.length).toBeGreaterThan(0);
      const last = new Map<string, number>();
      for (const p of reports) {
        expect(["counting", "receiving", "resolving"]).toContain(p.phase);
        expect(Number.isInteger(p.percent)).toBe(true);
        expect(p.percent).toBeGreaterThanOrEqual(0);
        expect(p.percent).toBeLessThanOrEqual(100);
        expect(p.percent).toBeGreaterThanOrEqual(last.get(p.phase) ?? 0);
        last.set(p.phase, p.percent);
      }
      expect(reports.at(-1)).toEqual({ phase: "resolving", percent: 100 });
    });

    test("aborted clone is cancelled and leaves nothing", async () => {
      const s = await setup();
      const dir = `${s.workDir}/cancelled`;
      const result = await s.git.clone(s.remoteUrl, dir, s.auth, {
        signal: AbortSignal.abort(),
      });
      expect(codeOf(result)).toBe("failed");
      expect(!result.ok && result.error.details?.cancelled).toBe(true);
      expect(codeOf(await s.git.status(dir))).toBe("not-found");
    });

    test("clone works after a cancel", async () => {
      const s = await setup();
      const dir = `${s.workDir}/retry`;
      await s.git.clone(s.remoteUrl, dir, s.auth, { signal: AbortSignal.abort() });
      must(await s.git.clone(s.remoteUrl, dir, s.auth));
      expect(must(await s.git.status(dir)).clean).toBe(true);
    });

    test("config value round-trips", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const value = "disabled://agents-cannot-push";
      must(await s.git.setConfig(clone, "remote.origin.pushurl", value));
      expect(must(await s.git.getConfig(clone, "remote.origin.pushurl"))).toBe(value);
    });

    test("exclude patterns are kept", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      must(await s.git.addExcludes(clone, [".pi/skills/"]));
      await s.writeFile(clone, ".pi/skills/x/SKILL.md", "x");
      expect(must(await s.git.status(clone)).clean).toBe(true);
    });

    test("exclude patterns are not repeated", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      must(await s.git.addExcludes(clone, [".pi/skills/"]));
      must(await s.git.addExcludes(clone, [".pi/skills/"]));
      const listed = (await s.readExcludes(clone)).filter((p) => p === ".pi/skills/");
      expect(listed).toHaveLength(1);
    });

    test("exclude patterns are not repeated within one call", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      must(await s.git.addExcludes(clone, [".pi/skills/", ".pi/skills/"]));
      const listed = (await s.readExcludes(clone)).filter((p) => p === ".pi/skills/");
      expect(listed).toHaveLength(1);
    });

    test("fetch sees new remote commits", async () => {
      const s = await setup();
      const first = await cloneFresh(s, "first");
      const second = await cloneFresh(s, "second");
      const wt = await branchOff(s, second, "f", "f");
      const pushed = await commitFile(s, wt, "f.txt", "f");
      must(await s.git.push(wt, { url: s.remoteUrl, branch: "f", ...withAuth(s.auth) }));
      must(await s.git.fetch(first, s.auth));
      expect(must(await s.git.resolveRef(first, "origin/f"))).toBe(pushed.sha);
    });

    test("worktree on a new branch", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const path = `${s.workDir}/wt-x`;
      const info = must(
        await s.git.addWorktree(clone, { path, branch: "livespec/x", from: "main" }),
      );
      const mainHead = must(await s.git.resolveRef(clone, "main"));
      expect(info).toEqual({ path, branch: "livespec/x", head: mainHead });
      const listed = must(await s.git.listWorktrees(clone));
      expect(listed).toContainEqual({ path, branch: "livespec/x", head: mainHead });
      const status = must(await s.git.status(path));
      expect(status.branch).toBe("livespec/x");
      expect(status.clean).toBe(true);
      expect(status.head).toBe(mainHead);
    });

    test("existing branch or path is refused", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const path = await branchOff(s, clone, "x", "livespec/x");
      const sameBranch = await s.git.addWorktree(clone, {
        path: `${s.workDir}/wt-other`,
        branch: "livespec/x",
        from: "main",
      });
      expect(codeOf(sameBranch)).toBe("exists");
      const samePath = await s.git.addWorktree(clone, { path, branch: "livespec/y", from: "main" });
      expect(codeOf(samePath)).toBe("exists");
    });

    test("removing a dirty worktree needs force", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const path = await branchOff(s, clone, "x", "livespec/x");
      await s.writeFile(path, "a.txt", "a");
      expect(codeOf(await s.git.removeWorktree(clone, path))).toBe("dirty");
      must(await s.git.removeWorktree(clone, path, { force: true }));
      const paths = must(await s.git.listWorktrees(clone)).map((w) => w.path);
      expect(paths).not.toContain(path);
    });

    test("unmerged branch is deleted", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await commitFile(s, wt, "a.txt", "a");
      must(await s.git.removeWorktree(clone, wt));
      must(await s.git.deleteBranch(clone, "livespec/x"));
      expect(codeOf(await s.git.resolveRef(clone, "livespec/x"))).toBe("not-found");
    });

    test("checked-out or unknown branch is not deleted", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      await branchOff(s, clone, "x", "livespec/x");
      expect(codeOf(await s.git.deleteBranch(clone, "livespec/x"))).toBe("failed");
      expect(codeOf(await s.git.resolveRef(clone, "livespec/x"))).toBe("ok");
      expect(codeOf(await s.git.deleteBranch(clone, "nope"))).toBe("not-found");
    });

    test("commit records message and trailers", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const previous = must(await s.git.status(wt)).head;
      await s.writeFile(wt, "a.txt", "a");
      const trailers = [{ key: "Livespec-Unit", value: "c/u" }];
      const made = must(await s.git.commitAll(wt, { message: "M", trailers }));
      expect(must(await s.git.status(wt)).clean).toBe(true);
      const head = must(await s.git.readCommit(wt, "HEAD"));
      expect(head).toEqual(made);
      expect(head.message).toBe("M");
      expect(head.trailers).toEqual(trailers);
      expect(head.parents).toEqual([previous]);
    });

    test("nothing to commit", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      expect(codeOf(await s.git.commitAll(wt, { message: "M" }))).toBe("nothing-to-commit");
    });

    test("dirty status lists changed paths", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await s.writeFile(wt, "a.txt", "a");
      const status = must(await s.git.status(wt));
      expect(status.clean).toBe(false);
      expect(status.changed).toContain("a.txt");
    });

    test("Status with an initialised submodule", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await s.addSubmodule(wt, "lib");
      const before = must(await s.git.status(wt));
      expect(before.clean).toBe(true);
      expect("hasSubmodules" in before).toBe(false);
      await s.initSubmodule(wt, "lib");
      expect(must(await s.git.status(wt))).toEqual({ ...before, hasSubmodules: true });
    });

    test("a worktree with an initialised submodule is removed only with force", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await s.addSubmodule(wt, "lib");
      const other = await branchOff(s, clone, "y", "livespec/y", "livespec/x");
      must(await s.git.removeWorktree(clone, other));
      await s.initSubmodule(wt, "lib");
      expect(codeOf(await s.git.removeWorktree(clone, wt))).toBe("dirty");
      expect(must(await s.git.status(wt)).hasSubmodules).toBe(true);
      must(await s.git.removeWorktree(clone, wt, { force: true }));
      expect(codeOf(await s.git.status(wt))).toBe("not-found");
    });

    test("ancestry is reported", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const previous = must(await s.git.status(wt)).head;
      const next = (await commitFile(s, wt, "a.txt", "a")).sha;
      expect(must(await s.git.isAncestor(wt, previous, next))).toBe(true);
      expect(must(await s.git.isAncestor(wt, next, previous))).toBe(false);
    });

    test("Work of a merged head", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const x = await branchOff(s, clone, "x", "x");
      await commitFile(s, x, "one.txt", "1");
      const c2 = (await commitFile(s, x, "two.txt", "2")).sha;
      const ahead = await branchOff(s, clone, "ahead", "ahead");
      must(await s.git.fastForward(ahead, "x"));
      const landed: Record<string, string> = { "fast-forward": c2 };
      const moved = async (kind: string) => {
        const main = await branchOff(s, clone, kind, kind);
        await commitFile(s, main, "main.txt", "moved on");
        return main;
      };
      const merged = await moved("merge");
      landed["merge commit"] = must(await s.git.merge(merged, "x", { message: "merge x" })).sha;
      const squashed = await moved("squash");
      await s.writeFile(squashed, "one.txt", "1");
      landed["squash"] = (await commitFile(s, squashed, "two.txt", "2")).sha;
      const rebased = await moved("rebase");
      await commitFile(s, rebased, "one.txt", "1");
      landed["rebase"] = (await commitFile(s, rebased, "two.txt", "2")).sha;
      const c3 = (await commitFile(s, x, "three.txt", "3")).sha;
      for (const [kind, commit] of Object.entries(landed)) {
        const holds = async (head: string) => must(await s.git.containsWork(clone, commit, head));
        expect([kind, await holds(c2), await holds(c3)]).toEqual([kind, true, false]);
      }
    });

    test("work of a commit without a parent is all its files", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const root = must(await s.git.resolveRef(clone, "main"));
      const x = await branchOff(s, clone, "x", "x");
      await commitFile(s, x, "one.txt", "1");
      expect(must(await s.git.containsWork(clone, root, "x"))).toBe(false);
      must(await s.git.removeFiles(x, ["one.txt"]));
      must(await s.git.commitAll(x, { message: "back to the first files" }));
      expect(must(await s.git.containsWork(clone, root, "x"))).toBe(true);
    });

    test("work that conflicts with the merge is not in it", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const x = await branchOff(s, clone, "x", "x");
      const main = await branchOff(s, clone, "ahead", "ahead");
      await commitFile(s, main, "same.txt", "main");
      const commit = (await commitFile(s, main, "other.txt", "o")).sha;
      const head = (await commitFile(s, x, "same.txt", "x")).sha;
      expect(must(await s.git.containsWork(clone, commit, head))).toBe(false);
    });

    test("work of an unknown commit is not-found", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      expect(codeOf(await s.git.containsWork(clone, "main", "nope"))).toBe("not-found");
      expect(codeOf(await s.git.containsWork(clone, "nope", "main"))).toBe("not-found");
    });

    test("work of a head without a common commit is not in a merge", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const main = await branchOff(s, clone, "ahead", "ahead");
      const commit = (await commitFile(s, main, "a.txt", "a")).sha;
      await s.addUnrelatedBranch(clone, "stranger");
      expect(must(await s.git.containsWork(clone, commit, "stranger"))).toBe(false);
      expect(must(await s.git.containsWork(clone, "stranger", commit))).toBe(false);
    });

    test("work is not checked in a folder that is no repository", async () => {
      const s = await setup();
      const missing = `${s.workDir}/missing`;
      expect(codeOf(await s.git.containsWork(missing, "main", "main"))).toBe("failed");
    });

    test("merge base after a merge", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const x = await branchOff(s, clone, "x", "x");
      await commitFile(s, x, "x.txt", "x");
      const ahead = await branchOff(s, clone, "ahead", "ahead");
      const m2 = (await commitFile(s, ahead, "m.txt", "m")).sha;
      must(await s.git.fastForward(clone, "ahead"));
      must(await s.git.merge(x, "main", { message: "merge main" }));
      expect(must(await s.git.mergeBase(x, "main", "x"))).toBe(m2);
    });

    test("merge base of unknown commit", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      expect(codeOf(await s.git.mergeBase(clone, "main", "nope"))).toBe("not-found");
      expect(codeOf(await s.git.mergeBase(clone, "nope", "main"))).toBe("not-found");
    });

    test("diff size", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const from = (await commitFile(s, wt, "a.txt", "1\n2\n3\n")).sha;
      await s.writeFile(wt, "a.txt", "1\nchanged\n3\n");
      const to = (await commitFile(s, wt, "b.txt", "1\n2\n3\n")).sha;
      expect(must(await s.git.diffStat(wt, from, to))).toEqual({ files: 2, lines: 5 });
    });

    test("a rename counts as two files", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const from = (await commitFile(s, wt, "a.txt", "1\n2\n3\n")).sha;
      must(await s.git.removeFiles(wt, ["a.txt"]));
      const to = (await commitFile(s, wt, "b.txt", "1\n2\n3\n")).sha;
      expect(must(await s.git.diffStat(wt, from, to))).toEqual({ files: 2, lines: 6 });
    });

    test("a binary file counts no line", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const from = must(await s.git.status(wt)).head;
      const to = (await commitFile(s, wt, "a.bin", "\0\n1\n")).sha;
      expect(must(await s.git.diffStat(wt, from, to))).toEqual({ files: 1, lines: 0 });
    });

    test("diff of a commit with itself", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const head = must(await s.git.resolveRef(clone, "HEAD"));
      expect(must(await s.git.diffStat(clone, head, head))).toEqual({ files: 0, lines: 0 });
    });

    test("diff of unknown commit", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      expect(codeOf(await s.git.diffStat(clone, "HEAD", "nope"))).toBe("not-found");
    });

    test("clean merge creates a merge commit", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const a = await branchOff(s, clone, "a", "a");
      const b = await branchOff(s, clone, "b", "b");
      const headA = (await commitFile(s, a, "a.txt", "A")).sha;
      const headB = (await commitFile(s, b, "b.txt", "B")).sha;
      const merged = must(await s.git.merge(b, "a", { message: "merge a" }));
      const commit = must(await s.git.readCommit(b, "HEAD"));
      expect(commit.sha).toBe(merged.sha);
      expect(commit.parents).toEqual([headB, headA]);
      expect(await s.readFile(b, "a.txt")).toBe("A");
      expect(await s.readFile(b, "b.txt")).toBe("B");
    });

    test("conflicting merge is reported", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const a = await branchOff(s, clone, "a", "a");
      const b = await branchOff(s, clone, "b", "b");
      await commitFile(s, a, "same.txt", "from a");
      const headB = (await commitFile(s, b, "same.txt", "from b")).sha;
      const result = await s.git.merge(b, "a", { message: "merge a" });
      expect(codeOf(result)).toBe("conflict");
      expect(!result.ok && result.error.details?.paths).toEqual(["same.txt"]);
      const status = must(await s.git.status(b));
      expect(status.head).toBe(headB);
      expect(status.clean).toBe(true);
      expect(await s.readFile(b, "same.txt")).toBe("from b");
    });

    test("fast-forward succeeds or refuses", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const ahead = await branchOff(s, clone, "ahead", "ahead");
      const side = await branchOff(s, clone, "side", "side");
      const aheadHead = (await commitFile(s, ahead, "a.txt", "a")).sha;
      await commitFile(s, side, "s.txt", "s");
      expect(must(await s.git.fastForward(clone, "ahead"))).toBe(aheadHead);
      expect(must(await s.git.resolveRef(clone, "main"))).toBe(aheadHead);
      expect(codeOf(await s.git.fastForward(clone, "side"))).toBe("not-fast-forward");
      expect(must(await s.git.resolveRef(clone, "main"))).toBe(aheadHead);
    });

    test("push publishes a branch", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const pushed = (await commitFile(s, wt, "a.txt", "a")).sha;
      must(await s.git.push(wt, { url: s.remoteUrl, branch: "livespec/x", ...withAuth(s.auth) }));
      const again = await cloneFresh(s, "again");
      expect(must(await s.git.resolveRef(again, "origin/livespec/x"))).toBe(pushed);
    });

    test("non-fast-forward push is rejected", async () => {
      const s = await setup();
      const one = await cloneFresh(s, "one");
      const two = await cloneFresh(s, "two");
      const first = await branchOff(s, one, "one", "livespec/d");
      const second = await branchOff(s, two, "two", "livespec/d");
      const published = (await commitFile(s, first, "d.txt", "one")).sha;
      must(
        await s.git.push(first, { url: s.remoteUrl, branch: "livespec/d", ...withAuth(s.auth) }),
      );
      await commitFile(s, second, "d.txt", "two");
      const result = await s.git.push(second, {
        url: s.remoteUrl,
        branch: "livespec/d",
        ...withAuth(s.auth),
      });
      expect(codeOf(result)).toBe("rejected");
      const check = await cloneFresh(s, "check");
      expect(must(await s.git.resolveRef(check, "origin/livespec/d"))).toBe(published);
    });

    test("unknown ref is not found", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      expect(codeOf(await s.git.resolveRef(clone, "refs/heads/nope"))).toBe("not-found");
    });

    test("written files are listed and committed", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      must(
        await s.git.writeFiles(wt, [
          { path: "specs/b/c.md", content: "C" },
          { path: "specs/a.md", content: "A" },
        ]),
      );
      expect(must(await s.git.listFiles(wt, "specs/"))).toEqual(["specs/a.md", "specs/b/c.md"]);
      must(await s.git.commitAll(wt, { message: "specs" }));
      expect(await s.readFile(wt, "specs/a.md")).toBe("A");
      expect(await s.readFile(wt, "specs/b/c.md")).toBe("C");
    });

    test("untracked files are listed", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await s.writeFile(wt, "specs/x.md", "x");
      expect(must(await s.git.listFiles(wt, "specs/"))).toContain("specs/x.md");
    });

    test("Paths of a commit", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await s.writeFile(wt, "a.txt", "a");
      await s.writeFile(wt, "b.txt", "b");
      await s.writeFile(wt, "c.txt", "a line that stays the same\n");
      must(await s.git.commitAll(wt, { message: "seed" }));
      await s.writeFile(wt, "a.txt", "changed");
      must(await s.git.removeFiles(wt, ["b.txt", "c.txt"]));
      await s.writeFile(wt, "specs/c.txt", "a line that stays the same\n");
      const made = must(await s.git.commitAll(wt, { message: "change" }));
      const expected = ["a.txt", "b.txt", "c.txt", "specs/c.txt"];
      expect(must(await s.git.changedPaths(wt, made.sha))).toEqual(expected);
      expect(must(await s.git.changedPaths(clone, "livespec/x"))).toEqual(expected);
    });

    test("paths of a commit are sorted by code point", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await s.writeFile(wt, "é.txt", "e");
      await s.writeFile(wt, "a.txt", "a");
      await commitFile(s, wt, "B.txt", "b");
      expect(must(await s.git.changedPaths(wt, "HEAD"))).toEqual(["B.txt", "a.txt", "é.txt"]);
    });

    test("paths of a commit without a parent are all its paths", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      expect(must(await s.git.changedPaths(clone, "main"))).toEqual(["README.md"]);
    });

    test("paths of a merge commit are those against its first parent", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const side = await branchOff(s, clone, "y", "livespec/y");
      await commitFile(s, side, "theirs.txt", "t");
      await commitFile(s, wt, "ours.txt", "o");
      const merged = must(await s.git.merge(wt, "livespec/y", { message: "merge" }));
      expect(must(await s.git.changedPaths(wt, merged.sha))).toEqual(["theirs.txt"]);
    });

    test("paths of an unknown ref are not-found", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      expect(codeOf(await s.git.changedPaths(clone, "nope"))).toBe("not-found");
    });

    test("removed file leaves the next commit", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      await commitFile(s, wt, "specs/a.md", "A");
      must(await s.git.removeFiles(wt, ["specs/a.md", "specs/none.md"]));
      must(await s.git.commitAll(wt, { message: "remove" }));
      expect(await s.readFile(wt, "specs/a.md")).toBeNull();
      expect(must(await s.git.status(wt)).clean).toBe(true);
    });

    test("path escape is refused", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      const before = must(await s.git.status(wt));
      const written = await s.git.writeFiles(wt, [
        { path: "specs/ok.md", content: "ok" },
        { path: "../x.md", content: "x" },
      ]);
      expect(codeOf(written)).toBe("failed");
      expect(codeOf(await s.git.removeFiles(wt, ["/tmp/x.md"]))).toBe("failed");
      expect(codeOf(await s.git.listFiles(wt, "specs"))).toBe("failed");
      expect(must(await s.git.status(wt))).toEqual(before);
    });

    test("prefix does not match a sibling directory", async () => {
      const s = await setup();
      const clone = await cloneFresh(s, "clone");
      const wt = await branchOff(s, clone, "x", "livespec/x");
      must(
        await s.git.writeFiles(wt, [
          { path: "specs/a.md", content: "A" },
          { path: "specs-old/b.md", content: "B" },
        ]),
      );
      expect(must(await s.git.listFiles(wt, "specs/"))).toEqual(["specs/a.md"]);
    });
  });
}
