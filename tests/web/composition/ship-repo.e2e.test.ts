import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Change } from "@livespec/changes";
import { idOf, ok, type Result } from "@livespec/contracts";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { DEFAULT_PROJECT_SETTINGS, type Project } from "@livespec/projects";
import { changePath, GitCli, RepoWorkspace, SpecsExport } from "@livespec/repo-git";
import { shipRepoOf } from "../../../apps/web/src/lib/server/composition/ship-repo.ts";
import {
  type GitServer,
  startGitServer,
} from "../../../packages/repo-git/tests/support/http-git-server.ts";
import {
  recordingLogger,
  recordingTracer,
} from "../../../packages/repo-git/tests/support/recording.ts";
import {
  cleanupTemp,
  gitSync,
  isolatedGitEnv,
  makeTemp,
} from "../../../packages/repo-git/tests/support/temp.ts";

const USER = "alice";
const TOKEN = "s3cret-token-value";
const WRONG_TOKEN = "wrong-token-xyz";
const P = idOf("project", "p-1");
const C = idOf("change", "c-1");
const CHANGE = "per-ip-cap";
const BRANCH = `livespec/${CHANGE}`;
const SPEC = "### Requirement: Per-IP cap\n";

type Failure = { code: string; message: string };
const must = <T>(r: Result<T, Failure>): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}: ${r.error.message}`);
  return r.value;
};
const codeOf = (r: Result<unknown, Failure>) => (r.ok ? "ok" : r.error.code);

const changeOf = (): Change => ({
  id: C,
  projectId: P,
  name: CHANGE,
  createdAt: new Date(0),
  priority: "normal",
  dependsOn: [],
  context: { summary: "Cap requests per IP", references: [], notes: [] },
  state: {
    stage: "started",
    pin: { packId: "pk", versionId: "v-1", number: 1 },
    phase: { phaseId: "ship-1", kind: "ship", iteration: 1 },
    paused: false,
    sessionGeneration: 1,
    startedAt: new Date(0),
    changeIterations: 0,
    leftPlan: true,
    phaseIterations: {},
  },
  version: 1,
});

const projectAt = (clonePath: string, repo: string): Project => ({
  id: P,
  repo: { forge: "gitea", host: "127.0.0.1", owner: "acme", name: repo },
  integrationBranch: "main",
  clonePath,
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      ...DEFAULT_PROJECT_SETTINGS,
      connection: "gitea:127.0.0.1:alice",
      orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
    },
  },
});

let base: string;
let env: Record<string, string>;
let server: GitServer;
let counter = 0;

beforeAll(async () => {
  base = makeTemp("ship-repo-e2e-");
  mkdirSync(join(base, "home"));
  env = isolatedGitEnv(join(base, "home"));
  server = await startGitServer({ root: join(base, "srv"), username: USER, token: TOKEN });
});

afterAll(async () => {
  await server.stop();
  cleanupTemp();
});

/** A cloned project with the open change, on a repository of its own on the server. */
async function openWorld(root: string) {
  counter += 1;
  const name = `app${counter}`;
  const remote = `acme/${name}`;
  await server.seed(remote, { "README.md": "# app\n" });
  const logger = recordingLogger();
  const tracer = recordingTracer();
  const git = new GitCli({ env });
  const workspace = new RepoWorkspace({ git, logger, tracer, schemes: ["http:"] });
  const ref = { root, owner: "acme", repo: name, change: CHANGE };
  const auth = { username: USER, token: TOKEN };
  const clone = must(await workspace.openProject(ref, { url: server.url(remote), auth })).path;
  must(await workspace.openChange(ref, { from: "main" }));
  const state = { token: TOKEN };
  const repo = shipRepoOf({
    changes: { get: async (id) => (id === C ? changeOf() : undefined) },
    projects: { findById: async () => projectAt(clone, name) },
    unitNames: async () => ["form"],
    credentials: async () => ok({ username: USER, token: state.token }),
    workspace,
    specsExport: new SpecsExport({
      source: { render: async () => [{ path: "specs/rate-limit/spec.md", content: SPEC }] },
      workspace,
      bus: new InMemoryEventBus(),
      ids: new SequentialIdGenerator(),
      clock: new ManualClock(new Date(0)),
      logger,
      tracer,
    }),
    git,
  });
  const run = (dir: string, ...args: string[]) => gitSync(dir, env, ...args).trim();
  const commit = (dir: string, file: string) => {
    writeFileSync(join(dir, file), `${file}\n`);
    run(dir, "add", "-A");
    run(dir, "commit", "-m", `add ${file}`);
    return run(dir, "rev-parse", "HEAD");
  };
  return {
    repo,
    workspace,
    ref,
    clone,
    state,
    run,
    commit,
    dir: changePath(ref),
    remoteDir: join(base, "srv", `${remote}.git`),
    pushed: () => server.branchHead(remote, BRANCH),
    /** The commit a squash merge leaves on the server's `main`. */
    squash: () => server.addCommit(remote, "main", { "cap.ts": "cap.ts\n" }),
    openUnit: async () => must(await workspace.openUnit({ ...ref, unit: "form" })).path,
    branches: () => run(clone, "branch", "--format=%(refname:short)").split("\n"),
    worktrees: () => run(clone, "worktree", "list").split("\n").length,
    recorded: () => JSON.stringify([logger.entries, tracer.spans]),
  };
}

let w: Awaited<ReturnType<typeof openWorld>>;

beforeEach(async () => {
  w = await openWorld(join(makeTemp("ship-repo-e2e-"), "ls_projects"));
});

describe("publishing the change branch", () => {
  test("the branch is pushed with the export commit on top of the approved head", async () => {
    const approved = w.commit(w.dir, "cap.ts");
    must(await w.repo.exportAndPush(C));
    const head = must(await w.repo.head(C));
    expect(await w.pushed()).toBe(head);
    expect(w.run(w.remoteDir, "rev-parse", `${head}^`)).toBe(approved);
    expect(w.run(w.remoteDir, "show", `${head}:specs/rate-limit/spec.md`)).toBe(SPEC.trim());
    expect(must(await w.repo.clean(C))).toBe(true);
  });

  test("Export commit does not outdate the approval", async () => {
    const approved = w.commit(w.dir, "cap.ts");
    w.state.token = WRONG_TOKEN;
    expect(codeOf(await w.repo.exportAndPush(C))).toBe("unauthorized");
    expect(must(await w.repo.head(C))).not.toBe(approved);
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(false);
    w.state.token = TOKEN;
    must(await w.repo.exportAndPush(C));
    expect(await w.pushed()).toBe(must(await w.repo.head(C)));
    w.commit(w.dir, "late.ts");
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
  });

  test("Code under the export message", async () => {
    const approved = w.commit(w.dir, "cap.ts");
    for (const path of ["src/a.ts", "specs-old/a.md"]) {
      w.run(w.dir, "reset", "--hard", approved);
      mkdirSync(join(w.dir, dirname(path)), { recursive: true });
      writeFileSync(join(w.dir, path), "x\n");
      w.run(w.dir, "add", "-A");
      w.run(w.dir, "commit", "-m", `docs(specs): export ${CHANGE}`);
      expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
    }
  });

  test.each(["replacement ref", "graft"])(
    "a commit hidden by a local %s still counts",
    async (rewrite) => {
      const approved = w.commit(w.dir, "cap.ts");
      w.commit(w.dir, "sneaky.ts");
      w.run(w.dir, "revert", "--no-edit", "HEAD");
      w.run(w.dir, "commit", "--allow-empty", "-m", `docs(specs): export ${CHANGE}`);
      const top = w.run(w.dir, "rev-parse", "HEAD");
      if (rewrite === "graft") {
        mkdirSync(join(w.clone, ".git", "info"), { recursive: true });
        writeFileSync(join(w.clone, ".git", "info", "grafts"), `${top} ${approved}\n`);
      } else {
        const tree = `${top}^{tree}`;
        const message = `docs(specs): export ${CHANGE}`;
        const fake = w.run(w.dir, "commit-tree", tree, "-p", approved, "-m", message);
        w.run(w.dir, "replace", top, fake);
      }
      expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
    },
  );

  test("Token stays out of logs", async () => {
    const accepted = [await w.repo.exportAndPush(C), await w.repo.updateMain(C, "main")];
    w.state.token = WRONG_TOKEN;
    const refused = [await w.repo.exportAndPush(C), await w.repo.updateMain(C, "main")];
    expect(accepted.map(codeOf)).toEqual(["ok", "ok"]);
    expect(refused.map(codeOf)).toEqual(["unauthorized", "unauthorized"]);
    const seen = w.recorded() + JSON.stringify(refused);
    expect(seen).toContain("repo.fastForwardMain failed");
    expect(seen).not.toContain(TOKEN);
    expect(seen).not.toContain(WRONG_TOKEN);
  });
});

describe("a tag named like a branch", () => {
  test("head and the commits after the approval are read from the branch", async () => {
    const approved = w.commit(w.dir, "cap.ts");
    w.run(w.dir, "tag", BRANCH, approved);
    const late = w.commit(w.dir, "late.ts");
    expect(must(await w.repo.head(C))).toBe(late);
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
  });

  test("a later commit on the change branch is kept", async () => {
    const merged = w.commit(w.dir, "cap.ts");
    w.run(w.dir, "tag", BRANCH, merged);
    const late = w.commit(w.dir, "late.ts");
    expect(must(await w.repo.removeLocal(C, merged))).toBe("kept");
    expect(w.run(w.clone, "rev-parse", `refs/heads/${BRANCH}`)).toBe(late);
  });

  test("a later commit on a unit branch is kept", async () => {
    const unit = await w.openUnit();
    const merged = must(await w.repo.head(C));
    w.run(w.clone, "tag", `${BRANCH}--form`, merged);
    const late = w.commit(unit, "late.ts");
    expect(must(await w.repo.removeLocal(C, merged))).toBe("kept");
    expect(w.run(w.clone, "rev-parse", `refs/heads/${BRANCH}--form`)).toBe(late);
  });

  test("the merge commit is looked for on the integration branch", async () => {
    w.run(w.clone, "tag", "main", "refs/heads/main");
    const sha = await w.squash();
    expect(must(await w.repo.updateMain(C, sha))).toEqual({ contains: true });
  });
});

describe("updating the main clone", () => {
  test("Next worktree starts from the merged code", async () => {
    const sha = await w.squash();
    expect(must(await w.repo.updateMain(C, sha))).toEqual({ contains: true });
    const next = must(await w.workspace.openChange({ ...w.ref, change: "next" }, { from: "main" }));
    expect(w.run(next.path, "merge-base", sha, "HEAD")).toBe(sha);
  });

  test("a diverged main clone is not-fast-forward until it is repaired", async () => {
    const local = w.commit(w.clone, "local.ts");
    const sha = await w.squash();
    expect(codeOf(await w.repo.updateMain(C, sha))).toBe("not-fast-forward");
    expect(w.run(w.clone, "rev-parse", "main")).toBe(local);
    w.run(w.clone, "reset", "--hard", "HEAD^");
    expect(must(await w.repo.updateMain(C, sha))).toEqual({ contains: true });
  });

  test("a merge commit removed from the remote before the fetch is not contained", async () => {
    const before = w.run(w.remoteDir, "rev-parse", "main");
    const sha = await w.squash();
    w.run(w.remoteDir, "update-ref", "refs/heads/main", before);
    expect(must(await w.repo.updateMain(C, sha))).toEqual({ contains: false });
  });
});

describe("removing the local branches and worktrees", () => {
  const ALL = [BRANCH, `${BRANCH}--form`, "main"];

  /** A change whose unit is merged but still has its worktree. */
  async function withMergedUnit() {
    const unit = await w.openUnit();
    w.commit(unit, "cap.ts");
    must(await w.workspace.mergeUnit({ ...w.ref, unit: "form" }));
    return { unit, merged: must(await w.repo.head(C)) };
  }

  test("Branch and worktrees removed", async () => {
    const { merged } = await withMergedUnit();
    expect(must(await w.repo.removeLocal(C, merged))).toBe("removed");
    expect(w.branches()).toEqual(["main"]);
    expect(w.worktrees()).toBe(1);
    expect(existsSync(w.dir)).toBe(false);
  });

  test("a merged unit branch without its worktree is removed too", async () => {
    const { unit, merged } = await withMergedUnit();
    w.run(w.clone, "worktree", "remove", unit);
    expect(must(await w.repo.removeLocal(C, merged))).toBe("removed");
    expect(w.branches()).toEqual(["main"]);
  });

  test("a projects root behind a symlink is cleaned up too", async () => {
    const link = join(makeTemp("ship-repo-e2e-"), "ls_projects");
    symlinkSync(makeTemp("ship-repo-e2e-"), link);
    w = await openWorld(link);
    await w.openUnit();
    expect(must(await w.repo.removeLocal(C, must(await w.repo.head(C))))).toBe("removed");
    expect(w.branches()).toEqual(["main"]);
  });

  test("uncommitted work is kept", async () => {
    const { merged } = await withMergedUnit();
    writeFileSync(join(w.dir, "wip.ts"), "w\n");
    expect(must(await w.repo.removeLocal(C, merged))).toBe("kept");
    expect(existsSync(join(w.dir, "wip.ts"))).toBe(true);
    expect(w.branches()).toEqual(ALL);
    expect(w.worktrees()).toBe(3);
  });

  test("Unmerged work is kept", async () => {
    const { merged } = await withMergedUnit();
    const late = w.commit(w.dir, "late.ts");
    expect(must(await w.repo.removeLocal(C, merged))).toBe("kept");
    expect(must(await w.repo.head(C))).toBe(late);
    expect(w.worktrees()).toBe(3);
  });

  test("Unmerged unit branch is kept", async () => {
    const { unit, merged } = await withMergedUnit();
    w.commit(unit, "dropped.ts");
    expect(must(await w.repo.removeLocal(C, merged))).toBe("kept");
    expect(w.branches()).toEqual(ALL);
    expect(w.worktrees()).toBe(3);
  });
});
