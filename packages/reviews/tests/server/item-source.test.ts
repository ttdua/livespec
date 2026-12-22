import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { attachProjectors } from "@livespec/store";
import type { Kysely } from "kysely";
import { CHANGE, PROJECT } from "../testing/builders.ts";
import type { ReviewsDb } from "../../src/server/deps.ts";
import { findingItemSource } from "../../src/server/item-source.ts";
import { findingItem, must, setupReviews, type Harness } from "./test-support.ts";

type DB = ReviewsDb & ReferencesTables;

let h: Harness;
beforeEach(async () => {
  h = await setupReviews({ modules: [referencesMigrations] });
  const db = h.store.db as unknown as Kysely<DB>;
  attachProjectors(db, [createReferencesProjector<DB>([findingItemSource], (x) => x)]);
});
afterEach(() => h.dispose());

const items = () =>
  (h.store.db as unknown as Kysely<DB>)
    .selectFrom("reference_items")
    .selectAll()
    .orderBy("item_id")
    .execute();

test("Finding resolves as evidence", async () => {
  const round = must(await h.open());
  const added = must(await h.service.submitFindings(round.id, [findingItem()]));
  expect(await items()).toEqual([
    expect.objectContaining({
      project_id: PROJECT,
      kind: "finding",
      item_id: added.accepted[0]?.id,
      title: "Missing guard",
      state: "open",
      open: 1,
    }),
  ]);
});

test("closing a finding closes its item and adds the disposition to its text", async () => {
  const round = must(await h.open());
  const added = must(await h.service.submitFindings(round.id, [findingItem()]));
  must(
    await h.service.closeFindings(CHANGE, [
      { findingId: added.accepted[0]?.id, kind: "rejected", reason: "not real" },
    ]),
  );
  const [row] = await items();
  expect(row).toMatchObject({ open: 0 });
  expect(row?.text).toContain("not real");
  expect(row?.text).toContain("it breaks");
});

test("Unrelated writes do not stale a decision", async () => {
  const round = must(await h.open());
  const first = must(await h.service.submitFindings(round.id, [findingItem()]));
  const before = (await items())[0]?.version;
  must(await h.service.submitFindings(round.id, [findingItem({ title: "Second" })]));
  const rows = await items();
  expect(rows).toHaveLength(2);
  expect(rows.find((r) => r.item_id === first.accepted[0]?.id)?.version).toBe(before);
});
