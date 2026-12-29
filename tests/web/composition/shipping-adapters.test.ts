import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Change, ChangeState } from "@livespec/changes";
import {
  domainError,
  err,
  idOf,
  ok,
  type ForgePort,
  type GitAuth,
  type ProjectId,
} from "@livespec/contracts";
import {
  InMemoryForge,
  InMemoryGit,
  ManualClock,
  SequentialIdGenerator,
  InMemoryEventBus,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import {
  createDocsRepository,
  createDurableDocs,
  docsMigrations,
  fixedSpecConcurrency,
} from "@livespec/durable-docs";
import type { Connection } from "@livespec/forge";
import { DEFAULT_PROJECT_SETTINGS, type Project } from "@livespec/projects";
import { changePath, GitCli, RepoWorkspace, SpecsExport, unitPath } from "@livespec/repo-git";
import type { Request } from "@livespec/requests";
import { createTestStore } from "@livespec/store/testing";
import {
  projectCredentialsOf,
  shipRepoOf,
} from "../../../apps/web/src/lib/server/composition/ship-repo.ts";
import {
  shipChangesOf,
  shipDocsCheckOf,
  shipDocsOf,
  shipForgeOf,
  shipGatesOf,
} from "../../../apps/web/src/lib/server/composition/shipping-adapters.ts";
import type { AppDatabase } from "../../../apps/web/src/lib/server/composition/tokens.ts";

const P = idOf("project", "p-1");
const P2 = idOf("project", "p-2");
const C = idOf("change", "c-1");
const REF = { root: "/r", owner: "acme", repo: "api", change: "per-ip-cap" };
const CLONE = "/r/acme/api";
const BRANCH = "livespec/per-ip-cap";
const URL = "https://github.com/acme/api.git";
const AUTH: GitAuth = { username: "octo", token: "tok-octo" };

type Res<T> = { ok: true; value: T } | { ok: false; error: { code: string } };
const must = <T>(r: Res<T>): T => {
  if (!r.ok) throw new Error(`unexpected ${r.error.code}`);
  return r.value;
};
const codeOf = (r: Res<unknown>) => (r.ok ? "ok" : r.error.code);
const unused = (): never => {
  throw new Error("unused");
};

const startedIn = (kind: "build" | "ship"): ChangeState => ({
  stage: "started",
  pin: { packId: "pk", versionId: "v-1", number: 1 },
  phase: { phaseId: `${kind}-1`, kind, iteration: 2 },
  paused: false,
  mainSessionOpened: false,
  startedAt: new Date(0),
  changeIterations: 0,
  leftPlan: true,
  phaseIterations: {},
});

const changeOf = (patch: Partial<Change> = {}): Change => ({
  id: C,
  projectId: P,
  name: "per-ip-cap",
  createdAt: new Date(0),
  priority: "normal",
  dependsOn: [],
  context: { summary: "Cap requests per IP", references: [], notes: [] },
  state: startedIn("ship"),
  version: 4,
  ...patch,
});

const projectOf = (patch: Partial<Project> = {}): Project => ({
  id: P,
  repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
  integrationBranch: "main",
  clonePath: CLONE,
  createdAt: new Date(0),
  settings: {
    version: 1,
    value: {
      ...DEFAULT_PROJECT_SETTINGS,
      connection: "github:github.com:octo",
      orchestratorModel: { agentId: idOf("agent", "a"), modelId: "m" },
    },
  },
  ...patch,
});

describe("shipChangesOf", () => {
  const over = (stored: readonly Change[], projects: readonly Project[] = [projectOf()]) =>
    shipChangesOf({
      changes: {
        get: async (id) => stored.find((c) => c.id === id),
        byProject: async (p) => stored.filter((c) => c.projectId === p),
        openByProject: async (p) =>
          stored.filter((c) => c.projectId === p && c.state.stage !== "closed"),
      },
      projects: { list: async () => projects },
      service: unused,
    });

  test("a change is read with its phase, summary and origin", async () => {
    const changes = over([changeOf({ shapingId: idOf("shaping", "s-1") })]);
    expect(await changes.get(C)).toEqual({
      id: C,
      projectId: P,
      name: "per-ip-cap",
      summary: "Cap requests per IP",
      fromShaping: true,
      version: 4,
      stage: "started",
      phase: { id: "ship-1", kind: "ship", iteration: 2 },
    });
    expect(await changes.get(idOf("change", "gone"))).toBeUndefined();
  });

  test("closed and not started changes of the project are listed with their stage", async () => {
    const closed = (n: string, outcome: "merged" | "abandoned"): Change =>
      changeOf({
        id: idOf("change", n),
        state: {
          stage: "closed",
          outcome: outcome === "merged" ? { kind: "merged", sha: "abc" } : { kind: "abandoned" },
          closedAt: new Date(1),
        },
      });
    const waiting = changeOf({ id: idOf("change", "w"), state: { stage: "not-started" } });
    const listed = await over([closed("m", "merged"), closed("a", "abandoned"), waiting]).ofProject(
      P,
    );
    expect(listed.map((c) => [c.id as string, c.stage, "phase" in c, c.fromShaping])).toEqual([
      ["m", "merged", false, false],
      ["a", "abandoned", false, false],
      ["w", "not-started", false, false],
    ]);
  });

  test("inShip lists the ship phase changes of every project", async () => {
    const other = changeOf({ id: idOf("change", "c-2"), projectId: P2 });
    const building = changeOf({ id: idOf("change", "c-3"), state: startedIn("build") });
    const changes = over([changeOf(), other, building], [projectOf(), projectOf({ id: P2 })]);
    expect((await changes.inShip()).map((c) => c.id)).toEqual([C, other.id]);
  });

  test("the changes service is resolved on first use and its refusal is passed on", async () => {
    let resolved = 0;
    const issue = { source: "gate", code: "gate-not-approved", message: "m", subject: "ship" };
    const changes = shipChangesOf({
      changes: { get: unused, byProject: unused, openByProject: unused },
      projects: { list: unused },
      service: () => {
        resolved += 1;
        return {
          mergeIssues: async () => ok([issue]),
          recordMerge: async (_id, sha) =>
            sha === "good" ? ok(changeOf()) : err(domainError("phase-incomplete", "no")),
        };
      },
    });
    expect(resolved).toBe(0);
    expect(must(await changes.mergeIssues(C))).toMatchObject([
      { code: "gate-not-approved", subject: "ship" },
    ]);
    expect(await changes.recordMerge(C, "good")).toEqual(ok(undefined));
    expect(codeOf(await changes.recordMerge(C, "bad"))).toBe("phase-incomplete");
  });
});

describe("shipGatesOf", () => {
  const gate = (id: string, kind: Request["kind"], state: Request["state"]): Request => ({
    id: idOf("request", id),
    projectId: P,
    kind,
    subject: { kind: "change", changeId: C },
    origin: {},
    content: {
      ask: "Ship?",
      whyNow: "ready",
      evidence: [],
      options: [],
      ifNotAnswered: { blocking: true, onLater: "waits" },
      briefing: [],
      allowOwnAnswer: false,
    },
    state,
    round: 1,
    revision: 1,
    version: 1,
    openedAt: new Date(0),
  });
  const answered = (optionId: string): Request["state"] => ({
    stage: "answered",
    answer: { optionId, notes: "", comments: [], at: new Date(0), actor: "user" },
  });
  const over = (gates: readonly Request[]) => shipGatesOf({ gates: async () => gates });

  test("the newest approved Ship gate counts", async () => {
    const gates = over([
      gate("r-1", "ship-gate", answered("approve")),
      gate("r-2", "ship-gate", answered("approve")),
      gate("r-3", "ship-gate", { stage: "open", awaitingRevision: false }),
      gate("r-4", "ship-gate", { stage: "withdrawn", reason: "x", at: new Date(0) }),
      gate("r-5", "plan-gate", answered("approve")),
    ]);
    expect(await gates.approved(C, "ship", 1)).toBe(idOf("request", "r-2"));
  });

  test("no approved Ship gate gives nothing", async () => {
    expect(await over([]).approved(C, "ship", 1)).toBeUndefined();
    const own = over([gate("r-1", "ship-gate", answered("own"))]);
    expect(await own.approved(C, "ship", 1)).toBeUndefined();
  });
});

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(disposers.splice(0).map((dispose) => dispose()));
});

async function docsWorld(mode: "lock" | "detect" = "lock") {
  const store = await createTestStore<AppDatabase>({ modules: [docsMigrations] });
  disposers.push(() => store.dispose());
  const clock = new ManualClock(new Date(0));
  const docs = createDurableDocs({
    repo: createDocsRepository(store.db, clock),
    concurrency: fixedSpecConcurrency(mode),
    clock,
    ids: new SequentialIdGenerator(),
    logger: noopLogger,
    tracer: noopTracer,
    bus: new InMemoryEventBus(),
  });
  const add = async (changeId: typeof C, kind: string, content: unknown) =>
    must(await docs.writeDelta({ projectId: P, changeId, op: "add", kind, content })).itemId;
  const requirement = (capabilityId: string, name: string, withScenario = true) => ({
    capabilityId,
    name,
    text: "It SHALL cap.",
    // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
    scenarios: withScenario ? [{ name: "Over", when: ["too many"], then: ["refused"] }] : [],
  });
  return { docs, add, requirement };
}
const SEED = idOf("change", "seed");
const capability = (name: string) => ({ name, purpose: "Caps requests.", paths: ["src/**"] });

describe("shipDocsOf", () => {
  test("one line per operation, with the name of a removed item from the living docs", async () => {
    const { docs, add, requirement } = await docsWorld();
    const cap = await add(SEED, "capability", capability("rate-limits"));
    const term = await add(SEED, "glossary-term", { term: "Cap", definition: "A limit." });
    must(await docs.applyOnMerge(P, SEED));
    await add(C, "requirement", requirement(cap, "Per-IP cap"));
    const target = { projectId: P, changeId: C };
    must(
      await docs.writeDelta({
        ...target,
        op: "change",
        itemId: cap,
        content: capability("rate-limit"),
      }),
    );
    must(await docs.writeDelta({ ...target, op: "remove", itemId: term }));
    await add(C, "product", { text: "secret product text" });

    expect(await shipDocsOf(docs).deltaLines(P, C)).toEqual([
      "- Added requirement: Per-IP cap",
      "- Changed capability: rate-limit",
      "- Removed glossary term: Cap",
      "- Added product",
    ]);
  });

  test("a change without a delta has no line", async () => {
    const { docs } = await docsWorld();
    expect(await shipDocsOf(docs).deltaLines(P, C)).toEqual([]);
  });
});

describe("shipDocsCheckOf", () => {
  const phaseOf = (kind: "build" | "ship") => ({
    change: changeOf(),
    phase: { id: kind, kind, gate: "human" as const, checks: [] },
    iteration: 1,
  });

  test("Invalid docs block the merge", async () => {
    const { docs, add, requirement } = await docsWorld();
    const cap = await add(C, "capability", capability("rate-limit"));
    const item = await add(C, "requirement", requirement(cap, "Per-IP cap", false));
    expect(await shipDocsCheckOf(docs).issues(phaseOf("ship"))).toEqual([
      {
        source: "durable-docs",
        code: "invalid-docs",
        message: 'requirement "Per-IP cap" has no scenario',
        subject: item,
      },
    ]);
  });

  test("Other phases are not checked", async () => {
    const { docs, add, requirement } = await docsWorld();
    const cap = await add(C, "capability", capability("rate-limit"));
    await add(C, "requirement", requirement(cap, "Per-IP cap", false));
    expect(await shipDocsCheckOf(docs).issues(phaseOf("build"))).toEqual([]);
  });

  test("each conflict of the delta is one issue naming the item", async () => {
    const { docs, add } = await docsWorld("detect");
    const term = await add(SEED, "glossary-term", { term: "Cap", definition: "A limit." });
    must(await docs.applyOnMerge(P, SEED));
    const rewrite = (changeId: typeof C) =>
      docs.writeDelta({
        projectId: P,
        changeId,
        op: "change",
        itemId: term,
        content: { term: "Cap", definition: `By ${changeId}.` },
      });
    const other = idOf("change", "other");
    must(await rewrite(C));
    must(await rewrite(other));
    must(await docs.applyOnMerge(P, other));
    expect(await shipDocsCheckOf(docs).issues(phaseOf("ship"))).toEqual([
      {
        source: "durable-docs",
        code: "spec-conflict",
        message: `the delta is based on version 1 of ${term}, now at version 2`,
        subject: term,
      },
    ]);
  });
});

const CONNECTION: Connection = {
  ref: "github:github.com:octo",
  forge: "github",
  host: "github.com",
  user: "octo",
  connectedAt: new Date(0),
};

describe("projectCredentialsOf", () => {
  const over = (
    connection: Connection | undefined,
    token: ReturnType<typeof ok<string>> | ReturnType<typeof err<ReturnType<typeof domainError>>>,
  ) => {
    const asked: string[] = [];
    const credentials = projectCredentialsOf({
      connections: {
        get: async () =>
          connection === undefined ? err(domainError("not-found", "gone")) : ok(connection),
      },
      tokens: {
        token: async (c) => {
          asked.push(c.ref);
          return token as never;
        },
      },
    });
    return { credentials, asked };
  };

  test("the token is read at each call", async () => {
    const { credentials, asked } = over(CONNECTION, ok("tok-octo"));
    expect(must(await credentials(projectOf()))).toEqual(AUTH);
    must(await credentials(projectOf()));
    expect(asked).toHaveLength(2);
  });

  test("a disconnected connection is an error, never not-found", async () => {
    const { credentials } = over(undefined, ok("t"));
    expect(codeOf(await credentials(projectOf()))).toBe("unavailable");
  });

  test("a connection of another host never gives its token", async () => {
    const { credentials, asked } = over({ ...CONNECTION, host: "ghe.example" }, ok("t"));
    expect(codeOf(await credentials(projectOf()))).toBe("unavailable");
    expect(asked).toEqual([]);
  });

  test("a login that is gone is an error, never not-found", async () => {
    const { credentials } = over(CONNECTION, err(domainError("not-found", "no login")));
    expect(codeOf(await credentials(projectOf()))).toBe("unauthorized");
  });
});

describe("shipForgeOf", () => {
  const repo = { host: "github.com", owner: "acme", name: "api" };
  const inner: ForgePort = new InMemoryForge({ marker: "m", clock: new ManualClock(new Date(0)) });
  const over = (o: { project?: Project; forgeCode?: string; credentialCode?: string }) =>
    shipForgeOf({
      projects: { findById: async (id: ProjectId) => (id === P ? o.project : undefined) },
      forge: {
        forProject: async () =>
          o.forgeCode === undefined
            ? ok({ forge: inner, repo })
            : err(domainError(o.forgeCode as "unavailable", "no")),
      },
      credentials: async () =>
        o.credentialCode === undefined
          ? ok(AUTH)
          : err(domainError(o.credentialCode as "unavailable", "no")),
    }).forProject(P);

  test("the forge comes with the integration branch of the project", async () => {
    const target = must(await over({ project: projectOf({ integrationBranch: "develop" }) }));
    expect(target).toEqual({ forge: inner, repo, base: "develop" });
  });

  test("only a removed project is not-found", async () => {
    expect(codeOf(await over({}))).toBe("not-found");
    expect(codeOf(await over({ project: projectOf(), forgeCode: "unavailable" }))).toBe(
      "unavailable",
    );
    expect(codeOf(await over({ project: projectOf(), credentialCode: "unauthorized" }))).toBe(
      "unauthorized",
    );
  });
});

describe("shipRepoOf", () => {
  async function world(o: { units?: readonly string[] } = {}) {
    const git = new InMemoryGit();
    git.createRemote(URL, { "README.md": "x" }, AUTH);
    const deps = {
      git,
      logger: noopLogger,
      tracer: noopTracer,
      bus: new InMemoryEventBus(),
      clock: new ManualClock(new Date(0)),
      ids: new SequentialIdGenerator(),
    };
    const workspace = new RepoWorkspace(deps);
    must(await workspace.openProject(REF, { url: URL, auth: AUTH }));
    must(await workspace.openChange(REF, { from: "main" }));
    const state: { project: Project | undefined; connected: boolean; exports: string } = {
      project: projectOf(),
      connected: true,
      exports: "v1",
    };
    const repo = shipRepoOf({
      changes: { get: async (id) => (id === C ? changeOf() : undefined) },
      projects: { findById: async () => state.project },
      unitNames: async () => o.units ?? [],
      credentials: async () =>
        state.connected ? ok(AUTH) : err(domainError("unavailable", "not connected")),
      workspace,
      specsExport: new SpecsExport({
        ...deps,
        workspace,
        source: { render: async () => [{ path: "specs/a.md", content: state.exports }] },
      }),
      git,
    });
    const commit = async (dir: string, file: string, message = `add ${file}`) => {
      await git.writeFile(dir, file, file);
      return must(await git.commitAll(dir, { message })).sha;
    };
    const unit = async (name: string) => {
      must(await workspace.openUnit({ ...REF, unit: name }));
      return unitPath({ ...REF, unit: name });
    };
    /** A second clone, acting as another user of the remote. */
    const other = async () => {
      must(await git.clone(URL, "/other", AUTH));
      return "/other";
    };
    const local = async () => ({
      worktrees: must(await git.listWorktrees(CLONE)).map((w) => w.branch),
      head: codeOf(await git.resolveRef(CLONE, BRANCH)),
    });
    return { git, workspace, repo, state, commit, unit, other, local, dir: changePath(REF) };
  }

  test("head is the change branch, without its worktree too", async () => {
    const w = await world();
    const sha = await w.commit(w.dir, "a.ts");
    must(await w.git.removeWorktree(CLONE, w.dir));
    expect(must(await w.repo.head(C))).toBe(sha);
    must(await w.git.deleteBranch(CLONE, BRANCH));
    expect(codeOf(await w.repo.head(C))).toBe("not-found");
    expect(codeOf(await w.repo.head(idOf("change", "nope")))).toBe("not-found");
  });

  test("clean tells an uncommitted change of the worktree", async () => {
    const w = await world();
    expect(must(await w.repo.clean(C))).toBe(true);
    await w.git.writeFile(w.dir, "a.ts", "x");
    expect(must(await w.repo.clean(C))).toBe(false);
  });

  test("only our export commits may follow the approved head", async () => {
    const w = await world();
    const approved = await w.commit(w.dir, "a.ts");
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(false);
    must(await w.repo.exportAndPush(C));
    expect(must(await w.repo.head(C))).not.toBe(approved);
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(false);
    await w.commit(w.dir, "b.ts");
    w.state.exports = "v2";
    must(await w.repo.exportAndPush(C));
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
  });

  test("a merge named like an export and a head off the branch count as other commits", async () => {
    const w = await world();
    const approved = await w.commit(w.dir, "a.ts");
    await w.commit(await w.unit("form"), "form.ts");
    must(
      await w.git.merge(w.dir, `${BRANCH}--form`, { message: "docs(specs): export per-ip-cap" }),
    );
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
    expect(must(await w.repo.hasOtherCommits(C, "unknown"))).toBe(true);
  });

  test.each(["src/a.ts", "specs-old/a.md", "specs"])(
    "Code under the export message: %s",
    async (path) => {
      const w = await world();
      const approved = await w.commit(w.dir, "a.ts");
      await w.commit(w.dir, path, "docs(specs): export per-ip-cap");
      expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
    },
  );

  test("Code under the export message: beside a spec file", async () => {
    const w = await world();
    const approved = await w.commit(w.dir, "a.ts");
    await w.git.writeFile(w.dir, "specs/b.md", "b");
    await w.commit(w.dir, "src/a.ts", "docs(specs): export per-ip-cap");
    expect(must(await w.repo.hasOtherCommits(C, approved))).toBe(true);
  });

  test("a failing read of the paths of an export keeps its error", async () => {
    const w = await world();
    const approved = await w.commit(w.dir, "a.ts");
    must(await w.repo.exportAndPush(C));
    w.git.changedPaths = async () => err(domainError("failed", "unreadable"));
    expect(codeOf(await w.repo.hasOtherCommits(C, approved))).toBe("failed");
  });

  test("a push uses the credentials of the project and needs them before it exports", async () => {
    const w = await world();
    const before = must(await w.repo.head(C));
    w.state.connected = false;
    expect(codeOf(await w.repo.exportAndPush(C))).toBe("unavailable");
    expect(must(await w.repo.head(C))).toBe(before);
    w.state.connected = true;
    must(await w.repo.exportAndPush(C));
    const dir = await w.other();
    expect(must(await w.git.resolveRef(dir, `origin/${BRANCH}`))).toBe(must(await w.repo.head(C)));
    expect(must(await w.git.getConfig(CLONE, "remote.origin.url"))).toBe(URL);
  });

  test("updateMain fast-forwards and tells whether the merge commit arrived", async () => {
    const w = await world();
    const dir = await w.other();
    const sha = await w.commit(dir, "merged.ts");
    must(await w.git.push(dir, { url: URL, branch: "main", auth: AUTH }));
    expect(must(await w.repo.updateMain(C, "elsewhere"))).toEqual({ contains: false });
    expect(must(await w.repo.updateMain(C, sha))).toEqual({ contains: true });
    const own = await w.commit(w.dir, "a.ts");
    expect(must(await w.repo.updateMain(C, own))).toEqual({ contains: false });
    w.state.connected = false;
    expect(codeOf(await w.repo.updateMain(C, sha))).toBe("unavailable");
  });

  test("updateMain reports a clone that cannot be fast-forwarded", async () => {
    const w = await world();
    const dir = await w.other();
    const sha = await w.commit(dir, "merged.ts");
    must(await w.git.push(dir, { url: URL, branch: "main", auth: AUTH }));
    await w.commit(CLONE, "local.ts");
    expect(codeOf(await w.repo.updateMain(C, sha))).toBe("not-fast-forward");
  });

  test("Branch and worktrees removed", async () => {
    const w = await world({ units: ["form", "stray", "never-opened"] });
    const form = await w.unit("form");
    await w.commit(form, "form.ts");
    must(await w.workspace.mergeUnit({ ...REF, unit: "form" }));
    const stray = await w.unit("stray");
    must(await w.git.removeWorktree(CLONE, stray));
    const head = must(await w.repo.head(C));
    expect(must(await w.repo.removeLocal(C, head))).toBe("removed");
    expect(await w.local()).toEqual({ worktrees: ["main"], head: "not-found" });
    for (const unit of ["form", "stray"]) {
      expect(codeOf(await w.git.resolveRef(CLONE, `${BRANCH}--${unit}`))).toBe("not-found");
    }
  });

  test("Repeated clean-up", async () => {
    const w = await world({ units: ["form"] });
    const head = must(await w.repo.head(C));
    expect(must(await w.repo.removeLocal(C, head))).toBe("removed");
    expect(must(await w.repo.removeLocal(C, head))).toBe("removed");
  });

  test("Unmerged work is kept", async () => {
    const w = await world();
    const head = must(await w.repo.head(C));
    await w.commit(w.dir, "late.ts");
    expect(must(await w.repo.removeLocal(C, head))).toBe("kept");
    expect(await w.local()).toEqual({ worktrees: ["main", BRANCH], head: "ok" });
  });

  test("a dirty change or unit worktree keeps everything", async () => {
    const w = await world();
    const form = await w.unit("form");
    const head = must(await w.repo.head(C));
    await w.git.writeFile(form, "draft.ts", "x");
    expect(must(await w.repo.removeLocal(C, head))).toBe("kept");
    expect((await w.local()).worktrees).toEqual(["main", BRANCH, `${BRANCH}--form`]);
  });

  test("Unmerged unit branch is kept", async () => {
    const w = await world({ units: ["form"] });
    const form = await w.unit("form");
    await w.commit(form, "form.ts");
    const head = must(await w.repo.head(C));
    expect(must(await w.repo.removeLocal(C, head))).toBe("kept");
    expect((await w.local()).worktrees).toEqual(["main", BRANCH, `${BRANCH}--form`]);
    must(await w.git.removeWorktree(CLONE, form));
    expect(must(await w.repo.removeLocal(C, head))).toBe("kept");
    expect((await w.local()).worktrees).toEqual(["main", BRANCH]);
  });

  test("a status that timed out fails the removal instead of keeping the worktrees", async () => {
    const w = await world();
    const head = must(await w.repo.head(C));
    w.git.status = async () =>
      err(domainError("failed", "git status timed out", { timedOut: true }));
    expect(codeOf(await w.repo.removeLocal(C, head))).toBe("failed");
    expect((await w.local()).worktrees).toEqual(["main", BRANCH]);
  });

  test("a worktree of the change elsewhere keeps everything", async () => {
    const w = await world();
    const head = must(await w.repo.head(C));
    must(
      await w.git.addWorktree(CLONE, {
        path: "/elsewhere",
        branch: `${BRANCH}--mine`,
        from: BRANCH,
      }),
    );
    expect(must(await w.repo.removeLocal(C, head))).toBe("kept");
    expect((await w.local()).worktrees).toEqual(["main", BRANCH, `${BRANCH}--mine`]);
  });

  test("a removed project is not-found", async () => {
    const w = await world();
    w.state.project = undefined;
    expect(codeOf(await w.repo.removeLocal(C, "x"))).toBe("not-found");
    expect(codeOf(await w.repo.updateMain(C, "x"))).toBe("not-found");
  });

  test("a removed change or project is no unknown commit", async () => {
    const w = await world();
    const gone = idOf("change", "nope");
    expect(codeOf(await w.repo.holdsWork(gone, "x", "x"))).toBe("change-not-found");
    w.state.project = undefined;
    expect(codeOf(await w.repo.holdsWork(C, "x", "x"))).toBe("change-not-found");
  });
});

describe("removeLocal with real git", () => {
  async function world() {
    const root = await realpath(await mkdtemp(join(tmpdir(), "ship-repo-")));
    disposers.push(() => rm(root, { recursive: true, force: true }));
    const env = {
      HOME: root,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Test",
      GIT_AUTHOR_EMAIL: "test@example.com",
      GIT_COMMITTER_NAME: "Test",
      GIT_COMMITTER_EMAIL: "test@example.com",
    };
    const run = (cwd: string, ...args: string[]): string => {
      const proc = Bun.spawnSync(["git", ...args], {
        cwd,
        env: { PATH: process.env.PATH ?? "", ...env },
      });
      if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
      return proc.stdout.toString().trim();
    };
    const ref = { ...REF, root };
    const clone = join(root, "acme", "api");
    await mkdir(clone, { recursive: true });
    run(clone, "init", "-q", "-b", "main");
    await writeFile(join(clone, ".git", "info", "exclude"), ".worktrees/\n");
    run(clone, "commit", "-q", "--allow-empty", "-m", "one");
    const merged = run(clone, "rev-parse", "main");
    const git = new GitCli({ logger: noopLogger, env });
    const workspace = new RepoWorkspace({ git, logger: noopLogger, tracer: noopTracer });
    must(await workspace.openChange(ref, { from: "main" }));
    must(await workspace.openUnit({ ...ref, unit: "form" }));
    const repo = shipRepoOf({
      changes: { get: async () => changeOf() },
      projects: { findById: async () => projectOf({ clonePath: clone }) },
      unitNames: async () => ["form"],
      credentials: unused,
      workspace,
      specsExport: { exportAndPush: unused },
      git,
    });
    const paths = { change: changePath(ref), unit: unitPath({ ...ref, unit: "form" }) };
    return {
      run,
      paths,
      clone,
      remove: async () => {
        const answer = await repo.removeLocal(C, merged);
        return answer.ok ? answer.value : answer.error.code;
      },
      branches: () => run(clone, "branch", "--format=%(refname:short)").split("\n"),
    };
  }
  const ALL = [BRANCH, `${BRANCH}--form`, "main"];

  for (const gone of ["change", "unit"] as const) {
    test(`a ${gone} worktree whose folder was deleted by hand is cleaned up`, async () => {
      const w = await world();
      await rm(w.paths[gone], { recursive: true });
      expect(await w.remove()).toBe("removed");
      expect(w.branches()).toEqual(["main"]);
      expect(w.run(w.clone, "worktree", "list").split("\n")).toHaveLength(1);
    });
  }

  test("a worktree with a damaged index keeps everything", async () => {
    const w = await world();
    const gitDir = w.run(w.paths.change, "rev-parse", "--absolute-git-dir");
    await writeFile(join(gitDir, "index"), "damaged");
    expect(await w.remove()).toBe("kept");
    expect(w.branches()).toEqual(ALL);
    expect(w.run(w.clone, "worktree", "list").split("\n")).toHaveLength(3);
  });

  test("an unmerged commit of a deleted worktree folder is kept", async () => {
    const w = await world();
    w.run(w.paths.unit, "commit", "-q", "--allow-empty", "-m", "late");
    await rm(w.paths.unit, { recursive: true });
    expect(await w.remove()).toBe("kept");
    expect(w.branches()).toEqual(ALL);
  });

  for (const at of ["change", "unit"] as const) {
    test(`a ${at} worktree on a detached HEAD keeps everything`, async () => {
      const w = await world();
      w.run(w.paths[at], "checkout", "-q", "--detach");
      await writeFile(join(w.paths[at], "wip.ts"), "w");
      expect(await w.remove()).toBe("kept");
      expect(w.branches()).toEqual(ALL);
      expect(await Bun.file(join(w.paths[at], "wip.ts")).exists()).toBe(true);
      expect(w.run(w.clone, "worktree", "list").split("\n")).toHaveLength(3);
    });

    test(`a ${at} worktree on another branch keeps everything`, async () => {
      const w = await world();
      w.run(w.paths[at], "checkout", "-q", "-b", "spike");
      expect(await w.remove()).toBe("kept");
      expect(w.branches()).toEqual([...ALL, "spike"]);
      expect(w.run(w.clone, "worktree", "list").split("\n")).toHaveLength(3);
    });
  }

  for (const at of ["change", "unit"] as const) {
    test(`a ${at} worktree that lost its git link keeps everything`, async () => {
      const w = await world();
      await writeFile(join(w.paths[at], "wip.ts"), "w");
      await rm(join(w.paths[at], ".git"));
      expect(await w.remove()).toBe("kept");
      expect(await Bun.file(join(w.paths[at], "wip.ts")).exists()).toBe(true);
      expect(w.branches()).toEqual(ALL);
    });

    test(`a ${at} worktree whose branch ref is gone keeps its files`, async () => {
      const w = await world();
      await writeFile(join(w.paths[at], "wip.ts"), "w");
      w.run(
        w.clone,
        "update-ref",
        "-d",
        `refs/heads/${at === "unit" ? `${BRANCH}--form` : BRANCH}`,
      );
      expect(await w.remove()).toBe("kept");
      expect(await Bun.file(join(w.paths[at], "wip.ts")).exists()).toBe(true);
      expect(w.run(w.clone, "worktree", "list").split("\n")).toHaveLength(3);
    });
  }

  test("a main clone git cannot read is kept, never not-found", async () => {
    const w = await world();
    await rename(join(w.clone, ".git"), join(w.clone, "moved"));
    expect(await w.remove()).toBe("kept");
  });
});
