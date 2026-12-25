import { afterEach, expect, test } from "bun:test";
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
  projectsMigrations,
  sqliteRepositories,
  type ProjectsTables,
} from "@livespec/projects";
import { fakeProjectUnits } from "@livespec/projects/fakes";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";

const disposers: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const d of disposers.splice(0)) await d();
});

async function setup() {
  const store = await createTestStore<OutboxTables & ProjectsTables>({
    modules: [projectsMigrations],
  });
  disposers.push(() => store.dispose());
  const deps = {
    db: store.db,
    repos: sqliteRepositories,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    bus: new InMemoryEventBus(),
    logger: noopLogger,
    tracer: noopTracer,
  };
  await createAppSettingsService(deps).ensure("/home/u/ls_projects");
  const projects = createProjectService({
    ...deps,
    guarded: fakeProjectUnits(store.db, deps.clock),
  });
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
  });
  if (!added.ok) throw new Error(added.error.code);
  return { projects, project: added.value };
}

test("project models shown with an older settings version are refused and not stored", async () => {
  const { projects, project } = await setup();
  const first = await projects.changeSettings(project.id, 1, { mode: "premium", frontier: true });
  expect(first.ok).toBe(true);

  const stale = await projects.changeSettings(project.id, 1, { mode: "budget", frontier: false });

  expect(stale.ok === false && stale.error.code).toBe("settings-conflict");
  const stored = await projects.get(project.id);
  expect(stored.ok && stored.value.settings.value).toMatchObject({
    mode: "premium",
    frontier: true,
  });
});
