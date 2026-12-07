import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppConfig } from "@livespec/config";
import { testAppConfig, type DeepPartial } from "@livespec/config/testing";
import type { Scope } from "@livespec/di";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  AppSettingsToken,
  ClockToken,
  EventBusToken,
  IdGeneratorToken,
  LoggerToken,
  ProjectsToken,
  StoreToken,
  TracerToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir: string;
let app: Scope | undefined;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-compose-"));
});
afterEach(async () => {
  await app?.dispose();
  app = undefined;
  await rm(dir, { recursive: true, force: true });
});

// Runs raw SQL through the store without importing kysely: its compiled-query shape is stable.
const rawQuery = (sql: string) =>
  ({ sql, parameters: [], query: { kind: "RawNode" }, queryId: { queryId: "raw" } }) as never;
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );
const config = (overrides: DeepPartial<AppConfig> = {}) =>
  testAppConfig({
    ...overrides,
    dataDir: dir,
    storage: { databasePath: join(dir, "livespec.db"), ...overrides.storage },
  });

describe("composeApp", () => {
  test("container from AppConfig", async () => {
    app = await composeApp(config(), { home: "/home/u" });
    const tables = await app.resolve(StoreToken).selectFrom("store_effects").selectAll().execute();
    expect(tables).toEqual([]);
    app.resolve(ClockToken);
    app.resolve(IdGeneratorToken);
    app.resolve(TracerToken);
    app.resolve(EventBusToken);
    expect(await app.resolve(ProjectsToken).list()).toEqual([]);
    expect(await app.resolve(StoreToken).selectFrom("projects").selectAll().execute()).toEqual([]);
    app.resolve(AppSettingsToken);
    app.resolve(LoggerToken).info("hello");
    expect(await exists(join(dir, "livespec.db"))).toBe(true);
    expect(await exists(join(dir, "logs", "livespec.log"))).toBe(true);
  });

  test("app settings default from the home directory", async () => {
    app = await composeApp(config(), { home: "/home/u" });
    expect(await app.resolve(AppSettingsToken).get()).toEqual({
      version: 1,
      value: {
        projectsRoot: "/home/u/ls_projects",
        limits: { totalSessions: 8, shapingSessions: 2 },
      },
    });
  });

  test("failed app settings closes the store once", async () => {
    await expect(composeApp(config(), { home: "home/u" })).rejects.toThrow(/home/);
    const path = join(dir, "livespec.db");
    const reader = new Database(path);
    expect(reader.query("select count(*) as n from app_settings").get()).toEqual({ n: 0 });
    reader.close();
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });

  test("settings reach the adapters", async () => {
    app = await composeApp(config({ storage: { busyTimeoutMs: 7000 }, log: { level: "warn" } }), {
      home: "/home/u",
    });
    const res = await app.resolve(StoreToken).executeQuery(rawQuery("pragma busy_timeout"));
    expect(res.rows).toEqual([{ timeout: 7000 }]);
    const logger = app.resolve(LoggerToken);
    logger.info("quiet-info");
    logger.warn("loud-warn");
    await app.dispose();
    const text = await Bun.file(join(dir, "logs", "livespec.log")).text();
    expect(text).toContain("loud-warn");
    expect(text).not.toContain("quiet-info");
  });

  test("failed build closes what was opened", async () => {
    await writeFile(join(dir, "logs"), "not a directory");
    await expect(composeApp(config(), { home: "/home/u" })).rejects.toThrow();
    expect(await exists(join(dir, "livespec.db"))).toBe(true);
    // Leaving WAL mode needs exclusive access, so it only succeeds when no connection is left open.
    const probe = new Database(join(dir, "livespec.db"));
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });

  test("the journal-mode probe detects a connection left open", async () => {
    const path = join(dir, "livespec.db");
    const open = new Database(path, { create: true });
    open.run("pragma journal_mode = wal");
    open.run("create table held (x)");
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).toThrow(/database is locked/);
    probe.close();
    open.close();
  });

  test("failed migration rejects with the original error and closes the store", async () => {
    const path = join(dir, "livespec.db");
    const seed = new Database(path);
    seed.run("pragma journal_mode = wal");
    seed.run(
      "create table kysely_migration (name varchar(255) primary key, timestamp varchar(255) not null)",
    );
    seed.run("insert into kysely_migration values ('unknown-migration', '2020-01-01')");
    seed.close();
    await expect(composeApp(config(), { home: "/home/u" })).rejects.toThrow(/unknown-migration/);
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });

  test("compose rejects when databasePath directory is missing", async () => {
    await expect(
      composeApp(config({ storage: { databasePath: join(dir, "missing", "livespec.db") } }), {
        home: "/home/u",
      }),
    ).rejects.toThrow();
  });

  test("first log failure is printed once", async () => {
    const messages: string[] = [];
    app = await composeApp(config(), { home: "/home/u", err: (m) => messages.push(m) });
    await rm(join(dir, "logs"), { recursive: true });
    await writeFile(join(dir, "logs"), "blocked");
    const logger = app.resolve(LoggerToken);
    logger.error("one");
    logger.error("two");
    expect(messages).toHaveLength(1);
    await app.dispose();
  });
});
