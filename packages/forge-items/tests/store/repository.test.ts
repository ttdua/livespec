import { idOf } from "@livespec/contracts";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { KyselyPlugin } from "kysely";
import type { OutboxTables } from "@livespec/store";
import type { ForgeItemCopy } from "../../src/domain/forge-item.ts";
import { sqliteForgeItemRepository } from "../../src/store/forge-item-repository.ts";
import { forgeItemsMigrations } from "../../src/store/migrations.ts";
import type { ForgeItemsTables } from "../../src/store/schema.ts";

type DB = OutboxTables & ForgeItemsTables;

const P1 = idOf("project", "p1");
const P2 = idOf("project", "p2");
const AT = new Date("2027-01-06T10:00:00Z");

const copy = (number: number, patch: Partial<ForgeItemCopy> = {}): ForgeItemCopy => ({
  kind: "issue",
  number,
  title: `Item ${number}`,
  body: "",
  state: "open",
  version: 1,
  readAt: AT,
  ...patch,
});

let store: TestStore<DB>;
beforeEach(async () => {
  store = await createTestStore<DB>({ modules: [forgeItemsMigrations] });
});
afterEach(() => store.dispose());

const repo = () => sqliteForgeItemRepository(store.db);

describe("forge item repository", () => {
  test("Same number in two projects", async () => {
    await repo().saveCopy(P1, copy(12, { title: "one" }));
    await repo().saveCopy(P2, copy(12, { title: "two", kind: "pull-request", state: "merged" }));
    expect((await repo().find(P1, [12])).copies.get(12)).toEqual(copy(12, { title: "one" }));
    expect((await repo().find(P2, [12])).copies.get(12)).toEqual(
      copy(12, { title: "two", kind: "pull-request", state: "merged" }),
    );
  });

  test("saving a copy again replaces it", async () => {
    await repo().saveCopy(P1, copy(12));
    await repo().saveCopy(P1, copy(12, { title: "new", version: 2 }));
    expect([...(await repo().find(P1, [12])).copies.values()]).toEqual([
      copy(12, { title: "new", version: 2 }),
    ]);
  });

  test("a stored copy removes the miss of its number", async () => {
    await repo().saveMiss(P1, 12, AT);
    await repo().saveMiss(P2, 12, AT);
    await repo().saveCopy(P1, copy(12));
    expect((await repo().find(P1, [12])).misses.size).toBe(0);
    expect((await repo().find(P2, [12])).misses.get(12)).toEqual(AT);
  });

  test("a miss is not stored for a number with a copy", async () => {
    await repo().saveCopy(P1, copy(12));
    await repo().saveMiss(P1, 12, AT);
    expect((await repo().find(P1, [12])).misses.size).toBe(0);
  });

  test("a later miss moves the time of the check", async () => {
    const later = new Date(AT.getTime() + 60_000);
    await repo().saveMiss(P1, 9, AT);
    await repo().saveMiss(P1, 9, later);
    expect((await repo().find(P1, [9])).misses.get(9)).toEqual(later);
  });

  test("a body of 60 000 characters with quotes and emoji reads back equal", async () => {
    const chunk = `"quoted" 'single' \\ 🚀\n`;
    const body = chunk.repeat(Math.ceil(60_000 / chunk.length));
    expect(body.length).toBeGreaterThanOrEqual(60_000);
    const stored = copy(12, { title: `"T" 🎉`, body });
    await repo().saveCopy(P1, stored);
    expect((await repo().find(P1, [12])).copies.get(12)).toEqual(stored);
  });

  test("a lookup of 40 items runs one query per table", async () => {
    const numbers = Array.from({ length: 40 }, (_, i) => i + 1);
    for (const n of numbers.slice(0, 20)) await repo().saveCopy(P1, copy(n));
    for (const n of numbers.slice(20)) await repo().saveMiss(P1, n, AT);
    const tables: string[] = [];
    const counting: KyselyPlugin = {
      transformQuery: ({ node }) => {
        tables.push(node.kind);
        return node;
      },
      transformResult: ({ result }) => Promise.resolve(result),
    };
    const db = store.db.withPlugin(counting);
    const found = await sqliteForgeItemRepository(db).find(P1, numbers);
    expect([found.copies.size, found.misses.size]).toEqual([20, 20]);
    expect(tables).toEqual(["SelectQueryNode", "SelectQueryNode"]);
  });

  test("no numbers run no query", async () => {
    expect(await repo().find(P1, [])).toEqual({ copies: new Map(), misses: new Map() });
  });
});
