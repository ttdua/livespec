import { describe, expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { DocItem, ItemByKind, OpenDelta, SpecLock } from "@livespec/durable-docs";
import { capability, deltaOp, requirement, term } from "@livespec/durable-docs/testing";
import { badgesFor } from "../../../apps/web/src/lib/features/specs/domain.ts";

const projectId = idOf("project", "project-1");
const a = idOf("change", "a");
const b = idOf("change", "b");
const names = new Map<ChangeId, string>([
  [a, "a-change"],
  [b, "b-change"],
]);

const cap = capability({ id: idOf("doc", "cap"), name: "rate-limit" });
const req = requirement({ id: idOf("doc", "req"), capabilityId: cap.id, name: "Per-IP cap" });
const req2 = requirement({ id: idOf("doc", "req2"), capabilityId: cap.id, name: "Burst" });
const cterm = term({ id: idOf("doc", "term"), term: "Cap" });
const product: ItemByKind["product"] = {
  id: idOf("doc", "product"),
  kind: "product",
  version: 1,
  content: { text: "P" },
};
const constraints: ItemByKind["constraints"] = {
  id: idOf("doc", "constraints"),
  kind: "constraints",
  version: 1,
  content: { text: "C" },
};
const living: readonly DocItem[] = [cap, req, req2, cterm, product, constraints];

function lock(key: string, changeId: ChangeId, scope: "item" | "capability" = "item"): SpecLock {
  return { projectId, key, scope, capabilityId: scope === "capability" ? cap.id : null, changeId };
}

function delta(changeId: ChangeId, ...ops: OpenDelta["ops"][number][]): OpenDelta {
  return { changeId, ops, itemIds: ops.map((o) => o.itemId) };
}

function run(o: { locks?: SpecLock[]; open?: OpenDelta[]; items?: readonly DocItem[] }) {
  return badgesFor({
    living: o.items ?? living,
    locks: o.locks ?? [],
    open: o.open ?? [],
    names,
  });
}

function names_(map: ReturnType<typeof run>, id: string): string[] {
  return (map.get(idOf("doc", id)) ?? []).map((x) => x.name);
}

describe("badgesFor", () => {
  test("an op on the item badges it", () => {
    const map = run({
      open: [
        delta(
          a,
          deltaOp({
            itemId: cterm.id,
            op: "change",
            changeId: a,
            kind: "glossary-term",
            content: { term: "Cap", definition: "x" },
          }),
        ),
      ],
    });
    expect(names_(map, "term")).toEqual(["a-change"]);
    expect(map.get(cap.id)).toBeUndefined();
  });

  test("a lock keyed by the item id badges it", () => {
    expect(names_(run({ locks: [lock("term", a)] }), "term")).toEqual(["a-change"]);
  });

  test("the product and constraints lock keys badge their items", () => {
    const map = run({ locks: [lock("product", a), lock("constraints", b)] });
    expect(names_(map, "product")).toEqual(["a-change"]);
    expect(names_(map, "constraints")).toEqual(["b-change"]);
  });

  test("a capability-scope lock badges the capability and each requirement", () => {
    const map = run({ locks: [lock("cap", a, "capability")] });
    expect(names_(map, "cap")).toEqual(["a-change"]);
    expect(names_(map, "req")).toEqual(["a-change"]);
    expect(names_(map, "req2")).toEqual(["a-change"]);
    expect(map.get(cterm.id)).toBeUndefined();
  });

  test("a capability remove op badges the capability and each requirement", () => {
    const map = run({
      open: [delta(a, deltaOp({ itemId: cap.id, op: "remove", changeId: a, kind: "capability" }))],
    });
    expect(names_(map, "cap")).toEqual(["a-change"]);
    expect(names_(map, "req")).toEqual(["a-change"]);
    expect(names_(map, "req2")).toEqual(["a-change"]);
  });

  test("a capability change op with a new name does the same", () => {
    const map = run({
      open: [
        delta(
          a,
          deltaOp({
            itemId: cap.id,
            op: "change",
            changeId: a,
            kind: "capability",
            content: { name: "limits", purpose: "", paths: [] },
          }),
        ),
      ],
    });
    expect(names_(map, "req")).toEqual(["a-change"]);
    expect(names_(map, "req2")).toEqual(["a-change"]);
  });

  test("a capability change op keeping the name badges only the capability", () => {
    const map = run({
      open: [
        delta(
          a,
          deltaOp({
            itemId: cap.id,
            op: "change",
            changeId: a,
            kind: "capability",
            content: { name: "rate-limit", purpose: "new", paths: [] },
          }),
        ),
      ],
    });
    expect(names_(map, "cap")).toEqual(["a-change"]);
    expect(map.get(req.id)).toBeUndefined();
  });

  test("a requirement op rolls up to its capability", () => {
    const map = run({
      open: [
        delta(
          a,
          deltaOp({
            itemId: req.id,
            op: "change",
            changeId: a,
            kind: "requirement",
            content: {
              capabilityId: cap.id,
              name: "Per-IP cap",
              text: "t",
              position: 1,
              scenarios: [],
            },
          }),
        ),
      ],
    });
    expect(names_(map, "req")).toEqual(["a-change"]);
    expect(names_(map, "cap")).toEqual(["a-change"]);
    expect(map.get(req2.id)).toBeUndefined();
  });

  test("a requirement lock rolls up to its capability", () => {
    const map = run({ locks: [lock("req", a)] });
    expect(names_(map, "cap")).toEqual(["a-change"]);
  });

  test("a requirement add that is not living rolls up via capabilityId only", () => {
    const fresh = idOf("doc", "fresh");
    const map = run({
      open: [
        delta(
          a,
          deltaOp({
            itemId: fresh,
            op: "add",
            changeId: a,
            kind: "requirement",
            content: { capabilityId: cap.id, name: "New", text: "t", position: 1, scenarios: [] },
          }),
        ),
      ],
    });
    expect(names_(map, "cap")).toEqual(["a-change"]);
    expect(map.has(fresh)).toBe(false);
    expect(map.size).toBe(1);
  });

  test("a non-living add of another kind produces no entry", () => {
    const fresh = idOf("doc", "fresh-term");
    const map = run({
      open: [
        delta(
          a,
          deltaOp({
            itemId: fresh,
            op: "add",
            changeId: a,
            kind: "glossary-term",
            content: { term: "N", definition: "d" },
          }),
        ),
      ],
    });
    expect(map.size).toBe(0);
  });

  test("the same change by op and lock is listed once", () => {
    const map = run({
      locks: [lock("term", a)],
      open: [
        delta(
          a,
          deltaOp({
            itemId: cterm.id,
            op: "change",
            changeId: a,
            kind: "glossary-term",
            content: { term: "Cap", definition: "x" },
          }),
        ),
      ],
    });
    expect(names_(map, "term")).toEqual(["a-change"]);
  });

  test("two changes are listed in code point order of their names", () => {
    const map = run({ locks: [lock("term", b), lock("term", a)] });
    expect(names_(map, "term")).toEqual(["a-change", "b-change"]);
  });

  test("two changes with ops on one item are each listed once, in name order", () => {
    const op = (changeId: ChangeId) =>
      deltaOp({
        itemId: cterm.id,
        op: "change",
        changeId,
        kind: "glossary-term",
        content: { term: "Cap", definition: "x" },
      });
    const map = run({ open: [delta(b, op(b)), delta(a, op(a))] });
    expect(names_(map, "term")).toEqual(["a-change", "b-change"]);
  });

  test("an unknown change falls back to its id", () => {
    const x = idOf("change", "zz-unknown");
    expect(run({ locks: [lock("term", x)] }).get(cterm.id)).toEqual([
      { changeId: x, name: "zz-unknown" },
    ]);
  });
});
