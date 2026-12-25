import { parseReference } from "@livespec/references";
import {
  createReferenceSearch,
  createReferencesProjector,
  referencesMigrations,
  type ReferencesTables,
} from "@livespec/references/server";
import { noopTracer } from "@livespec/contracts/fakes";
import { attachProjectors } from "@livespec/store";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { Kysely } from "kysely";
import type { ForgeItemsDb } from "../../src/server/forge-items-service.ts";
import { forgeItemSource } from "../../src/server/item-source.ts";
import { FakeForgeItemsForge, forgeItem } from "../testing/index.ts";
import { issue, P1, pullRequest, setupService } from "./test-support.ts";

type DB = ForgeItemsDb & ReferencesTables;

let h: Awaited<ReturnType<typeof setupService>>;
let forge: FakeForgeItemsForge;
let db: Kysely<DB>;

beforeEach(async () => {
  forge = new FakeForgeItemsForge();
  h = await setupService(forge, [referencesMigrations]);
  db = h.store.db;
  attachProjectors(db, [createReferencesProjector<DB>([forgeItemSource], (x) => x)]);
});
afterEach(() => h.dispose());

const search = () => createReferenceSearch({ db, tracer: noopTracer });
const reference = (text: string) => {
  const parsed = parseReference(text);
  if (!parsed.ok) throw new Error(`bad reference ${text}`);
  return parsed.value;
};

async function load(item = issue(12), patch = {}, state: "open" | "closed" = "open") {
  const call = forge.calls.length;
  const loaded = h.service.load(P1, [item], "now");
  await forge.answer(call, [
    forgeItem(item.number, state, { title: "Rate limit bug", body: "Too many calls", ...patch }),
  ]);
  return loaded;
}

describe("forgeItemSource", () => {
  test("Loaded issue is searchable", async () => {
    await load();
    for (const query of ["is:rate", "is:12"]) {
      const found = await search().search(P1, query);
      expect(found.map((r) => r.title)).toEqual(["Rate limit bug"]);
    }
    expect(await search().resolve(P1, reference("ref:issue/12@1"))).toMatchObject({
      status: "current",
      item: { path: "#12", text: "Too many calls", state: "open", open: true },
    });
  });

  test("Changed issue", async () => {
    await load();
    await load(issue(12), {}, "closed");
    expect(await search().resolve(P1, reference("ref:issue/12@1"))).toMatchObject({
      status: "changed",
      item: { version: 2, state: "closed", open: false },
    });
  });

  test("a number whose kind changes leaves one index entry", async () => {
    await load();
    await load(pullRequest(12), { kind: "pull-request" });
    const rows = await db.selectFrom("reference_items").select(["kind", "item_id"]).execute();
    expect(rows).toEqual([{ kind: "pull-request", item_id: "12" }]);
  });
});
