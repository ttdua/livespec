import { afterEach, beforeEach, expect, test } from "bun:test";
import { idOf, type ShapingId } from "@livespec/contracts";
import { noopTracer } from "@livespec/contracts/fakes";
import {
  createReferenceSearch,
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { attachProjectors } from "@livespec/store";
import type { Kysely } from "kysely";
import type { FakeDb } from "../fakes/index.ts";
import { shapingItemSource } from "../../src/server/item-source.ts";
import {
  P1,
  approveReview,
  brief,
  issue,
  must,
  open,
  setupShapings,
  type Harness,
} from "./test-support.ts";

type DB = FakeDb & ReferencesTables;

let h: Harness;
let db: Kysely<DB>;

beforeEach(async () => {
  h = await setupShapings({ modules: [referencesMigrations] });
  db = h.store.db;
  attachProjectors(db, [createReferencesProjector<DB>([shapingItemSource], (x) => x)]);
});
afterEach(() => h.dispose());

async function indexed(id: ShapingId) {
  const search = createReferenceSearch({ db, tracer: noopTracer });
  const [resolution] = await search.resolveMany(P1, [{ kind: "shaping", id, version: 1 }]);
  if (resolution === undefined || resolution.status === "missing") {
    throw new Error(`shaping ${id} is not indexed`);
  }
  return resolution.item;
}

const finding = {
  claim: "the cap is missing",
  status: "confirmed",
  evidence: [{ kind: "link", url: "https://example.test" }],
};

async function atVersionTwo() {
  const s = await open(h, { sources: [{ ...issue(12), title: "Per-IP cap" }] });
  must(await h.service.recordFindings(s.id, [finding], "agent"));
  return s;
}

test("Shaping is indexed", async () => {
  const s = await atVersionTwo();
  const item = await indexed(s.id);
  expect(item).toMatchObject({ version: 2, title: "Rate limits", state: "active", open: true });
  expect(item.text).toBe("Per-IP cap\nthe cap is missing");
});

test("Progress and the brief keep the version", async () => {
  const s = await atVersionTwo();
  must(await h.service.recordProgress(s.id, "reading the router", "agent"));
  must(await h.service.submitBrief(s.id, brief(), "agent"));
  expect(await indexed(s.id)).toMatchObject({ version: 2, state: "in review", open: true });
});

test("A new source raises the version", async () => {
  const s = await atVersionTwo();
  must(await h.service.submitBrief(s.id, brief(), "agent"));
  must(await h.service.addSources(s.id, [issue(13)], "agent"));
  expect(await indexed(s.id)).toMatchObject({ version: 3, state: "in review" });
});

test("Declined Shaping is indexed closed", async () => {
  const s = await atVersionTwo();
  must(await h.service.decline(s.id, "not needed", "user"));
  expect(await indexed(s.id)).toMatchObject({ state: "declined", open: false });
});

test("Approved Shaping is indexed closed", async () => {
  const s = await atVersionTwo();
  must(await h.service.submitBrief(s.id, brief(), "agent"));
  must(await approveReview(h.deps, s.id));
  expect(await indexed(s.id)).toMatchObject({ version: 2, state: "approved", open: false });
});

test("Queued Shaping is indexed open", async () => {
  h.limit.set(0);
  const s = await open(h);
  expect(await indexed(s.id)).toMatchObject({ version: 1, state: "queued", open: true });
});

test("only the latest version of an issue source is in the text", async () => {
  const s = await open(h);
  must(await h.service.addSources(s.id, [{ ...issue(12, "v2"), title: "Renamed" }], "agent"));
  expect((await indexed(s.id)).text).toBe("Renamed");
});

test("an event for an unknown Shaping indexes nothing", async () => {
  const event = {
    type: "shaping.opened",
    payload: { shapingId: idOf("shaping", "nope") },
    occurredAt: new Date(0).toISOString(),
  } as unknown as Parameters<typeof shapingItemSource.read>[1];
  expect(await shapingItemSource.read(db, event)).toEqual([]);
});
