import { afterAll, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { usageMigrations } from "../../src/store/migrations.ts";
import type { UsageTables } from "../../src/store/schema.ts";
import { SettingsRepository } from "../../src/store/settings-repository.ts";

const NOW = new Date("2026-12-01T00:00:00.000Z");
const stores: { dispose(): Promise<void> }[] = [];
afterAll(() => Promise.all(stores.map((s) => s.dispose())));

async function repo() {
  const store = await createTestStore<OutboxTables & UsageTables>({ modules: [usageMigrations] });
  stores.push(store);
  return new SettingsRepository(store.db);
}

test("get seeds the default at version 1", async () => {
  expect(await (await repo()).get(NOW)).toEqual({ version: 1, value: { retentionDays: 92 } });
});

test("update at the current version bumps it to 2", async () => {
  const r = await repo();
  await r.get(NOW);
  expect(await r.update(1, { retentionDays: 30 }, NOW)).toEqual({
    version: 2,
    value: { retentionDays: 30 },
  });
  expect(await r.get(NOW)).toEqual({ version: 2, value: { retentionDays: 30 } });
});

test("update at a stale version returns undefined and changes nothing", async () => {
  const r = await repo();
  await r.get(NOW);
  await r.update(1, { retentionDays: 30 }, NOW);
  expect(await r.update(1, { retentionDays: 5 }, NOW)).toBeUndefined();
  expect(await r.get(NOW)).toEqual({ version: 2, value: { retentionDays: 30 } });
});
