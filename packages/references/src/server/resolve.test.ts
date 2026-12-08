import { expect, test } from "bun:test";
import { formatChip } from "../domain/chips.ts";
import { removeItem } from "../store/item-index.ts";
import { resolveChips, resolveReference } from "./resolve.ts";
import { item, newDb, p1, seed } from "./test-support.ts";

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
  expect(Object.keys(await resolveReference(db, p1, req(2))).sort()).toEqual([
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
