import { expect, test } from "bun:test";
import {
  InMemoryEventBus,
  InMemoryGit,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { changesMigrations } from "@livespec/changes";
import { docsMigrations } from "@livespec/durable-docs";
import { forgeMigrations } from "@livespec/forge";
import { fakeForgeAdapters } from "@livespec/forge/testing";
import { inputsMigrations } from "@livespec/inputs";
import { decidersMigrations } from "@livespec/decider-system-one/server";
import { mcpLibraryMigrations } from "@livespec/mcp-library/server";
import { mcpMigrations } from "@livespec/mcp/server";
import { ScriptedAgentProbe, StaticModelRegistry } from "@livespec/model-pools/fakes";
import { poolsMigrations } from "@livespec/model-pools/server";
import { packsMigrations } from "@livespec/packs";
import { projectsMigrations } from "@livespec/projects";
import { referencesMigrations } from "@livespec/references/server";
import { requestsMigrations } from "@livespec/requests";
import { shapingsMigrations } from "@livespec/shapings";
import { skillsMigrations } from "@livespec/skills/server";
import { createTestStore } from "@livespec/store/testing";
import { usageMigrations } from "@livespec/usage";
import { usageRecord } from "@livespec/usage/testing";
import { dialogsMigrations } from "../../../apps/web/src/lib/features/dialogs/server/drafts.store.ts";
import { deleteProject } from "../../../apps/web/src/lib/features/settings/server/delete-project.ts";
import {
  AppSettingsToken,
  ChangesToken,
  ProjectHoldersToken,
  ProjectsToken,
  UsageToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { wireApp } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { verifyFakes } from "../composition/verify-fakes.ts";

const MODULES = [
  forgeMigrations,
  projectsMigrations,
  docsMigrations,
  referencesMigrations,
  mcpMigrations,
  inputsMigrations,
  poolsMigrations,
  decidersMigrations,
  usageMigrations,
  skillsMigrations,
  packsMigrations,
  mcpLibraryMigrations,
  dialogsMigrations,
  changesMigrations,
  shapingsMigrations,
  requestsMigrations,
];

test("deleting a project keeps changes and usage", async () => {
  await using ts = await createTestStore<AppDatabase>({ modules: MODULES });
  const app = wireApp({
    bus: new InMemoryEventBus(),
    store: ts.db,
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    skills: { root: "/tmp/livespec-skills-unused", home: "/home/u" },
    logger: noopLogger,
    tracer: noopTracer,
    forge: fakeForgeAdapters(),
    git: new InMemoryGit(),
    ...verifyFakes(),
    agentProbe: new ScriptedAgentProbe({}),
    modelRegistry: new StaticModelRegistry([]),
  });
  await app.resolve(AppSettingsToken).ensure("/home/u");
  const projects = app.resolve(ProjectsToken);
  const added = await projects.add({
    repo: { forge: "github", host: "github.com", owner: "acme", name: "api" },
    integrationBranch: "main",
    connection: "conn-1",
    orchestratorModel: { agentId: "agent-1", modelId: "m-1" },
  });
  if (!added.ok) throw new Error(added.error.code);
  const projectId = added.value.id;
  const created = await app.resolve(ChangesToken).create(
    {
      projectId,
      base: "kept",
      key: "delete-project:kept",
      priority: "normal",
      dependsOn: [],
      context: { summary: "Kept change", references: [], notes: [] },
    },
    "user",
  );
  if (!created.ok) throw new Error(created.error.code);
  const closed = await app.resolve(ChangesToken).abandon(created.value.id, "user");
  if (!closed.ok) throw new Error(closed.error.code);
  expect(closed.value.state.stage).toBe("closed");
  await app.resolve(UsageToken).record(usageRecord({ projectId }));

  const removed = await deleteProject(
    { projects, holders: app.resolve(ProjectHoldersToken) },
    projectId,
  );

  expect(removed.ok).toBe(true);
  expect((await app.resolve(ChangesToken).get(created.value.id)).ok).toBe(true);
  expect(await app.resolve(UsageToken).list({ projectId })).toHaveLength(1);
  await app.dispose();
});
