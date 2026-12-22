import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describeUsageContract } from "@livespec/contracts/testing";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { usageRecord } from "../testing.ts";
import { usageMigrations } from "../../src/store/migrations.ts";
import { recordToRow } from "../../src/store/rows.ts";
import type { UsageTables } from "../../src/store/schema.ts";
import { SqliteUsage } from "../../src/store/sqlite-usage.ts";

type Db = OutboxTables & UsageTables;
const stores: TestStore<Db>[] = [];
afterAll(() => Promise.all(stores.map((s) => s.dispose())));

async function fresh(): Promise<TestStore<Db>> {
  const store = await createTestStore<Db>({ modules: [usageMigrations] });
  stores.push(store);
  return store;
}

describeUsageContract("SqliteUsage", async () => ({ usage: new SqliteUsage((await fresh()).db) }));

test("records survive a restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "livespec-usage-"));
  try {
    const path = join(dir, "store.sqlite");
    const record = usageRecord({
      changeId: idOf("change", "chg-1"),
      tier: "deep",
      effort: "high",
      phaseKind: "build",
      deciderEntry: "e1",
    });
    const first = openStore<Db>(path);
    await migrateToLatest(first, [storeMigrations, usageMigrations]);
    await new SqliteUsage(first).record(record);
    await first.destroy();
    const second = openStore<Db>(path);
    try {
      expect(await new SqliteUsage(second).list({})).toEqual([record]);
    } finally {
      await second.destroy();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("negative or non-integer counts and durations are rejected, nothing stored", async () => {
  const usage = new SqliteUsage((await fresh()).db);
  const base = usageRecord();
  await expect(
    usage.record({ ...base, tokens: { ...base.tokens, output: -1 } }),
  ).rejects.toBeInstanceOf(RangeError);
  await expect(
    usage.record({ ...base, tokens: { ...base.tokens, input: 1.5 } }),
  ).rejects.toBeInstanceOf(RangeError);
  await expect(usage.record({ ...base, durationMs: -1 })).rejects.toBeInstanceOf(RangeError);
  expect(await usage.list({})).toEqual([]);
});

test("a corrupt usage record row throws naming its id", async () => {
  const { db } = await fresh();
  await db
    .insertInto("usage_records")
    .values({ ...recordToRow(usageRecord()), id: "bad-rec", role: "wizard" })
    .execute();
  await expect(new SqliteUsage(db).list({})).rejects.toThrow("corrupt usage record bad-rec");
});

test("a usage record row with an invalid id names the record", async () => {
  const { db } = await fresh();
  await db
    .insertInto("usage_records")
    .values({ ...recordToRow(usageRecord()), id: "bad-rec", project_id: "bad id" })
    .execute();
  await expect(new SqliteUsage(db).list({})).rejects.toThrow(
    "corrupt usage record bad-rec: invalid project id",
  );
});
