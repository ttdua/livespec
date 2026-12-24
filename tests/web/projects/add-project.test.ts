import { afterEach, describe, expect, test } from "bun:test";
import { idOf, ok } from "@livespec/contracts";
import {
  InMemoryEventBus,
  InMemoryForge,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import type { Connection } from "@livespec/forge";
import {
  createAppSettingsService,
  createProjectService,
  projectsMigrations,
  sqliteRepositories,
  type Project,
} from "@livespec/projects";
import { fakeProjectUnits, poolModelGuard } from "@livespec/projects/fakes";
import { createTestStore } from "@livespec/store/testing";
import type { OutboxTables } from "@livespec/store";
import type { OrchestratorModelGuard, ProjectsTables } from "@livespec/projects";
import {
  addProject,
  type AddProjectInput,
} from "../../../apps/web/src/lib/features/projects/server/add-project.ts";
import { createRepositorySearch } from "../../../apps/web/src/lib/features/projects/server/repository-search.ts";

const REF = "github:github.com:octo";
const connection: Connection = {
  ref: REF,
  forge: "github",
  host: "github.com",
  user: "octo",
  connectedAt: new Date(0),
};
const input: AddProjectInput = { connection: REF, repository: "acme/api", model: "m-1" };

const disposers: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const d of disposers.splice(0)) await d();
});

async function setup(opts: { models?: string[]; guard?: OrchestratorModelGuard } = {}) {
  const store = await createTestStore<OutboxTables & ProjectsTables>({
    modules: [projectsMigrations],
  });
  disposers.push(() => store.dispose());
  const clock = new ManualClock(new Date(0));
  const deps = {
    db: store.db,
    repos: sqliteRepositories,
    clock,
    ids: new SequentialIdGenerator(),
    bus: new InMemoryEventBus(),
    logger: noopLogger,
    tracer: noopTracer,
  };
  await createAppSettingsService(deps).ensure("/home/u");
  const projects = createProjectService({
    ...deps,
    guarded: fakeProjectUnits(store.db, clock),
    ...(opts.guard === undefined ? {} : { modelGuard: opts.guard }),
  });
  const forge = new InMemoryForge({ marker: "m", clock });
  forge.addRepository({
    repo: { host: "github.com", owner: "acme", name: "api" },
    defaultBranch: "trunk",
    private: false,
  });
  forge.addRepository({
    repo: { host: "github.com", owner: "acme", name: "site" },
    defaultBranch: "main",
    private: false,
    permissions: { push: false },
  });
  forge.addRepository({
    repo: { host: "github.com", owner: "acme", name: "tracker" },
    defaultBranch: "main",
    private: false,
    permissions: { issues: false },
  });
  const search = createRepositorySearch({
    connections: { get: async (ref) => (ref === REF ? ok(connection) : fail()) },
    factories: {
      github: { forConnection: () => ok(forge) },
      gitea: { forConnection: () => ok(forge) },
    },
    clock,
  });
  const started: Project[] = [];
  const addDeps = {
    connections: { get: async (ref: string) => (ref === REF ? ok(connection) : fail()) },
    search,
    pools: {
      listOrchestrator: async () =>
        (opts.models ?? ["m-1"]).map((modelId) => ({
          ref: { agentId: idOf("agent", "pi-ai"), modelId },
          notes: "",
        })),
    },
    projects,
    jobs: { start: (p: Project) => void started.push(p) },
  };
  return { addDeps, projects, started };
}

function fail() {
  return { ok: false as const, error: { code: "not-found" as const, message: "unknown" } };
}

describe("addProject", () => {
  test("a valid input adds the project with the listed branch and starts a job", async () => {
    const t = await setup();
    const r = await addProject(t.addDeps, input);
    expect(r.ok && r.value.integrationBranch).toBe("trunk");
    expect(r.ok && r.value.clonePath).toBe("/home/u/ls_projects/acme/api");
    expect(t.started.map((p) => p.repo.name)).toEqual(["api"]);
    expect(await t.projects.list()).toHaveLength(1);
  });

  test("second add while cloning is refused", async () => {
    const t = await setup();
    await addProject(t.addDeps, input);
    const again = await addProject(t.addDeps, input);
    expect(!again.ok && again.error.issues[0]?.path).toBe("repository");
    expect(t.started).toHaveLength(1);
  });

  test("a model outside the pool is an issue at model", async () => {
    const t = await setup();
    const r = await addProject(t.addDeps, { ...input, model: "other" });
    expect(!r.ok && r.error.issues[0]?.path).toBe("model");
    expect(t.started).toHaveLength(0);
  });

  test("a model the project guard refuses is an issue at model", async () => {
    const t = await setup({ guard: poolModelGuard([]) });
    const r = await addProject(t.addDeps, input);
    expect(!r.ok && r.error.issues.map((i) => i.path)).toEqual(["model"]);
    expect(!r.ok && r.error.issues[0]?.message).toBe("This model is not in the orchestrator pool.");
    expect(t.started).toHaveLength(0);
  });

  test("an invalid repository is an issue at repository", async () => {
    const t = await setup();
    for (const repository of ["acme", "a/b/c", "/x", ""]) {
      const r = await addProject(t.addDeps, { ...input, repository });
      expect(!r.ok && r.error.issues[0]?.path).toBe("repository");
    }
  });

  test("an invalid-settings issue at orchestratorModel maps to model", async () => {
    const t = await setup({ models: [""] });
    const r = await addProject(t.addDeps, { ...input, model: "" });
    expect(!r.ok && r.error.issues.map((i) => i.path)).toContain("model");
  });

  test("an unreachable repository is an issue at repository", async () => {
    const t = await setup();
    const r = await addProject(t.addDeps, { ...input, repository: "acme/missing" });
    expect(!r.ok && r.error.issues[0]?.path).toBe("repository");
    expect(t.started).toHaveLength(0);
  });

  test("a repository without push access is refused and names the permission", async () => {
    const t = await setup();
    const r = await addProject(t.addDeps, { ...input, repository: "acme/site" });
    expect(!r.ok && r.error.issues[0]?.path).toBe("repository");
    expect(!r.ok && r.error.issues[0]?.message).toContain("push");
    expect(t.started).toHaveLength(0);
    expect(await t.projects.list()).toHaveLength(0);
  });

  test("a repository without issue access is refused and names the permission", async () => {
    const t = await setup();
    const r = await addProject(t.addDeps, { ...input, repository: "acme/tracker" });
    expect(!r.ok && r.error.issues[0]?.message).toContain("issues");
    expect(t.started).toHaveLength(0);
  });

  test("an unknown connection is an issue at connection", async () => {
    const t = await setup();
    const r = await addProject(t.addDeps, { ...input, connection: "nope" });
    expect(!r.ok && r.error.issues[0]?.path).toBe("connection");
  });
});
