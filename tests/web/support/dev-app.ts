import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testAppConfig } from "@livespec/config/testing";
import type { Scope } from "@livespec/di";
import { InMemoryKeychain } from "@livespec/mcp-library/fakes";
import { resetFixtureState } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts";
import {
  devFixtureAdapters,
  fixtureHandles,
} from "../../../apps/web/src/lib/features/dev-fixture/server/handles.ts";
import { requestSeedPorts } from "../../../apps/web/src/lib/features/dev-fixture/server/request-seed-ports.ts";
import { seedRequestScenario } from "../../../apps/web/src/lib/features/dev-fixture/server/request-seed.ts";
import {
  resetAppScopeForTest,
  setDevComposer,
} from "../../../apps/web/src/lib/server/composition/app-scope.ts";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";

/** The app of the dev fixtures over the data directory `dir`. */
export function composeDevApp(dir: string): Promise<Scope> {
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

/**
 * Empties the in-memory forge, git and call counters a seed fills. The stored rows stay, which
 * `resetFixtureState` would delete.
 */
function emptySharedFakes(): void {
  const { forge, git, counters } = fixtureHandles();
  forge.reset();
  git.reset();
  counters.reset();
}

/**
 * A data directory holding one stored question, seeded through the services, for a server started
 * on it. The caller removes it with `dispose`. The fakes this process shares are left empty, also
 * when the seed fails.
 */
export async function storedQuestion() {
  const dir = await mkdtemp(join(tmpdir(), "livespec-question-"));
  const app = await composeDevApp(dir);
  setDevComposer(async () => app);
  try {
    await resetFixtureState(app, fixtureHandles());
    const { ids } = await seedRequestScenario(requestSeedPorts(app, fixtureHandles()), "question");
    const dispose = async () => {
      await Bun.$`chmod -R u+w ${dir}`.quiet().nothrow();
      await rm(dir, { recursive: true, force: true });
    };
    return { dir, id: ids["request"] ?? "", dispose };
  } finally {
    emptySharedFakes();
    resetAppScopeForTest();
    await app.dispose();
  }
}
