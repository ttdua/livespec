import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { idOf } from "@livespec/contracts";
import {
  SETTINGS,
  describeRepositoryContract,
  historyOf,
  projectOf,
} from "../testing/repository-contract.ts";
import { createTestStore } from "@livespec/store/testing";
import { projectsMigrations } from "../../src/store/migrations.ts";
import { sqliteRepositories } from "../../src/store/index.ts";
import type { ProjectsTables } from "../../src/store/schema.ts";
import type { OutboxTables } from "@livespec/store";

describeRepositoryContract("sqlite", async () => {
  const store = await createTestStore<OutboxTables & ProjectsTables>({
    modules: [projectsMigrations],
  });
  return { repos: sqliteRepositories(store.db), dispose: () => store.dispose() };
});

describe("sqlite specifics", () => {
  let store: Awaited<ReturnType<typeof createTestStore<OutboxTables & ProjectsTables>>>;
  beforeEach(async () => {
    store = await createTestStore<OutboxTables & ProjectsTables>({ modules: [projectsMigrations] });
  });
  afterEach(() => store.dispose());

  const seed = async () => {
    const repos = sqliteRepositories(store.db);
    await repos.projects.insert(projectOf("p1", "api", 1000), historyOf(1, SETTINGS));
    return repos;
  };
  const overwrite = (settings: string) =>
    store.db.updateTable("projects").set({ settings }).where("id", "=", "p1").execute();

  test("a bad stored value makes the read throw naming the project", async () => {
    const repos = await seed();
    await overwrite(JSON.stringify({ mode: "turbo" }));
    await expect(repos.projects.findById(idOf("project", "p1"))).rejects.toThrow(/p1/);
  });

  test("a stored value missing a key makes the read throw naming the project", async () => {
    const repos = await seed();
    const { workflowPack: _omit, ...partial } = SETTINGS;
    await overwrite(JSON.stringify(partial));
    await expect(repos.projects.findById(idOf("project", "p1"))).rejects.toThrow(
      /p1.*workflowPack/,
    );
    await expect(repos.projects.list()).rejects.toThrow(/p1/);
  });

  const { emptyTier: _omitTier, ...older } = SETTINGS;
  const emptyTierOf = async (repos: ReturnType<typeof sqliteRepositories>) =>
    (await repos.projects.findById(idOf("project", "p1")))?.settings.value.emptyTier;

  test("a stored value with allowTierDown true reads emptyTier down", async () => {
    const repos = await seed();
    await overwrite(JSON.stringify({ ...older, allowTierDown: true }));
    expect(await emptyTierOf(repos)).toBe("down");
  });

  test("a stored value with allowTierDown false or missing reads emptyTier up", async () => {
    const repos = await seed();
    await overwrite(JSON.stringify({ ...older, allowTierDown: false }));
    expect(await emptyTierOf(repos)).toBe("up");
    await overwrite(JSON.stringify(older));
    expect(await emptyTierOf(repos)).toBe("up");
  });

  test("a stored value with a corrupt allowTierDown makes the read throw naming the project", async () => {
    const repos = await seed();
    await overwrite(JSON.stringify({ ...older, allowTierDown: "yes" }));
    await expect(repos.projects.findById(idOf("project", "p1"))).rejects.toThrow(/p1/);
  });

  test("a stored value with both emptyTier and allowTierDown makes the read throw naming the project", async () => {
    const repos = await seed();
    await overwrite(JSON.stringify({ ...SETTINGS, emptyTier: "up", allowTierDown: true }));
    await expect(repos.projects.findById(idOf("project", "p1"))).rejects.toThrow(/p1/);
  });

  test("a history row stored with allowTierDown true reads emptyTier down", async () => {
    const repos = await seed();
    await store.db
      .updateTable("project_settings_versions")
      .set({ settings: JSON.stringify({ ...older, allowTierDown: true }) })
      .where("project_id", "=", "p1")
      .execute();
    const [entry] = await repos.projects.history(idOf("project", "p1"));
    expect(entry?.settings.emptyTier).toBe("down");
  });

  test("Settings from before the field: writableFolders reads as empty", async () => {
    const repos = await seed();
    const { writableFolders: _omit, ...legacy } = SETTINGS;
    await overwrite(JSON.stringify(legacy));
    expect(
      (await repos.projects.findById(idOf("project", "p1")))?.settings.value.writableFolders,
    ).toEqual([]);
  });

  test("a stored forge outside the known kinds makes the read throw naming the project", async () => {
    const repos = await seed();
    await store.db.updateTable("projects").set({ forge: "svn" }).where("id", "=", "p1").execute();
    await expect(repos.projects.findById(idOf("project", "p1"))).rejects.toThrow(
      /corrupt forge for project p1/,
    );
  });

  test("a stored project id that is invalid makes the read throw naming the project", async () => {
    const repos = await seed();
    await sql`pragma foreign_keys = off`.execute(store.db);
    await store.db.updateTable("projects").set({ id: "bad id" }).execute();
    await expect(repos.projects.list()).rejects.toThrow(
      "corrupt project bad id: invalid project id",
    );
  });

  test("corrupt app settings make get reject", async () => {
    const repos = sqliteRepositories(store.db);
    await store.db
      .insertInto("app_settings")
      .values({ id: 1, version: 1, settings: "not json" })
      .execute();
    await expect(repos.appSettings.get()).rejects.toThrow(/app settings/);
  });

  test("a legacy stored app settings value without reviewerIndependence reads it as false", async () => {
    const repos = sqliteRepositories(store.db);
    const legacy = JSON.stringify({
      projectsRoot: "/data",
      limits: { totalSessions: 8, shapingSessions: 2 },
    });
    await store.db
      .insertInto("app_settings")
      .values({ id: 1, version: 1, settings: legacy })
      .execute();
    expect((await repos.appSettings.get())?.value.reviewerIndependence).toBe(false);
  });

  test("a legacy stored app settings value without outboxRetentionDays reads it as 30", async () => {
    const repos = sqliteRepositories(store.db);
    const legacy = JSON.stringify({
      projectsRoot: "/data",
      limits: { totalSessions: 8, shapingSessions: 2 },
      reviewerIndependence: true,
    });
    await store.db
      .insertInto("app_settings")
      .values({ id: 1, version: 1, settings: legacy })
      .execute();
    const value = (await repos.appSettings.get())?.value;
    expect(value?.reviewerIndependence).toBe(true);
    expect(value?.outboxRetentionDays).toBe(30);
  });

  test("a stored retention outside the choices makes get reject", async () => {
    const repos = sqliteRepositories(store.db);
    const bad = JSON.stringify({
      projectsRoot: "/data",
      limits: { totalSessions: 8, shapingSessions: 2 },
      reviewerIndependence: false,
      outboxRetentionDays: 14,
    });
    await store.db
      .insertInto("app_settings")
      .values({ id: 1, version: 1, settings: bad })
      .execute();
    await expect(repos.appSettings.get()).rejects.toThrow(
      /^corrupt app settings.*settings\.outboxRetentionDays/,
    );
  });

  test("a stored non-boolean reviewerIndependence makes get reject", async () => {
    const repos = sqliteRepositories(store.db);
    const bad = JSON.stringify({
      projectsRoot: "/data",
      limits: { totalSessions: 8, shapingSessions: 2 },
      reviewerIndependence: "yes",
    });
    await store.db
      .insertInto("app_settings")
      .values({ id: 1, version: 1, settings: bad })
      .execute();
    await expect(repos.appSettings.get()).rejects.toThrow(
      /^corrupt app settings.*settings\.reviewerIndependence/,
    );
  });

  test("a new repository instance on the same db reads equal settings", async () => {
    const project = projectOf("p1", "api", 1000);
    await seed();
    expect(await sqliteRepositories(store.db).projects.findById(project.id)).toEqual(project);
  });

  test("a duplicate id rejects instead of mapping to project-exists", async () => {
    const repos = await seed();
    await expect(
      repos.projects.insert(projectOf("p1", "other", 2000), historyOf(1, SETTINGS)),
    ).rejects.toThrow();
  });

  test("the unique index maps a repeated repository inserted in a later transaction", async () => {
    await seed();
    const result = await store.db
      .transaction()
      .execute((trx) =>
        sqliteRepositories(trx).projects.insert(
          projectOf("p2", "api", 2000),
          historyOf(1, SETTINGS),
        ),
      );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("project-exists");
  });
});
