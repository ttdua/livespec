import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppConfig } from "@livespec/config";
import { testAppConfig, type DeepPartial } from "@livespec/config/testing";
import { noopTracer } from "@livespec/contracts/system";
import type { Scope } from "@livespec/di";
import { noopPropagator, noopWebTelemetry, type SentryBunModule } from "@livespec/telemetry";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  ClockToken,
  IdGeneratorToken,
  LoggerToken,
  StoreToken,
  TracePropagatorToken,
  TracerToken,
  WebTelemetryToken,
  type Store,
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
    app = await composeApp(config());
    const tables = await app.resolve(StoreToken).selectFrom("store_effects").selectAll().execute();
    expect(tables).toEqual([]);
    app.resolve(ClockToken);
    app.resolve(IdGeneratorToken);
    app.resolve(TracerToken);
    app.resolve(LoggerToken).info("hello");
    expect(await exists(join(dir, "livespec.db"))).toBe(true);
    expect(await exists(join(dir, "logs", "livespec.log"))).toBe(true);
  });

  test("settings reach the adapters", async () => {
    app = await composeApp(config({ storage: { busyTimeoutMs: 7000 }, log: { level: "warn" } }));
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
    await expect(composeApp(config())).rejects.toThrow();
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
    await expect(composeApp(config())).rejects.toThrow(/unknown-migration/);
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });

  test("compose rejects when databasePath directory is missing", async () => {
    await expect(
      composeApp(config({ storage: { databasePath: join(dir, "missing", "livespec.db") } })),
    ).rejects.toThrow();
  });

  test("first log failure is printed once", async () => {
    const messages: string[] = [];
    app = await composeApp(config(), { err: (m) => messages.push(m) });
    await rm(join(dir, "logs"), { recursive: true });
    await writeFile(join(dir, "logs"), "blocked");
    const logger = app.resolve(LoggerToken);
    logger.error("one");
    logger.error("two");
    expect(messages).toHaveLength(1);
    await app.dispose();
  });
});

/** A stand-in for `@sentry/bun` recording init and close; spans just run their callback. */
function fakeSentry(onClose: () => Promise<void> | void = () => {}) {
  const calls = { load: 0, init: 0, close: 0 };
  const mod = {
    init: () => void calls.init++,
    startSpan: (_o: unknown, fn: (s: unknown) => unknown) =>
      fn({ setAttribute() {}, setStatus() {} }),
    captureException: () => "id",
    continueTrace: (_o: unknown, fn: () => unknown) => fn(),
    getTraceData: () => ({}),
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    close: async () => {
      calls.close++;
      await onClose();
      return true;
    },
  } as unknown as SentryBunModule;
  const loadSentry = async () => {
    calls.load++;
    return mod;
  };
  return { calls, loadSentry };
}

const DSN = "http://public@127.0.0.1:9/1";

describe("composeApp telemetry gate", () => {
  test("No DSN binds the no-op tracer", async () => {
    const { calls, loadSentry } = fakeSentry();
    app = await composeApp(config(), { loadSentry });
    expect(app.resolve(TracerToken)).toBe(noopTracer);
    expect(app.resolve(WebTelemetryToken)).toBe(noopWebTelemetry);
    expect(app.resolve(TracePropagatorToken)).toBe(noopPropagator);
    expect(calls.load).toBe(0);
  });

  test("SDK start failure degrades to no telemetry", async () => {
    const messages: string[] = [];
    const loadSentry = async (): Promise<SentryBunModule> => {
      throw new Error("sdk import failed");
    };
    app = await composeApp(config({ telemetry: { dsn: DSN } }), {
      loadSentry,
      err: (m) => messages.push(m),
    });
    expect(app.resolve(TracerToken)).toBe(noopTracer);
    expect(app.resolve(WebTelemetryToken)).toBe(noopWebTelemetry);
    expect(app.resolve(TracePropagatorToken)).toBe(noopPropagator);
    expect(messages).toEqual(["livespec: telemetry disabled: sdk import failed"]);
  });

  test("DSN binds the Sentry adapters", async () => {
    let storeOpenAtClose: boolean | undefined;
    let store: Store | undefined;
    const { calls, loadSentry } = fakeSentry(async () => {
      storeOpenAtClose = await (store as Store)
        .selectFrom("store_effects")
        .selectAll()
        .execute()
        .then(
          () => true,
          () => false,
        );
    });
    const built = await composeApp(config({ telemetry: { dsn: DSN } }), { loadSentry });
    store = built.resolve(StoreToken);
    expect(calls.init).toBe(1);
    expect(built.resolve(TracerToken)).not.toBe(noopTracer);
    expect(built.resolve(WebTelemetryToken).enabled).toBe(true);
    await built.dispose();
    expect(calls.close).toBe(1);
    expect(storeOpenAtClose).toBe(true);
    await expect(
      (store as Store).selectFrom("store_effects").selectAll().execute(),
    ).rejects.toThrow();
  });

  test("composition failure closes telemetry", async () => {
    const path = join(dir, "livespec.db");
    const seed = new Database(path);
    seed.run("pragma journal_mode = wal");
    seed.run(
      "create table kysely_migration (name varchar(255) primary key, timestamp varchar(255) not null)",
    );
    seed.run("insert into kysely_migration values ('unknown-migration', '2020-01-01')");
    seed.close();
    const { calls, loadSentry } = fakeSentry();
    await expect(composeApp(config({ telemetry: { dsn: DSN } }), { loadSentry })).rejects.toThrow(
      /unknown-migration/,
    );
    expect(calls.close).toBe(1);
    const probe = new Database(path);
    expect(() => probe.run("pragma journal_mode = delete")).not.toThrow();
    probe.close();
  });
});
