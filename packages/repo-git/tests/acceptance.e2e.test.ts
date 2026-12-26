import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { idOf, type Result, type WorkingFile } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { GitCli, RepoWorkspace, SpecsExport, type ChangeRef, type RepoRef } from "../src/index.ts";
import { recordingLogger, recordingTracer } from "./support/recording.ts";
import { type GitServer, startGitServer } from "./support/http-git-server.ts";
import { cleanupTemp, gitSync, isolatedGitEnv, makeTemp, withoutGitEnv } from "./support/temp.ts";

const USER = "alice";
const TOKEN = "s3cret-token-value";
const auth = { username: USER, token: TOKEN };
const GUARD = "disabled://agents-cannot-push";

function must<T>(result: Result<T, { code: string; message: string }>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.value;
}

function codeOf(result: Result<unknown, { code: string }>): string {
  if (result.ok) throw new Error("expected an error");
  return result.error.code;
}

function readTree(dir: string): string {
  let all = "";
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    all += name + "\n";
    all += statSync(path).isDirectory() ? readTree(path) : readFileSync(path).toString("latin1");
  }
  return all;
}

let server: GitServer;
let base: string;
let env: Record<string, string>;
let git: GitCli;
let ws: RepoWorkspace;
let ref: RepoRef;
let clone: string;
let counter = 0;

beforeAll(async () => {
  base = makeTemp();
  const home = join(base, "home");
  mkdirSync(home);
  env = isolatedGitEnv(home);
  git = new GitCli({ logger: noopLogger, env });
  server = await startGitServer({ root: join(base, "srv"), username: USER, token: TOKEN });
});

afterAll(async () => {
  await server.stop();
  cleanupTemp();
});

async function setup(root: string, repo: string): Promise<void> {
  await server.seed(`acme/${repo}`, { "README.md": "# app\n" });
  ws = new RepoWorkspace({ git, logger: noopLogger, tracer: noopTracer, schemes: ["http:"] });
  ref = { root, owner: "acme", repo };
  const opened = must(await ws.openProject(ref, { url: server.url(`acme/${repo}`), auth }));
  clone = opened.path;
}

const url = () => server.url(`acme/${ref.repo}`);
const reopen = () => ws.openProject(ref, { url: url(), auth });
const repoName = () => `app${counter}`;

function commit(dir: string, file: string, content: string): string {
  mkdirSync(join(dir, file, ".."), { recursive: true });
  writeFileSync(join(dir, file), content);
  gitSync(dir, env, "add", "-A");
  gitSync(dir, env, "commit", "-m", `edit ${file}`);
  return gitSync(dir, env, "rev-parse", "HEAD").trim();
}

const head = (dir: string, rev = "HEAD") => gitSync(dir, env, "rev-parse", rev).trim();
const status = (dir: string) => gitSync(dir, env, "status", "--porcelain").trim();

describe("RepoWorkspace with real git over authenticated HTTP", () => {
  beforeEach(async () => {
    counter += 1;
    await setup(join(makeTemp(), "ls_projects"), repoName());
  });

  test("plain push fails with the disabled URL", async () => {
    const change = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    commit(change.path, "login.ts", "x\n");
    const proc = Bun.spawnSync(["git", "push", "origin", "HEAD"], {
      cwd: change.path,
      env: { ...withoutGitEnv(process.env), ...env },
    });
    expect(proc.exitCode).not.toBe(0);
    expect(proc.stderr.toString()).toContain("disabled");
    expect(await server.branchHead(`acme/${ref.repo}`, "livespec/add-login")).toBeNull();
  }, 30_000);

  async function withUnit() {
    const change = { ...ref, change: "add-login" };
    const unit = { ...change, unit: "form" };
    const paths = {
      change: must(await ws.openChange(change, { from: "main" })).path,
      unit: must(await ws.openUnit(unit)).path,
    };
    return { change, unit, paths };
  }
  const branches = () =>
    gitSync(clone, env, "branch", "--format=%(refname:short)").trim().split("\n");

  test("a unit whose worktree folder was deleted by hand is removed", async () => {
    const { unit, paths } = await withUnit();
    rmSync(paths.unit, { recursive: true });
    must(await ws.removeUnit(unit));
    expect(branches()).toEqual(["livespec/add-login", "main"]);
    expect(must(await git.listWorktrees(clone)).map((w) => w.path)).toEqual([clone, paths.change]);
  });

  test.each(["change", "unit"] as const)(
    "a change whose %s worktree folder was deleted by hand is removed",
    async (gone) => {
      const { change, paths } = await withUnit();
      rmSync(paths[gone], { recursive: true });
      must(await ws.removeChange(change));
      expect(branches()).toEqual(["main"]);
      expect(must(await git.listWorktrees(clone))).toHaveLength(1);
    },
  );

  test("a deleted worktree folder does not hide a dirty one", async () => {
    const { change, paths } = await withUnit();
    rmSync(paths.unit, { recursive: true });
    writeFileSync(join(paths.change, "wip.ts"), "w\n");
    expect(codeOf(await ws.removeChange(change))).toBe("dirty");
    expect(branches()).toHaveLength(3);
    expect(existsSync(join(paths.change, "wip.ts"))).toBe(true);
  });

  test("a worktree folder that lost only its git link keeps its files and every other worktree", async () => {
    const { change, paths } = await withUnit();
    rmSync(join(paths.change, ".git"));
    expect(codeOf(await ws.removeChange(change))).toBe("dirty");
    expect(existsSync(join(paths.change, "README.md"))).toBe(true);
    expect(existsSync(join(paths.unit, "README.md"))).toBe(true);
    expect(branches()).toHaveLength(3);
  });

  test("a unit worktree whose branch ref is gone keeps its files unless forced", async () => {
    const { unit, paths } = await withUnit();
    writeFileSync(join(paths.unit, "wip.ts"), "w\n");
    gitSync(clone, env, "update-ref", "-d", "refs/heads/livespec/add-login--form");
    expect(codeOf(await ws.removeUnit(unit))).toBe("dirty");
    expect(existsSync(join(paths.unit, "wip.ts"))).toBe(true);
    must(await ws.removeUnit(unit, { force: true }));
    expect(existsSync(paths.unit)).toBe(false);
  });

  test("a change worktree whose branch ref is gone keeps its files and its units", async () => {
    const { change, paths } = await withUnit();
    writeFileSync(join(paths.change, "wip.ts"), "w\n");
    gitSync(clone, env, "update-ref", "-d", "refs/heads/livespec/add-login");
    expect(codeOf(await ws.removeChange(change))).toBe("dirty");
    expect(existsSync(join(paths.change, "wip.ts"))).toBe(true);
    expect(existsSync(join(paths.unit, "README.md"))).toBe(true);
    expect(branches()).toEqual(["livespec/add-login--form", "main"]);
  });

  test("deleted folders beside an unreadable one: no folder and no branch is removed", async () => {
    const { change, paths } = await withUnit();
    const other = must(await ws.openUnit({ ...change, unit: "other" })).path;
    rmSync(other, { recursive: true });
    rmSync(paths.unit, { recursive: true });
    rmSync(join(paths.change, ".git"));
    expect(codeOf(await ws.removeChange(change))).toBe("dirty");
    expect(existsSync(join(paths.change, "README.md"))).toBe(true);
    expect(branches()).toHaveLength(4);
  });

  test("Damaged index needs force", async () => {
    const { change, paths } = await withUnit();
    const gitDir = gitSync(paths.change, env, "rev-parse", "--absolute-git-dir").trim();
    writeFileSync(join(gitDir, "index"), "damaged");
    const refused = await ws.removeChange(change);
    expect(codeOf(refused)).toBe("dirty");
    expect(!refused.ok && refused.error.message).toContain("index");
    expect(existsSync(join(paths.change, "README.md"))).toBe(true);
    expect(existsSync(join(paths.unit, "README.md"))).toBe(true);
    expect(branches()).toEqual(["livespec/add-login", "livespec/add-login--form", "main"]);
    must(await ws.removeChange(change, { force: true }));
    expect(existsSync(paths.change)).toBe(false);
    expect(branches()).toEqual(["main"]);
  });

  test("a locked change worktree is dirty and stays", async () => {
    const change = { ...ref, change: "add-login" };
    const { path } = must(await ws.openChange(change, { from: "main" }));
    gitSync(clone, env, "worktree", "lock", path);
    expect(must(await git.status(path)).clean).toBe(true);
    expect(codeOf(await ws.removeChange(change))).toBe("dirty");
    expect(existsSync(join(path, "README.md"))).toBe(true);
    expect(must(await git.listWorktrees(clone)).map((w) => w.path)).toEqual([clone, path]);
    expect(branches()).toEqual(["livespec/add-login", "main"]);
  });

  const LOCAL = ["-c", "protocol.file.allow=always"];

  /** Commits the initialised submodule `lib` in `dir`; `ignore` is its setting in `.gitmodules`. */
  async function addLib(dir: string, ignore?: "all" | "dirty"): Promise<string> {
    const library = join(base, "srv", "acme", `lib${counter}.git`);
    await server.seed(`acme/lib${counter}`, { "lib.ts": "l\n" });
    gitSync(dir, env, ...LOCAL, "submodule", "add", library, "lib");
    if (ignore !== undefined) {
      gitSync(dir, env, "config", "-f", ".gitmodules", "submodule.lib.ignore", ignore);
    }
    gitSync(dir, env, "add", "-A");
    gitSync(dir, env, "commit", "-m", "add lib");
    return join(dir, "lib");
  }

  /** A change with a clean worktree and a clean unit whose submodule has a commit never pushed. */
  async function withUnpushedSubmodule() {
    const opened = await withUnit();
    const lib = await addLib(opened.paths.unit);
    const sha = commit(lib, "lib.ts", "changed\n");
    gitSync(opened.paths.unit, env, "commit", "-am", "bump lib");
    expect(must(await git.status(opened.paths.unit))).toMatchObject({
      clean: true,
      hasSubmodules: true,
    });
    return { ...opened, lib, sha };
  }

  test("Unpushed commit in a submodule", async () => {
    const { change, unit, paths, lib, sha } = await withUnpushedSubmodule();
    for (const refused of [await ws.removeUnit(unit), await ws.removeChange(change)]) {
      expect(codeOf(refused)).toBe("dirty");
      expect(must(await git.listWorktrees(clone))).toHaveLength(3);
      expect(existsSync(paths.change)).toBe(true);
      expect(branches()).toHaveLength(3);
      expect(gitSync(lib, env, "cat-file", "-t", sha).trim()).toBe("commit");
    }
  });

  test("a clean unit is kept when the change worktree has an initialised submodule", async () => {
    const { change, paths } = await withUnit();
    await addLib(paths.change);
    expect(codeOf(await ws.removeChange(change))).toBe("dirty");
    expect(existsSync(paths.unit)).toBe(true);
    expect(branches()).toHaveLength(3);
  });

  test("a submodule whose repository lies in its own folder keeps the worktree", async () => {
    const { unit, paths } = await withUnit();
    const lib = join(paths.unit, "lib");
    mkdirSync(lib);
    gitSync(lib, env, "init", "--initial-branch=main");
    const sha = commit(lib, "lib.ts", "l\n");
    gitSync(paths.unit, env, "add", "lib");
    gitSync(paths.unit, env, "commit", "-m", "embed lib");
    expect(must(await git.status(paths.unit))).toMatchObject({ clean: true, hasSubmodules: true });
    expect(codeOf(await ws.removeUnit(unit))).toBe("dirty");
    expect(gitSync(lib, env, "cat-file", "-t", sha).trim()).toBe("commit");
  });

  test("a submodule that was deinitialised still keeps the worktree", async () => {
    const { unit, paths } = await withUnit();
    await addLib(paths.unit);
    gitSync(paths.unit, env, "submodule", "deinit", "-f", "lib");
    expect(must(await git.status(paths.unit))).toMatchObject({ clean: true, hasSubmodules: true });
    expect(codeOf(await ws.removeUnit(unit))).toBe("dirty");
    expect(existsSync(paths.unit)).toBe(true);
  });

  test("Submodule that is not initialised", async () => {
    const { change, unit, paths } = await withUnit();
    await addLib(paths.unit);
    must(await ws.mergeUnit(unit));
    must(await ws.removeUnit(unit, { force: true }));
    expect(must(await git.status(paths.change)).hasSubmodules).toBeUndefined();
    must(await ws.removeChange(change));
    expect(branches()).toEqual(["main"]);
  });

  test("a build output in a submodule with ignore = dirty blocks no step", async () => {
    const { change, unit, paths } = await withUnit();
    await addLib(paths.unit, "dirty");
    must(await ws.mergeUnit(unit));
    gitSync(paths.change, env, ...LOCAL, "submodule", "update", "--init");
    for (const dir of [paths.unit, paths.change]) {
      writeFileSync(join(dir, "lib", "out.js"), "built\n");
      writeFileSync(join(dir, "lib", "lib.ts"), "generated\n");
      expect(must(await git.status(dir)).clean).toBe(true);
    }
    commit(paths.unit, "form.ts", "f\n");
    must(await ws.mergeUnit(unit));
    const files = [{ path: "specs/a.md", content: "a\n" }];
    must(await ws.commitDirectory(change, { dir: "specs", files, message: "export" }));
    must(await ws.push(ref, { branch: "livespec/add-login", auth }));
    expect(await server.branchHead(`acme/${ref.repo}`, "livespec/add-login")).toBe(
      head(paths.change),
    );
  });

  test("Unsaved work in an ignored submodule", async () => {
    const { change, paths } = await withUnit();
    await addLib(paths.change, "all");
    const wip = join(paths.change, "lib", "wip.ts");
    writeFileSync(wip, "w\n");
    expect(status(paths.change)).toBe("");

    expect(codeOf(await ws.removeChange(change))).toBe("dirty");

    expect(existsSync(wip)).toBe(true);
    expect(existsSync(paths.unit)).toBe(true);
    expect(branches()).toHaveLength(3);
    must(await ws.removeChange(change, { force: true }));
    expect(branches()).toEqual(["main"]);
  });

  test("a deleted unit folder beside a damaged index stays registered", async () => {
    const { change, paths } = await withUnit();
    const gitDir = gitSync(paths.change, env, "rev-parse", "--absolute-git-dir").trim();
    writeFileSync(join(gitDir, "index"), "damaged");
    rmSync(paths.unit, { recursive: true });
    expect(codeOf(await ws.removeChange(change))).toBe("dirty");
    expect(must(await git.listWorktrees(clone))).toHaveLength(3);
    expect(branches()).toHaveLength(3);
  });

  test("application push succeeds despite the guard", async () => {
    const change = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    const sha = commit(change.path, "login.ts", "x\n");
    must(await ws.push(ref, { branch: "livespec/add-login", auth }));
    expect(await server.branchHead(`acme/${ref.repo}`, "livespec/add-login")).toBe(sha);
    expect(must(await git.getConfig(clone, "remote.origin.pushurl"))).toBe(GUARD);
    expect(readTree(join(clone, ".git"))).not.toContain(TOKEN);
  }, 30_000);

  test("diverged push is rejected", async () => {
    const change = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    commit(change.path, "login.ts", "x\n");
    must(await ws.push(ref, { branch: "livespec/add-login", auth }));
    const remote = await server.addCommit(`acme/${ref.repo}`, "livespec/add-login", {
      "other.ts": "y\n",
    });
    commit(change.path, "more.ts", "z\n");
    const result = await ws.push(ref, { branch: "livespec/add-login", auth });
    expect(codeOf(result)).toBe("rejected");
    if (!result.ok) expect(result.error.message).not.toContain(TOKEN);
    expect(await server.branchHead(`acme/${ref.repo}`, "livespec/add-login")).toBe(remote);
  }, 30_000);

  test("conflict is reported, not resolved", async () => {
    const change = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    const a = must(await ws.openUnit({ ...ref, change: "add-login", unit: "a" }));
    const b = must(await ws.openUnit({ ...ref, change: "add-login", unit: "b" }));
    commit(a.path, "x.ts", "a\n");
    commit(b.path, "x.ts", "b\n");
    must(await ws.mergeUnit({ ...ref, change: "add-login", unit: "a" }));
    const before = head(change.path);
    const result = await ws.mergeUnit({ ...ref, change: "add-login", unit: "b" });
    expect(codeOf(result)).toBe("conflict");
    if (!result.ok) expect(result.error.details?.["paths"]).toEqual(["x.ts"]);
    expect(head(change.path)).toBe(before);
    expect(status(change.path)).toBe("");
  }, 30_000);

  test("main clone follows the remote after a merge", async () => {
    const sha = await server.addCommit(`acme/${ref.repo}`, "main", { "new.txt": "n\n" });
    expect(must(await ws.fastForwardMain(ref, { branch: "main", auth }))).toBe(sha);
    const change = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    expect(change.head).toBe(sha);
    expect(existsSync(join(clone, "new.txt"))).toBe(true);
    expect(readTree(join(clone, ".git"))).not.toContain(TOKEN);
  }, 30_000);

  test("main clone on another branch", async () => {
    const main = head(clone, "main");
    gitSync(clone, env, "checkout", "-b", "tmp");
    await server.addCommit(`acme/${ref.repo}`, "main", { "new.txt": "n\n" });
    const result = await ws.fastForwardMain(ref, { branch: "main", auth });
    expect(codeOf(result)).toBe("failed");
    expect(head(clone, "main")).toBe(main);
    expect(head(clone, "tmp")).toBe(main);
  }, 30_000);

  test("dirty main clone is refused", async () => {
    const before = head(clone);
    await server.addCommit(`acme/${ref.repo}`, "main", { "new.txt": "n\n" });
    writeFileSync(join(clone, "README.md"), "changed\n");
    const result = await ws.fastForwardMain(ref, { branch: "main", auth });
    expect(codeOf(result)).toBe("dirty");
    expect(head(clone)).toBe(before);
  }, 30_000);

  test("symlinked projects root reopens worktrees", async () => {
    const real = makeTemp();
    const link = join(makeTemp(), "ls_projects");
    symlinkSync(real, link);
    await setup(link, `${repoName()}-link`);
    const first = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    const second = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    expect(second.path).toBe(first.path);
  }, 30_000);

  test("concurrent unit opens succeed", async () => {
    must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    const results = await Promise.all(
      ["a", "b", "c"].map((unit) => ws.openUnit({ ...ref, change: "add-login", unit })),
    );
    for (const r of results) must(r);
    const listed = must(await git.listWorktrees(clone));
    expect(
      listed.filter((w) => w.branch?.startsWith("livespec/add-login--") === true),
    ).toHaveLength(3);
  }, 30_000);

  test("main clone stays clean with open worktrees", async () => {
    must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    must(await ws.openUnit({ ...ref, change: "add-login", unit: "form" }));
    expect(status(clone)).toBe("");
    await server.addCommit(`acme/${ref.repo}`, "main", { "new.txt": "n\n" });
    must(await ws.fastForwardMain(ref, { branch: "main", auth }));
    expect(status(clone)).toBe("");
  }, 30_000);

  test("exclude is restored on reuse", async () => {
    const file = join(clone, ".git", "info", "exclude");
    writeFileSync(file, readFileSync(file, "utf8").replace(".worktrees/\n", ""));
    must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    must(await reopen());
    const lines = readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => l === ".worktrees/");
    expect(lines).toHaveLength(1);
    expect(status(clone)).toBe("");
  }, 30_000);

  test("plain folder is refused", async () => {
    const plain = { ...ref, repo: `${repoName()}-plain` };
    const dir = join(ref.root, "acme", plain.repo);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "note.txt"), "keep\n");
    const result = await ws.openProject(plain, { url: url(), auth });
    expect(codeOf(result)).toBe("exists");
    expect(readdirSync(dir)).toEqual(["note.txt"]);
  }, 30_000);

  test("skill links stay out of status", async () => {
    const change = must(await ws.openChange({ ...ref, change: "add-login" }, { from: "main" }));
    must(await ws.excludeSkillLinks(ref, [".agents/skills/"]));
    mkdirSync(join(change.path, ".agents", "skills"), { recursive: true });
    writeFileSync(join(change.path, ".agents", "skills", "link.md"), "s\n");
    expect(status(change.path)).toBe("");
  }, 30_000);

  test("Fetch of a dirty clone on another branch", async () => {
    gitSync(clone, env, "checkout", "-q", "-b", "work");
    writeFileSync(join(clone, "README.md"), "staged\n");
    gitSync(clone, env, "add", "README.md");
    writeFileSync(join(clone, "README.md"), "edited\n");
    writeFileSync(join(clone, "new.txt"), "new\n");
    const seen = () => [
      gitSync(clone, env, "symbolic-ref", "HEAD"),
      gitSync(clone, env, "for-each-ref", "refs/heads"),
      gitSync(clone, env, "ls-files", "--stage"),
      status(clone),
      readFileSync(join(clone, "README.md"), "utf8"),
    ];
    const before = seen();
    const sha = await server.addCommit(`acme/${ref.repo}`, "main", { "b.txt": "b\n" });
    expect((await git.readCommit(clone, sha)).ok).toBe(false);
    must(await ws.fetchMain(ref, { auth }));
    expect(must(await git.readCommit(clone, sha)).sha).toBe(sha);
    expect(seen()).toEqual(before);
  });

  test("Fetch with a changed origin", async () => {
    const asked: (string | null)[] = [];
    const listener = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) => {
        asked.push(request.headers.get("authorization"));
        return new Response("", { status: 401 });
      },
    });
    try {
      const at = `127.0.0.1:${listener.port}/x.git`;
      for (const changed of [`ssh://${at}`, `http://eve:pw@${at}`]) {
        gitSync(clone, env, "config", "remote.origin.url", changed);
        expect(codeOf(await ws.fetchMain(ref, { auth }))).toBe("invalid-name");
      }
      expect(asked).toEqual([]);
    } finally {
      await listener.stop(true);
    }
  });

  test("stored origin holds no token", async () => {
    expect(must(await git.getConfig(clone, "remote.origin.url"))).toBe(url());
    expect(readTree(join(clone, ".git"))).not.toContain(TOKEN);
  }, 30_000);

  test("wrong token leaves no clone", async () => {
    const other = { ...ref, repo: `${repoName()}-bad` };
    await server.seed(`acme/${other.repo}`, { "README.md": "x\n" });
    const result = await ws.openProject(other, {
      url: server.url(`acme/${other.repo}`),
      auth: { username: USER, token: "wrong-token-xyz" },
    });
    expect(codeOf(result)).toBe("unauthorized");
    if (!result.ok) expect(result.error.message).not.toContain("wrong-token-xyz");
    expect(existsSync(join(ref.root, "acme", other.repo))).toBe(false);
  }, 30_000);

  test("guard is set on clone and reuse", async () => {
    expect(must(await git.getConfig(clone, "remote.origin.pushurl"))).toBe(GUARD);
    gitSync(clone, env, "config", "--unset", "remote.origin.pushurl");
    must(await reopen());
    expect(must(await git.getConfig(clone, "remote.origin.pushurl"))).toBe(GUARD);
  }, 30_000);
});

describe("SpecsExport with real git", () => {
  const IDENTITY = {
    GIT_AUTHOR_NAME: "livespec",
    GIT_AUTHOR_EMAIL: "livespec@localhost",
    GIT_COMMITTER_NAME: "livespec",
    GIT_COMMITTER_EMAIL: "livespec@localhost",
  };
  const CHANGE = "add-limit";
  const SPEC = "### Requirement: Per-IP cap\n";
  let files: WorkingFile[];
  let logger: ReturnType<typeof recordingLogger>;
  let tracer: ReturnType<typeof recordingTracer>;
  let bus: InMemoryEventBus;
  let svc: SpecsExport;
  let changeRef: ChangeRef;
  let worktree: string;
  let xws: RepoWorkspace;

  beforeEach(async () => {
    counter += 1;
    await setup(join(makeTemp(), "ls_projects"), repoName());
    files = [{ path: "specs/rate-limit/spec.md", content: SPEC }];
    logger = recordingLogger();
    tracer = recordingTracer();
    bus = new InMemoryEventBus();
    const xgit = new GitCli({ logger: noopLogger, env: { ...env, ...IDENTITY } });
    xws = new RepoWorkspace({ git: xgit, logger, tracer, schemes: ["http:"] });
    changeRef = { ...ref, change: CHANGE };
    worktree = must(await xws.openChange(changeRef, { from: "main" })).path;
    svc = new SpecsExport({
      source: { render: async () => files },
      workspace: xws,
      bus,
      ids: new SequentialIdGenerator(),
      clock: new ManualClock(new Date("2026-12-08T00:00:00Z")),
      logger,
      tracer,
    });
  });

  const target = () => ({
    projectId: idOf("project", "project-1"),
    changeId: idOf("change", "change-1"),
    repo: changeRef,
  });
  const branch = `livespec/${CHANGE}`;

  test("application identity on the export commit", async () => {
    const sha = must(await svc.export(target()));
    expect(sha).not.toBeNull();
    const who = gitSync(worktree, env, "log", "-1", "--format=%an <%ae>|%cn <%ce>").trim();
    expect(who).toBe("livespec <livespec@localhost>|livespec <livespec@localhost>");
  }, 30_000);

  test("pull request diff shows the spec changes", async () => {
    const { exported } = must(await svc.exportAndPush(target(), { auth }));
    expect(exported).not.toBeNull();
    expect(gitSync(worktree, env, "log", "-1", "--format=%s").trim()).toBe(
      `docs(specs): export ${CHANGE}`,
    );
    expect(await server.branchHead(`acme/${ref.repo}`, branch)).toBe(exported);
    const fresh = join(makeTemp(), "fresh");
    must(await git.clone(url(), fresh, auth));
    const diff = gitSync(fresh, env, "diff", "origin/main", `origin/${branch}`, "--", "specs/");
    expect(diff).toContain("Per-IP cap");
  }, 30_000);

  test("unchanged docs still push", async () => {
    const first = must(await svc.export(target()));
    expect(first).not.toBeNull();
    const code = commit(worktree, "src/a.ts", "a\n");
    const result = must(await svc.exportAndPush(target(), { auth }));
    expect(result.exported).toBeNull();
    expect(await server.branchHead(`acme/${ref.repo}`, branch)).toBe(code);
  }, 30_000);

  test("dirty change worktree is refused", async () => {
    commit(worktree, "src/a.ts", "a\n");
    const before = head(worktree);
    writeFileSync(join(worktree, "src", "a.ts"), "changed\n");
    expect(codeOf(await svc.export(target()))).toBe("dirty");
    gitSync(worktree, env, "checkout", "--", "src/a.ts");
    writeFileSync(join(worktree, "notes.txt"), "n\n");
    expect(codeOf(await svc.export(target()))).toBe("dirty");
    expect(head(worktree)).toBe(before);
  }, 30_000);

  test("excluded files do not block the export", async () => {
    must(await xws.excludeSkillLinks(ref, [".agents/skills/"]));
    mkdirSync(join(worktree, ".agents", "skills"), { recursive: true });
    writeFileSync(join(worktree, ".agents", "skills", "link.md"), "s\n");
    expect(must(await svc.export(target()))).not.toBeNull();
  }, 30_000);

  test("token never logged on export and push", async () => {
    must(await svc.exportAndPush(target(), { auth }));
    expect(logger.entries.some((e) => e.msg === "specs.exported")).toBe(true);
    const names = tracer.spans.map((s) => s.name);
    expect(names).toContain("specs.export");
    expect(names).toContain("specs.exportAndPush");
    expect(JSON.stringify(logger.entries)).not.toContain(TOKEN);
    expect(JSON.stringify(tracer.spans)).not.toContain(TOKEN);
  }, 30_000);

  test("token never logged when the push fails", async () => {
    const bad = { username: USER, token: "wrong-token-xyz" };
    const result = await svc.exportAndPush(target(), { auth: bad });
    expect(codeOf(result)).toBe("unauthorized");
    expect(tracer.spans.map((s) => s.name)).toContain("specs.exportAndPush");
    const recorded = JSON.stringify([logger.entries, tracer.spans]);
    expect(recorded).not.toContain("wrong-token-xyz");
    expect(recorded).not.toContain(TOKEN);
    if (!result.ok) {
      expect(result.error.message).not.toContain("wrong-token-xyz");
      expect(JSON.stringify(result.error)).not.toContain("wrong-token-xyz");
    }
  }, 30_000);
});
