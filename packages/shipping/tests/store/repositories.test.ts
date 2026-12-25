import { describe, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import {
  shippingMigrations,
  sqliteShipmentRepositories,
  type ShipmentTable,
  type ShippingTables,
} from "../../src/store/index.ts";
import { CHANGE, shipmentIn } from "../testing/builders.ts";
import { describeShipmentRepositoryContract } from "../testing/repository-contract.ts";

type Db = OutboxTables & ShippingTables;

const newStore = () => createTestStore<Db>({ modules: [shippingMigrations] });

describeShipmentRepositoryContract("sqlite", async () => {
  const store = await newStore();
  return {
    repo: sqliteShipmentRepositories(store.db),
    reopen: () => sqliteShipmentRepositories(store.db),
    dispose: () => store.dispose(),
  };
});

describe("sqlite specifics", () => {
  const CORRUPT: [string, Partial<ShipmentTable>][] = [
    ["pull text", { pull: "{" }],
    ["pull shape", { pull: '{"number":"7"}' }],
    ["problem", { problem: '{"step":"other","code":"c","message":"m"}' }],
    ["stage", { stage: "bogus" }],
    ["missing pull", { pull: null }],
    ["missing merge commit", { merge_sha: null }],
    ["missing problem", { problem: null }],
    ["request id", { request_id: "" }],
    ["waiting approval value", { stage: "merging", approval_waiting: 2 }],
    ["waiting approval outside merging", { approval_waiting: 1 }],
  ];

  test.each(CORRUPT)("a corrupt %s makes the read throw naming the change", async (_n, patch) => {
    const store = await newStore();
    try {
      const repo = sqliteShipmentRepositories(store.db);
      await repo.insert(shipmentIn.unrecorded());
      await store.db.updateTable("shipment").set(patch).execute();
      await expect(repo.get(CHANGE)).rejects.toThrow(`corrupt shipment ${CHANGE}`);
    } finally {
      await store.dispose();
    }
  });
});
