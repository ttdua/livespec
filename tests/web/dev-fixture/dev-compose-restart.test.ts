import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import type { Scope } from "@livespec/di";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import { requestSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/request-seed-ports.ts";
import { seedRequestScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/request-seed.ts";
import {
  appScope,
  resetAppScopeForTest,
  setDevComposer,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  AttentionSourceToken,
  WaitingRequestsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir = "";
let app: Scope | undefined;

function composeDev(): Promise<Scope> {
  const {
    forge,
    forgeFactories,
    git,
    clock,
    environment,
    modelRegistry,
    wrapProjects,
    holderSources,
    referenceSources,
    ...ui
  } = devFixtureAdapters({ LIVESPEC_DEV_FIXTURE: "1", LIVESPEC_DATA_DIR: dir });
  const input = { argv: [], env: {}, platform: process.platform, home: "/home/u" };
  return composeApp(
    testAppConfig({ dataDir: dir, storage: { databasePath: join(dir, "livespec.db") } }),
    {
      input,
      home: input.home,
      env: {},
      keychain: new InMemoryKeychain(),
      ui,
      forge: forge!,
      forgeFactories: forgeFactories!,
      git: git!,
      clock: clock!,
      environment: environment!,
      modelRegistry: modelRegistry!,
      wrapProjects: wrapProjects!,
      holderSources: holderSources!,
      referenceSources: referenceSources!,
    },
  );
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-dev-restart-"));
});
afterAll(async () => {
  resetAppScopeForTest();
  await app?.dispose();
  await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
  await rm(dir, { recursive: true, force: true });
});

test("the dev app composes on a store that already has a project and counts its requests", async () => {
  const first = await composeDev();
  setDevComposer(async () => first);
  const seeded = await seedRequestScenario(requestSeedPorts(first, fixtureHandles()), "question");
  await first.dispose();
  resetAppScopeForTest();
  setDevComposer(composeDev);

  app = await appScope();

  const { projectId, ids } = seeded;
  const waiting = await app.resolve(WaitingRequestsToken).list(projectId);
  expect(waiting.map((r) => r.id as string)).toEqual([ids["request"] ?? ""]);
  expect(await app.resolve(AttentionSourceToken).waitingCount(projectId)).toBe(1);
});
