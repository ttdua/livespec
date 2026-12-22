import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { attachProjectors } from "@livespec/store";
import type { Kysely } from "kysely";
import { CHANGE, PROJECT } from "../testing/builders.ts";
import type { UnitsDb } from "../../src/server/deps.ts";
import { unitItemSource } from "../../src/server/item-source.ts";
import { answered, must, planInBuild, setupUnits, type Harness } from "./test-support.ts";
import { attachUnitsLifecycle } from "../../src/server/lifecycle.ts";

type DB = UnitsDb & ReferencesTables;

let h: Harness;
let stop: () => void;
beforeEach(async () => {
  h = await setupUnits({ modules: [referencesMigrations] });
  // The harness store migrated the references tables too.
  const db = h.store.db as unknown as Kysely<DB>;
  attachProjectors(db, [createReferencesProjector<DB>([unitItemSource], (x) => x)]);
  stop = attachUnitsLifecycle(h.bus, h.service, h.deps);
});
afterEach(async () => {
  stop();
  await h.dispose();
});

const items = () =>
  (h.store.db as unknown as Kysely<DB>)
    .selectFrom("reference_items")
    .selectAll()
    .orderBy("title")
    .execute();

test("every unit is indexed with the plan version, name, Verify and files", async () => {
  const [form, api] = await planInBuild(h, "form", "api");
  const version = (await h.repo().plan(CHANGE))!.version;
  expect(await items()).toEqual([
    expect.objectContaining({
      project_id: PROJECT,
      kind: "unit",
      item_id: api,
      version,
      title: "api",
      text: "bun test api.test.ts\nsrc/a.ts",
      state: "active",
      open: 1,
    }),
    expect.objectContaining({ item_id: form, title: "form", state: "active", open: 1 }),
  ]);
});

test("Dropped unit is indexed closed", async () => {
  await planInBuild(h, "form", "api");
  const drop = must(
    await h.service.requestAmendment(CHANGE, { op: "drop", unitName: "api", reason: "r" }, {}),
  );
  const report = await h.bus.publish([answered(drop.requestId, "approve")]);
  expect(report.failures).toEqual([]);
  const api = (await items()).find((i) => i.title === "api");
  expect(api).toMatchObject({ state: "dropped", open: 0 });
  expect(api?.version).toBe((await h.repo().plan(CHANGE))!.version);
});

test("handles units.changed only", () => {
  expect(unitItemSource.name).toBe("units");
  expect(unitItemSource.eventTypes).toEqual(["units.changed"]);
});
