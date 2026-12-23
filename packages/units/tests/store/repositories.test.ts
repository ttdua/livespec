import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { inMemoryUnitRepositories } from "../fakes/repository.ts";
import { CHANGE, planOf, receiptOf, unitOf } from "../testing/builders.ts";
import { describeUnitRepositoryContract } from "../testing/repository-contract.ts";
import {
  sqliteUnitRepositories,
  unitsMigrations,
  type UnitsTables,
} from "../../src/store/index.ts";

type Db = OutboxTables & UnitsTables;

describeUnitRepositoryContract("sqlite", async () => {
  const store = await createTestStore<Db>({ modules: [unitsMigrations] });
  return { repo: sqliteUnitRepositories(store.db), dispose: () => store.dispose() };
});

describeUnitRepositoryContract("in-memory", async () => ({
  repo: inMemoryUnitRepositories()(),
  dispose: async () => {},
}));

describe("sqlite specifics", () => {
  test("restart keeps plan, units and receipts", async () => {
    const store = await createTestStore<Db>({ modules: [unitsMigrations] });
    try {
      const repo = sqliteUnitRepositories(store.db);
      const unit = unitOf("a");
      await repo.savePlan(planOf(), 0);
      await repo.putUnits([unit]);
      await repo.appendReceipt(receiptOf(unit));
      const reopened = openStore<Db>(store.path);
      try {
        await migrateToLatest(reopened, [storeMigrations, unitsMigrations]);
        const again = sqliteUnitRepositories(reopened);
        expect(await again.plan(CHANGE)).toEqual(planOf());
        expect(await again.units(CHANGE)).toEqual([unit]);
        expect(await again.receipts(CHANGE)).toEqual([receiptOf(unit)]);
      } finally {
        await reopened.destroy();
      }
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt unit id makes the read throw naming the unit", async () => {
    const store = await createTestStore<Db>({ modules: [unitsMigrations] });
    try {
      const repo = sqliteUnitRepositories(store.db);
      await repo.putUnits([unitOf("a")]);
      await store.db.updateTable("unit").set({ contract: "{" }).execute();
      await expect(repo.unitById(unitOf("a").id)).rejects.toThrow("corrupt unit u-a contract");
      expect(idOf("unit", "u-a")).toBeDefined();
    } finally {
      await store.dispose();
    }
  });
});
