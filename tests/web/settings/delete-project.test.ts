import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err, idOf, ok } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import {
  createAppSettingsService,
  createProjectService,
  projectHeld,
  projectsMigrations,
  sqliteRepositories,
  type ProjectService,
  type ProjectsTables,
} from "@livespec/projects";
import { fakeProjectUnits } from "@livespec/projects/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { deleteProjectOutcome } from "../../../apps/web/src/lib/features/settings/server/delete-project.ts";
import type { ProjectSettingsView } from "../../../apps/web/src/lib/features/settings/server/project-settings.service.ts";

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const d of disposers.splice(0)) await d();
});

async function setup() {
  const store = await createTestStore<OutboxTables & ProjectsTables>({
    modules: [projectsMigrations],
  });
  disposers.push(() => store.dispose());
  const root = await mkdtemp(join(tmpdir(), "project-delete-"));
  disposers.push(() => rm(root, { recursive: true, force: true }));
  const bus = new InMemoryEventBus();
  const deps = {
    db: store.db,
    repos: sqliteRepositories,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    bus,
    logger: noopLogger,
    tracer: noopTracer,
  };
  await createAppSettingsService(deps).ensure(root);
  const projects = createProjectService({
    ...deps,
    guarded: fakeProjectUnits(store.db, deps.clock),
  });
  async function add() {
    const added = await projects.add({
      repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
      integrationBranch: "main",
      connection: "conn-1",
      orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
    });
    if (!added.ok) throw new Error(added.error.code);
    return added.value;
  }
  const removed = () => bus.published.filter((e) => e.type === "project.removed");
  return { projects, bus, add, removed };
}

const VIEW: ProjectSettingsView = {
  project: {
    id: "p1",
    name: "acme/api",
    settingsVersion: 1,
    workflowPack: "superpowers",
    clonePath: "/home/u/api",
    mode: "standard",
    frontier: false,
  },
  packs: { packs: [], holders: [] },
  skills: [],
  mcp: [],
  runtime: [],
  specInit: { available: false, reason: "not available" },
};

const HELD = projectHeld([{ kind: "change", id: "c1", title: "Rate limit" }]);
const MISSING = domainError("project-not-found", "Project not found");

async function outcomeOf(
  remove: ProjectService["remove"],
  read: () => ReturnType<Parameters<typeof deleteProjectOutcome>[0]["view"]> = async () => ok(VIEW),
) {
  let reads = 0;
  const view = () => {
    reads += 1;
    return read();
  };
  const outcome = await deleteProjectOutcome({ projects: { remove }, view }, idOf("project", "p1"));
  return { outcome, reads };
}

test("project models shown with an older settings version are refused and not stored", async () => {
  const t = await setup();
  const project = await t.add();
  const first = await t.projects.changeSettings(project.id, 1, { mode: "premium", frontier: true });
  expect(first.ok).toBe(true);

  const stale = await t.projects.changeSettings(project.id, 1, { mode: "budget", frontier: false });

  expect(stale.ok === false && stale.error.code).toBe("settings-conflict");
  const stored = await t.projects.get(project.id);
  expect(stored.ok && stored.value.settings.value).toMatchObject({
    mode: "premium",
    frontier: true,
  });
});

test("a removed project is gone", async () => {
  const t = await setup();
  const project = await t.add();
  const { outcome, reads } = await outcomeOf(async () => ok(project));
  expect(outcome).toEqual({ kind: "gone" });
  expect(reads).toBe(0);
});

test("an already deleted project is gone", async () => {
  const { outcome, reads } = await outcomeOf(async () => err(MISSING));
  expect(outcome).toEqual({ kind: "gone" });
  expect(reads).toBe(0);
});

test("a held project is refused with a fresh page", async () => {
  const { outcome, reads } = await outcomeOf(async () => err(HELD));
  expect(outcome.kind).toBe("refused");
  if (outcome.kind !== "refused") return;
  expect(outcome.error.message).toBe(
    "The project cannot be deleted while work is in progress: change Rate limit",
  );
  expect(outcome.view).toBe(VIEW);
  expect(reads).toBe(1);
});

test("a project gone after a refusal is gone", async () => {
  const { outcome } = await outcomeOf(
    async () => err(HELD),
    async () => err(MISSING),
  );
  expect(outcome).toEqual({ kind: "gone" });
});

test("deleting twice publishes one event", async () => {
  const t = await setup();
  const project = await t.add();
  expect((await t.projects.remove(project.id)).ok).toBe(true);
  const second = await t.projects.remove(project.id);
  expect(!second.ok && second.error.code).toBe("project-not-found");
  expect(t.removed()).toHaveLength(1);
});

test("clone folder survives", async () => {
  const t = await setup();
  const project = await t.add();
  await mkdir(project.clonePath, { recursive: true });
  const file = join(project.clonePath, "README.md");
  await writeFile(file, "hello");
  expect((await t.projects.remove(project.id)).ok).toBe(true);
  expect(await readFile(file, "utf8")).toBe("hello");
});

test("re-adding after delete gives a new id", async () => {
  const t = await setup();
  const first = await t.add();
  await t.projects.remove(first.id);
  const again = await t.add();
  expect(again.id).not.toBe(first.id);
});
