import { afterEach, beforeEach, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { attachProjectors } from "@livespec/store";
import type { Kysely } from "kysely";
import { CHANGE, PROJECT, rawUnit } from "../testing/builders.ts";
import type { UnitsDb } from "../../src/server/deps.ts";
import { unitItemSource } from "../../src/server/item-source.ts";
import {
  answered,
  must,
  planInBuild,
  rawPlan,
  round,
  setupUnits,
  type Harness,
} from "./test-support.ts";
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

test("every unit is indexed with its own version, name, Verify and files", async () => {
  const [form, api] = await planInBuild(h, "form", "api");
  expect(await items()).toEqual([
    expect.objectContaining({
      project_id: PROJECT,
      kind: "unit",
      item_id: api,
      version: 1,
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
  expect(api?.version).toBe(2);
  expect((await items()).find((i) => i.title === "form")?.version).toBe(1);
});

test("handles units.changed only", () => {
  expect(unitItemSource.name).toBe("units");
  expect(unitItemSource.eventTypes).toEqual(["units.changed"]);
});

const write = async (...verify: string[]) =>
  must(
    await h.service.writePlan(
      CHANGE,
      ["form", "api"].map((name, n) => rawUnit(name, { verify: verify[n] })),
      { actor: "agent" },
    ),
  );

const versions = async () => (await items()).map((i) => [i.title, i.version]);

test("Only the changed unit gets a new version", async () => {
  await write("bun test form.ts", "bun test api.ts");
  await write("bun test other.ts", "bun test api.ts");
  expect(await versions()).toEqual([
    ["api", 1],
    ["form", 2],
  ]);
});

test("Receipt of another unit", async () => {
  const [form] = await planInBuild(h, "form", "api");
  await round(h, form!, "form", "red");
  expect((await h.repo().plan(CHANGE))!.version).toBeGreaterThan(2);
  expect(await versions()).toEqual([
    ["api", 1],
    ["form", 1],
  ]);
});

test("Many units, one query", async () => {
  const count = async (...names: string[]) => {
    must(await h.service.writePlan(CHANGE, rawPlan(...names), { actor: "agent" }));
    let queries = 0;
    const counted = h.store.db.withPlugin({
      transformQuery: ({ node }) => {
        queries += 1;
        return node;
      },
      transformResult: async ({ result }) => result,
    });
    const ops = await unitItemSource.read(counted, {
      id: idOf("event", "count"),
      type: "units.changed",
      occurredAt: new Date(0),
      projectId: PROJECT,
      payload: { changeId: CHANGE, version: 1 },
    });
    return { queries, indexed: ops.length };
  };
  expect(await count("u0")).toEqual({ queries: 1, indexed: 1 });
  const twenty = Array.from({ length: 20 }, (_, n) => `u${n}`);
  expect(await count(...twenty)).toEqual({ queries: 1, indexed: 20 });
});
