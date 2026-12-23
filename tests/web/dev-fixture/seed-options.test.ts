import { afterEach, describe, expect, test } from "bun:test";
import { safeParse } from "valibot";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopLogger,
  noopTracer,
} from "@livespec/contracts/fakes";
import { type Connection } from "@livespec/forge";
import {
  createAppSettingsService,
  createProjectService,
  projectsMigrations,
  sqliteRepositories,
} from "@livespec/projects";
import { fakeProjectUnits } from "@livespec/projects/fakes";
import { createTestStore } from "@livespec/store/testing";
import type { OutboxTables } from "@livespec/store";
import type { ProjectsTables } from "@livespec/projects";
import { idOf, ok, type Clock, type IdGenerator } from "@livespec/contracts";
import { systemClock, systemIdGenerator } from "@livespec/contracts/system";
import {
  seedProjectsSchema,
  seedRepositoriesSchema,
} from "../../../apps/web/src/lib/features/dev-fixture/schemas/seed.ts";
import { createFixtureCounters } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-counters.ts";
import { createForgeFixture } from "../../../apps/web/src/lib/features/dev-fixture/server/forge-fixture.ts";
import { createGitFixture } from "../../../apps/web/src/lib/features/dev-fixture/server/git-fixture.ts";
import { seedProjectsOn } from "../../../apps/web/src/lib/features/dev-fixture/server/seed-projects.ts";
import { seedRepositoriesOn } from "../../../apps/web/src/lib/features/dev-fixture/server/seed-repositories.ts";
import { createRepositorySearch } from "../../../apps/web/src/lib/features/projects/server/repository-search.ts";

const MODEL = { agentId: idOf("agent", "pi-ai"), modelId: "fixture/m-1" };
const BOB = "github:github.com:bob";
const bob: Connection = {
  ref: BOB,
  forge: "github",
  host: "github.com",
  user: "bob",
  connectedAt: new Date(0),
};

describe("seedRepositories.afterListing", () => {
  test("the schema accepts a list and refuses a malformed name", () => {
    const base = { connection: BOB, repos: [{ name: "acme/api" }] };
    expect(safeParse(seedRepositoriesSchema, base).success).toBe(true);
    expect(
      safeParse(seedRepositoriesSchema, { ...base, afterListing: [{ name: "acme/new" }] }).success,
    ).toBe(true);
    expect(
      safeParse(seedRepositoriesSchema, { ...base, afterListing: [{ name: "no-slash" }] }).success,
    ).toBe(false);
    expect(safeParse(seedRepositoriesSchema, { ...base, afterListing: "acme/new" }).success).toBe(
      false,
    );
  });

  test("the cached listing misses the repository until Refresh", async () => {
    const forge = createForgeFixture(createFixtureCounters());
    forge.seedAccounts({ github: ["bob"], gitea: [] });
    const git = createGitFixture();
    const search = createRepositorySearch({
      connections: { get: async () => ok(bob) },
      factories: forge.factories,
      clock: new ManualClock(new Date(0)),
    });
    await seedRepositoriesOn({ forge, git }, search, {
      connection: BOB,
      repos: [{ name: "acme/api" }],
      afterListing: [{ name: "acme/new" }],
    });
    const names = async (text: string) => {
      const found = await search.search({ connection: BOB, text });
      return found.ok ? found.value.map((r) => `${r.repo.owner}/${r.repo.name}`) : [];
    };
    expect(await names("new")).toEqual([]);
    expect(await names("api")).toEqual(["acme/api"]);
    search.invalidate(BOB);
    expect(await names("new")).toEqual(["acme/new"]);
  });

  test("without afterListing nothing is cached and every repository is listed", async () => {
    const forge = createForgeFixture(createFixtureCounters());
    forge.seedAccounts({ github: ["bob"], gitea: [] });
    const search = createRepositorySearch({
      connections: { get: async () => ok(bob) },
      factories: forge.factories,
      clock: new ManualClock(new Date(0)),
    });
    await seedRepositoriesOn({ forge, git: createGitFixture() }, search, {
      connection: BOB,
      repos: [{ name: "acme/api" }, { name: "acme/new" }],
    });
    const found = await search.search({ connection: BOB, text: "" });
    expect(found.ok && found.value.length).toBe(2);
  });
});

describe("seedProjects.repositories", () => {
  const disposers: Array<() => Promise<void>> = [];
  afterEach(async () => {
    for (const d of disposers.splice(0)) await d();
  });

  async function projects(over: { clock?: Clock; ids?: IdGenerator } = {}) {
    const store = await createTestStore<OutboxTables & ProjectsTables>({
      modules: [projectsMigrations],
    });
    disposers.push(() => store.dispose());
    const deps = {
      db: store.db,
      repos: sqliteRepositories,
      clock: over.clock ?? new ManualClock(new Date(0)),
      ids: over.ids ?? new SequentialIdGenerator(),
      bus: new InMemoryEventBus(),
      logger: noopLogger,
      tracer: noopTracer,
    };
    await createAppSettingsService(deps).ensure("/home/u");
    return createProjectService({ ...deps, guarded: fakeProjectUnits(store.db, deps.clock) });
  }

  test("the schema accepts named repositories and refuses a bad one", () => {
    expect(
      safeParse(seedProjectsSchema, { repositories: [{ name: "acme/api", connection: BOB }] })
        .success,
    ).toBe(true);
    expect(safeParse(seedProjectsSchema, { count: 2 }).success).toBe(true);
    expect(
      safeParse(seedProjectsSchema, { repositories: [{ name: "no-slash", connection: BOB }] })
        .success,
    ).toBe(false);
    expect(
      safeParse(seedProjectsSchema, { repositories: [{ name: "acme/api", connection: "" }] })
        .success,
    ).toBe(false);
    expect(safeParse(seedProjectsSchema, { count: 0 }).success).toBe(false);
  });

  test("named repositories are stored with their connection, in order", async () => {
    const service = await projects();
    await seedProjectsOn(
      service,
      {
        repositories: [
          { name: "acme/api", connection: BOB },
          { name: "acme/web", connection: BOB },
        ],
      },
      MODEL,
    );
    const listed = await service.list();
    expect(listed.map((p) => `${p.repo.host}/${p.repo.owner}/${p.repo.name}`)).toEqual([
      "github.com/acme/api",
      "github.com/acme/web",
    ]);
    expect(listed.every((p) => p.settings.value.connection === BOB)).toBe(true);
  });

  test("named repositories keep their order with random ids and a real clock", async () => {
    for (let run = 0; run < 20; run++) {
      const service = await projects({ clock: systemClock, ids: systemIdGenerator });
      await seedProjectsOn(
        service,
        {
          repositories: [
            { name: "acme/api", connection: BOB },
            { name: "acme/web", connection: BOB },
            { name: "acme/cli", connection: BOB },
          ],
        },
        MODEL,
      );
      expect((await service.list()).map((p) => p.repo.name)).toEqual(["api", "web", "cli"]);
    }
  });

  test("an existing project is tolerated and count adds bulk projects", async () => {
    const service = await projects();
    await seedProjectsOn(service, { repositories: [{ name: "acme/api", connection: BOB }] }, MODEL);
    await seedProjectsOn(
      service,
      {
        count: 2,
        repositories: [{ name: "acme/api", connection: BOB }],
      },
      MODEL,
    );
    expect((await service.list()).map((p) => p.repo.name).toSorted()).toEqual([
      "api",
      "bulk-1",
      "bulk-2",
    ]);
  });
});
