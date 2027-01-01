import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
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

describe("versions migration", () => {
  test("Stored before the versions", async () => {
    const [first] = Object.keys(unitsMigrations.migrations);
    const before = {
      module: "units",
      migrations: { [first!]: unitsMigrations.migrations[first!]! },
    };
    const store = await createTestStore<Db>({ modules: [before] });
    try {
      await sql`
        insert into unit_plan (change_id, project_id, change_name, version)
        values (${CHANGE}, 'prj-1', 'add-login', 7)
      `.execute(store.db);
      await sql`
        insert into unit (id, change_id, name, position, contract, classification, digest, dropped, budget_from)
        values ('u-a', ${CHANGE}, 'a', 0, ${JSON.stringify(unitOf("a").contract)},
          ${JSON.stringify(unitOf("a").classification)}, 'd-a', 0, 0)
      `.execute(store.db);
      await migrateToLatest(store.db, [storeMigrations, unitsMigrations]);
      const repo = sqliteUnitRepositories(store.db);
      expect(await repo.units(CHANGE)).toMatchObject([{ name: "a", version: 7 }]);
      expect(await repo.plan(CHANGE)).toMatchObject({
        version: 7,
        revision: 7,
        revisedAt: new Date(0),
      });
    } finally {
      await store.dispose();
    }
  });
});
