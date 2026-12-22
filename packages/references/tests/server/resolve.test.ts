import { expect, test } from "bun:test";
import { formatChip } from "../../src/domain/chips.ts";
import { removeItem } from "../../src/store/item-index.ts";
import {
  groupByKind,
  resolveChips,
  resolveChipsOf,
  resolveReference,
  resolveReferences,
} from "../../src/server/resolve.ts";
import { countQueries, item, newDb, p1, seed } from "./test-support.ts";

const req = (version: number) => ({ kind: "requirement", id: "r1", version }) as const;

test("Stale reference reports the change", async () => {
  const db = await newDb();
  await seed(db, p1, item("New", { id: "r1", kind: "requirement", version: 3, text: "new text" }));
  const r = await resolveReference(db, p1, req(2));
  expect(r.status).toBe("changed");
  expect(r.referencedVersion).toBe(2);
  if (r.status === "missing") throw new Error("unexpected");
  expect([r.item.version, r.item.title, r.item.text]).toEqual([3, "New", "new text"]);
});

test("Changed carries content, not a diff", async () => {
  const db = await newDb();
  await seed(db, p1, item("New", { id: "r1", kind: "requirement", version: 3 }));
  expect(Object.keys(await resolveReference(db, p1, req(2))).toSorted()).toEqual([
    "item",
    "referencedVersion",
    "status",
  ]);
});

test("Current reference", async () => {
  const db = await newDb();
  await seed(db, p1, item("T", { id: "r1", kind: "requirement", version: 2 }));
  expect((await resolveReference(db, p1, req(2))).status).toBe("current");
});

test("Missing item", async () => {
  const db = await newDb();
  expect(await resolveReference(db, p1, req(1))).toEqual({
    status: "missing",
    referencedVersion: 1,
  });
  await seed(db, p1, item("T", { id: "r1", kind: "requirement" }));
  await removeItem(db, p1, "requirement", "r1");
  expect((await resolveReference(db, p1, req(1))).status).toBe("missing");
});

test("Message chips are resolved in order", async () => {
  const db = await newDb();
  await seed(
    db,
    p1,
    item("C", { id: "c1" }),
    item("R", { id: "r1", kind: "requirement", version: 2 }),
  );
  const text = `see ${formatChip("C", { kind: "change", id: "c1", version: 1 })} and ${formatChip("R", req(2))}`;
  const out = await resolveChips(db, p1, text);
  expect(out.map((o) => [o.chip.reference.id, o.resolution.status])).toEqual([
    ["c1", "current"],
    ["r1", "current"],
  ]);
});

const kinds = ["change", "requirement", "issue"] as const;

test("Batch resolution runs one query per kind", async () => {
  const db = await newDb();
  const refs = Array.from({ length: 50 }, (_, i) => ({
    kind: kinds[i % kinds.length] ?? "change",
    id: `i${i}`,
    version: 1,
  }));
  await seed(db, p1, ...refs.map((r) => item(r.id, { id: r.id, kind: r.kind })));
  const counted = countQueries(db);
  const out = await resolveReferences(counted.db, p1, refs);
  expect(out).toHaveLength(50);
  expect(counted.count()).toBeLessThanOrEqual(3);
});

test("Batch equals per-reference resolution in input order", async () => {
  const db = await newDb();
  await seed(
    db,
    p1,
    item("A", { id: "a", version: 2 }),
    item("B", { id: "b", kind: "requirement", version: 1 }),
  );
  const refs = [
    { kind: "change", id: "a", version: 1 },
    { kind: "requirement", id: "b", version: 1 },
    { kind: "change", id: "zzz", version: 4 },
    { kind: "change", id: "a", version: 1 },
    { kind: "change", id: "a", version: 2 },
  ] as const;
  const expected = await Promise.all(refs.map((r) => resolveReference(db, p1, r)));
  const out = await resolveReferences(db, p1, refs);
  expect(out).toEqual(expected);
  expect(
    out.map((r) => [
      r.status,
      r.referencedVersion,
      r.status === "missing" ? undefined : r.item.version,
    ]),
  ).toEqual([
    ["changed", 1, 2],
    ["current", 1, 1],
    ["missing", 4, undefined],
    ["changed", 1, 2],
    ["current", 2, 2],
  ]);
});

test("Chips of several texts keep order with one query per kind", async () => {
  const db = await newDb();
  await seed(db, p1, item("C", { id: "c1" }), item("R", { id: "r1", kind: "requirement" }));
  const c = formatChip("C", { kind: "change", id: "c1", version: 1 });
  const r = formatChip("R", { kind: "requirement", id: "r1", version: 1 });
  const counted = countQueries(db);
  const out = await resolveChipsOf(counted.db, p1, [`${c} ${r}`, r, `${r} ${c}`]);
  expect(out.map((t) => t.map((o) => [o.chip.reference.id, o.resolution.status]))).toEqual([
    [
      ["c1", "current"],
      ["r1", "current"],
    ],
    [["r1", "current"]],
    [
      ["r1", "current"],
      ["c1", "current"],
    ],
  ]);
  expect(counted.count()).toBeLessThanOrEqual(2);
});

test("resolveChips with chips of two kinds runs at most one query per kind", async () => {
  const db = await newDb();
  await seed(db, p1, item("C", { id: "c1" }), item("R", { id: "r1", kind: "requirement" }));
  const c = formatChip("C", { kind: "change", id: "c1", version: 1 });
  const r = formatChip("R", { kind: "requirement", id: "r1", version: 1 });
  const counted = countQueries(db);
  const out = await resolveChips(counted.db, p1, `${c} ${r} ${c}`);
  expect(out.map((o) => o.chip.reference.id)).toEqual(["c1", "r1", "c1"]);
  expect(counted.count()).toBeLessThanOrEqual(2);
});

test("Empty input runs no query", async () => {
  const counted = countQueries(await newDb());
  expect(await resolveReferences(counted.db, p1, [])).toEqual([]);
  expect(await resolveChipsOf(counted.db, p1, [])).toEqual([]);
  expect(await resolveChipsOf(counted.db, p1, ["no chips"])).toEqual([[]]);
  expect(counted.count()).toBe(0);
});

test("groupByKind dedupes ids per kind in first-seen order", () => {
  const ref = (kind: "change" | "requirement", id: string) => ({ kind, id, version: 1 });
  const groups = groupByKind([
    ref("requirement", "b"),
    ref("change", "a"),
    ref("requirement", "b"),
    ref("requirement", "c"),
    ref("change", "a"),
  ]);
  expect([...groups]).toEqual([
    ["requirement", ["b", "c"]],
    ["change", ["a"]],
  ]);
  expect(groupByKind([]).size).toBe(0);
});
