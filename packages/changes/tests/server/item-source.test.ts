import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { attachProjectors } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ChangesDb } from "../../src/store/schema.ts";
import { changeItemSource } from "../../src/server/item-source.ts";
import { P1, create, moveTo, must, setupChanges, started, type Harness } from "./test-support.ts";

type DB = ChangesDb & ReferencesTables;

let h: Harness;
beforeEach(async () => {
  h = await setupChanges({ modules: [referencesMigrations] });
  const db = h.store.db as unknown as Kysely<DB>;
  attachProjectors(db, [createReferencesProjector<DB>([changeItemSource], (x) => x)]);
});
afterEach(() => h.dispose());

const items = () =>
  (h.store.db as unknown as Kysely<DB>)
    .selectFrom("reference_items")
    .selectAll()
    .orderBy("title")
    .execute();

test("Started change is indexed with its phase", async () => {
  const change = await started(h, "rate-limit");
  expect(await items()).toEqual([
    expect.objectContaining({
      project_id: P1,
      kind: "change",
      item_id: change.id,
      title: change.name,
      text: "Summary of rate-limit",
      state: "phase define",
      open: 1,
    }),
  ]);
});

test("Not started and paused states", async () => {
  const draft = await create(h, "draft");
  expect((await items()).map((i) => [i.item_id, i.state, i.open])).toEqual([
    [draft.id, "not started", 1],
  ]);
  const running = await started(h, "running");
  must(await h.service.pause(running.id, "user"));
  const byId = new Map((await items()).map((i) => [i.item_id, i]));
  expect(byId.get(running.id)).toMatchObject({ state: "paused", open: 1 });
});

test("Merged change is indexed closed", async () => {
  const shipped = await started(h, "shipped");
  await moveTo(h, shipped.id, "ship");
  h.gates.approve(shipped.id, "ship", 1);
  must(await h.service.recordMerge(shipped.id, "abc"));
  const gone = await started(h, "gone");
  must(await h.service.abandon(gone.id, "user"));
  const byId = new Map((await items()).map((i) => [i.item_id, i]));
  expect(byId.get(shipped.id)).toMatchObject({ state: "merged", open: 0 });
  expect(byId.get(gone.id)).toMatchObject({ state: "abandoned", open: 0 });
});

test("event for an unknown change indexes nothing", async () => {
  const event = {
    type: "change.created",
    occurredAt: new Date(0).toISOString(),
    payload: { changeId: "change_unknown" },
  } as unknown as Parameters<typeof changeItemSource.read>[1];
  expect(await changeItemSource.read(h.store.db as unknown as Kysely<DB>, event)).toEqual([]);
});
