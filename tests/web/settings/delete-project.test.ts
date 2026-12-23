import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { idOf } from "@livespec/contracts";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { InMemoryHolderSource } from "@livespec/packs/fakes";
import {
  createAppSettingsService,
  createProjectService,
  projectsMigrations,
  sqliteRepositories,
  type ProjectsTables,
} from "@livespec/projects";
import { fakeProjectUnits } from "@livespec/projects/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { deleteProject } from "../../../apps/web/src/lib/features/settings/server/delete-project.ts";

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
  const holders = new InMemoryHolderSource();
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
  const remove = (id: ReturnType<typeof idOf<"project">>) =>
    deleteProject({ projects, holders }, id);
  const removed = () => bus.published.filter((e) => e.type === "project.removed");
  return { projects, holders, bus, add, remove, removed };
}

test("removes a project without holders", async () => {
  const t = await setup();
  const project = await t.add();
  const result = await t.remove(project.id);
  expect(result.ok).toBe(true);
  expect(await t.projects.list()).toEqual([]);
  expect(t.removed()).toHaveLength(1);
});

test("refuses while a change holds the project", async () => {
  const t = await setup();
  const project = await t.add();
  t.holders.add(project.id, { kind: "change", id: "c1", title: "Rate limit" });
  const before = t.bus.published.length;
  const result = await t.remove(project.id);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.error.code).toBe("project-held");
  expect(result.error.message).toBe(
    "The project cannot be deleted while work is in progress: change Rate limit",
  );
  expect(result.error.details?.holders).toHaveLength(1);
  expect(await t.projects.list()).toHaveLength(1);
  expect(t.bus.published.length).toBe(before);
  expect(t.removed()).toHaveLength(0);
});

test("lists every holder, falling back to the id", async () => {
  const t = await setup();
  const project = await t.add();
  t.holders.add(project.id, { kind: "change", id: "c1", title: "Rate limit" });
  t.holders.add(project.id, { kind: "shaping", id: "s1" });
  const result = await t.remove(project.id);
  expect(!result.ok && result.error.message.endsWith("change Rate limit, shaping s1")).toBe(true);
});

test("unknown project is project-not-found", async () => {
  const t = await setup();
  const result = await t.remove(idOf("project", "nope"));
  expect(!result.ok && result.error.code).toBe("project-not-found");
});

test("deleting twice publishes one event", async () => {
  const t = await setup();
  const project = await t.add();
  expect((await t.remove(project.id)).ok).toBe(true);
  const second = await t.remove(project.id);
  expect(!second.ok && second.error.code).toBe("project-not-found");
  expect(t.removed()).toHaveLength(1);
});

test("clone folder survives", async () => {
  const t = await setup();
  const project = await t.add();
  await mkdir(project.clonePath, { recursive: true });
  const file = join(project.clonePath, "README.md");
  await writeFile(file, "hello");
  expect((await t.remove(project.id)).ok).toBe(true);
  expect(await readFile(file, "utf8")).toBe("hello");
});

test("re-adding after delete gives a new id", async () => {
  const t = await setup();
  const first = await t.add();
  await t.remove(first.id);
  const again = await t.add();
  expect(again.id).not.toBe(first.id);
});
