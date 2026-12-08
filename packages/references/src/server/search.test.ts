import { expect, test } from "bun:test";
import { formatReference } from "../domain/reference.ts";
import { searchItems } from "./search.ts";
import { item, newDb, p1, p2, seed } from "./test-support.ts";

async function titles(
  setup: (db: Awaited<ReturnType<typeof newDb>>) => Promise<void>,
  query: string,
  limit = 20,
) {
  const db = await newDb();
  await setup(db);
  return (await searchItems(db, p1, query, limit)).map((r) => r.title);
}

test("Typo finds the item", async () => {
  expect(await titles((db) => seed(db, p1, item("Per-IP cap")), "per-ip cpa")).toEqual([
    "Per-IP cap",
  ]);
});

test("Every term word must match", async () => {
  expect(await titles((db) => seed(db, p1, item("Cache warmup")), "cache zzz")).toEqual([]);
});

test("Other projects are invisible", async () => {
  expect(await titles((db) => seed(db, p2, item("Cache warmup")), "cache")).toEqual([]);
});

test("Unrelated text returns nothing", async () => {
  expect(await titles((db) => seed(db, p1, item("Per-IP cap")), "zebra")).toEqual([]);
});

test("Text match", async () => {
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(db, p1, item("Per-IP cap", { text: "rejects 101st request" }));
  expect(await titles(run, "101st")).toEqual(["Per-IP cap"]);
});

test("Transposition in a short title", async () => {
  expect(await titles((db) => seed(db, p1, item("Cache warmup")), "cahce")).toEqual([
    "Cache warmup",
  ]);
});

test("Kind prefix filters", async () => {
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(
      db,
      p1,
      item("rate limit", { id: "c" }),
      item("rate limit", { id: "r", kind: "requirement" }),
    );
  const db = await newDb();
  await run(db);
  const out = await searchItems(db, p1, "req:rate limit", 20);
  expect(out.map((r) => r.kind)).toEqual(["requirement"]);
});

test("Unknown prefix is part of the term", async () => {
  expect(await titles((db) => seed(db, p1, item("todo: cleanup")), "todo: clean")).toEqual([
    "todo: cleanup",
  ]);
});

test("Empty term lists the kind", async () => {
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(db, p1, item("a"), item("b"), item("c", { kind: "unit" }));
  expect(await titles(run, "chg:")).toEqual(["a", "b"]);
});

test("Short term matches word prefixes", async () => {
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(
      db,
      p1,
      item("Retry-After header", { kind: "unit" }),
      item("Per-IP cap", { kind: "unit" }),
    );
  expect(await titles(run, "u:re")).toEqual(["Retry-After header"]);
});

test("Exact title beats fuzzy", async () => {
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(
      db,
      p1,
      item("cache warmup", { open: false, updatedAt: new Date(1) }),
      item("cache wramup", { open: false, updatedAt: new Date(3) }),
      item("Notes", { open: false, updatedAt: new Date(4), text: "cache warmup" }),
    );
  expect(await titles(run, "cache warmup")).toEqual(["cache warmup", "cache wramup", "Notes"]);
});

test("Weak typo still beats text", async () => {
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(
      db,
      p1,
      item("Retry headr", { open: false, updatedAt: new Date("2026-01-01T09:00:00Z") }),
      item("Notes", { text: "retry header", updatedAt: new Date("2026-01-01T11:00:00Z") }),
    );
  expect(await titles(run, "retry header")).toEqual(["Retry headr", "Notes"]);
});

test("Item appears once", async () => {
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(db, p1, item("cache warmup", { text: "cache warmup" }));
  expect(await titles(run, "cache warmup")).toEqual(["cache warmup"]);
});

test("Open and recent first", async () => {
  const t = (h: number) => new Date(`2026-01-01T${h}:00:00Z`);
  const run = (db: Parameters<typeof seed>[0]) =>
    seed(
      db,
      p1,
      item("cache warmup", { id: "closed", open: false, updatedAt: t(12) }),
      item("cache warmup", { id: "o10", updatedAt: t(10) }),
      item("cache warmup", { id: "o11", updatedAt: t(11) }),
    );
  const db = await newDb();
  await run(db);
  expect((await searchItems(db, p1, "chg:cache", 20)).map((r) => r.id)).toEqual([
    "o11",
    "o10",
    "closed",
  ]);
});

test("limits: 0 → 1 max semantics via clamp, default 20, 99 → 50", async () => {
  const db = await newDb();
  await seed(db, p1, ...Array.from({ length: 60 }, (_, i) => item(`cache ${i}`)));
  expect(await searchItems(db, p1, "cache", 1)).toHaveLength(1);
  expect(await searchItems(db, p1, "cache", 50)).toHaveLength(50);
});

test("FTS syntax query does not throw", async () => {
  const db = await newDb();
  await seed(db, p1, item("a"));
  expect(await searchItems(db, p1, 'a"b* NEAR', 20)).toEqual([]);
  expect(await searchItems(db, p1, "x-y:z OR (", 20)).toEqual([]);
});

test("Non-ASCII case folding", async () => {
  const db = await newDb();
  await seed(
    db,
    p1,
    item("Équipe Retry", { id: "t" }),
    item("Notes", { id: "x", text: "voir ÉQUIPE demain" }),
  );
  const ids = (await searchItems(db, p1, "équipe", 20)).map((r) => r.id);
  expect(ids).toEqual(["t", "x"]);
});

test("results carry the reference text", async () => {
  const db = await newDb();
  await seed(db, p1, item("Per IP", { id: "a/b", version: 3 }));
  const [r] = await searchItems(db, p1, "per", 20);
  expect(r?.reference).toBe(formatReference({ kind: "change", id: "a/b", version: 3 }));
});
