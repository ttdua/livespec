import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import type { Scope } from "@livespec/di";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import { resetFixtureState } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts";
import {
  FIXTURE_MODEL_REF,
  ensureFixtureModel,
  seedPoolModel,
} from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-model.ts";
import { seedProjectsOn } from "../../../apps/web/src/lib/features/dev-fixture/server/seed-projects.ts";
import {
  ModelPoolsToken,
  OrchestratorModelSourceToken,
  ProjectsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir = "";
let app: Scope | undefined;

afterEach(async () => {
  await app?.dispose();
  app = undefined;
  await rm(dir, { recursive: true, force: true });
});

async function compose(): Promise<Scope> {
  dir = await mkdtemp(join(tmpdir(), "livespec-fixture-provider-"));
  const adapters = devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1" });
  const { forge, forgeFactories, git, clock, environment, modelRegistry } = adapters;
  const { wrapProjects, holderSources } = adapters;
  app = await composeApp(
    testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "l.db") } }),
    {
      input: { argv: [], env: {}, platform: process.platform, home: "/home/u" },
      home: "/home/u",
      env: {},
      keychain: new InMemoryKeychain(),
      ui: { dialogItemSources: adapters.dialogItemSources },
      ...(forge === undefined ? {} : { forge }),
      ...(forgeFactories === undefined ? {} : { forgeFactories }),
      ...(git === undefined ? {} : { git }),
      ...(clock === undefined ? {} : { clock }),
      ...(environment === undefined ? {} : { environment }),
      ...(modelRegistry === undefined ? {} : { modelRegistry }),
      ...(wrapProjects === undefined ? {} : { wrapProjects }),
      ...(holderSources === undefined ? {} : { holderSources }),
    },
  );
  return app;
}

describe("Dev fixture projects use a pool model", () => {
  test("seeded projects use the pool model fixture/m-1 of the keyless provider fixture", async () => {
    const scope = await compose();
    await seedProjectsOn(
      scope.resolve(ProjectsToken),
      { count: 2 },
      await ensureFixtureModel(scope.resolve(ModelPoolsToken)),
    );
    const pools = scope.resolve(ModelPoolsToken);
    expect((await pools.listOrchestrator()).map((m) => m.ref.modelId)).toEqual(["fixture/m-1"]);
    const [provider] = await pools.listProviders();
    expect(provider).toMatchObject({ kind: "custom", id: "fixture", keyState: "not-set" });
    const projects = await scope.resolve(ProjectsToken).list();
    expect(projects.length).toBe(2);
    for (const p of projects) {
      expect(p.settings.value.orchestratorModel).toEqual(FIXTURE_MODEL_REF);
    }
    const checked = await scope.resolve(OrchestratorModelSourceToken).check({
      ...FIXTURE_MODEL_REF,
    });
    expect(!checked.ok && checked.error.details).toMatchObject({ reason: "no-credential" });
  });

  test("seeding a model id without provider/id throws", async () => {
    const pools = (await compose()).resolve(ModelPoolsToken);
    for (const bad of ["m-1", "/m-1", "fixture/"]) {
      await expect(seedPoolModel(pools, false, bad)).rejects.toThrow(
        "seedOrchestratorModel: model id must be provider/id",
      );
    }
    expect(await pools.listOrchestrator()).toEqual([]);
  });

  test("reset removes projects, pool models and providers", async () => {
    const scope = await compose();
    await seedProjectsOn(
      scope.resolve(ProjectsToken),
      { count: 1 },
      await ensureFixtureModel(scope.resolve(ModelPoolsToken)),
    );
    await resetFixtureState(scope, fixtureHandles());
    const pools = scope.resolve(ModelPoolsToken);
    expect(await pools.listOrchestrator()).toEqual([]);
    expect(await pools.listProviders()).toEqual([]);
  });

  test("reset removes a project that has a holder", async () => {
    const scope = await compose();
    await seedProjectsOn(
      scope.resolve(ProjectsToken),
      { count: 1 },
      await ensureFixtureModel(scope.resolve(ModelPoolsToken)),
    );
    const projects = scope.resolve(ProjectsToken);
    const [project] = await projects.list();
    if (project === undefined) throw new Error("no seeded project");
    fixtureHandles().holders.set(project.id, [{ kind: "change", id: "c1", title: "Rate limit" }]);
    const refused = await projects.remove(project.id);
    expect(!refused.ok && refused.error.code).toBe("project-held");

    await resetFixtureState(scope, fixtureHandles());

    expect(await projects.list()).toEqual([]);
  });
});
