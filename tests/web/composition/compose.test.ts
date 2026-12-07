import { Database } from "bun:sqlite";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AppConfig } from "@livespec/config";
import { testAppConfig, type DeepPartial } from "@livespec/config/testing";
import { composeApp } from "../../../apps/web/src/lib/server/composition/compose.ts";
import {
  ClockToken,
  IdGeneratorToken,
  LoggerToken,
  StoreToken,
  TracerToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-compose-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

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
    const app = await composeApp(config());
    const tables = await app.resolve(StoreToken).selectFrom("store_effects").selectAll().execute();
    expect(tables).toEqual([]);
    app.resolve(ClockToken);
    app.resolve(IdGeneratorToken);
    app.resolve(TracerToken);
    app.resolve(LoggerToken).info("hello");
    expect(await exists(join(dir, "livespec.db"))).toBe(true);
    expect(await exists(join(dir, "logs", "livespec.log"))).toBe(true);
    await app.dispose();
  });

  test("settings reach the adapters", async () => {
    const app = await composeApp(
      config({ storage: { busyTimeoutMs: 7000 }, log: { level: "warn" } }),
    );
    const { sql } = await import("kysely");
    const res = await sql<{ timeout: number }>`pragma busy_timeout`.execute(
      app.resolve(StoreToken),
    );
    expect(res.rows[0]?.timeout).toBe(7000);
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

  test("compose rejects when databasePath directory is missing", async () => {
    await expect(
      composeApp(config({ storage: { databasePath: join(dir, "missing", "livespec.db") } })),
    ).rejects.toThrow();
  });

  test("first log failure is printed once", async () => {
    const messages: string[] = [];
    const app = await composeApp(config(), { err: (m) => messages.push(m) });
    const { rm: rmFs, writeFile: wf } = await import("node:fs/promises");
    await rmFs(join(dir, "logs"), { recursive: true });
    await wf(join(dir, "logs"), "blocked");
    const logger = app.resolve(LoggerToken);
    logger.error("one");
    logger.error("two");
    expect(messages).toHaveLength(1);
    await app.dispose();
  });
});
