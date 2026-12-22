import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { capability, decision, deltaOp, requirement, term } from "../testing/builders.ts";
import { lockHolder, locksFor } from "../../src/domain/locks.ts";
import type { SpecLock } from "../../src/domain/records.ts";

const id = (n: string) => idOf("doc", n);
const project = idOf("project", "project-1");
const c1 = idOf("change", "change-1");
const c2 = idOf("change", "change-2");
const capId = id("cap");
const living = [
  capability({ id: capId, name: "rate-limit" }),
  requirement({ id: id("r1"), capabilityId: capId }),
];

const item = (key: string, capabilityId: SpecLock["capabilityId"], changeId = c2): SpecLock => ({
  projectId: project,
  key,
  scope: "item",
  capabilityId,
  changeId,
});
const capLock = (capabilityId: SpecLock["capabilityId"], changeId = c2): SpecLock => ({
  ...item(String(capabilityId), capabilityId, changeId),
  scope: "capability",
});
const want = (l: SpecLock) => {
  const { changeId: _c, ...rest } = l;
  return rest;
};

describe("locksFor", () => {
  test("requirement add/change uses content capabilityId", () => {
    const content = requirement({ id: id("r2"), capabilityId: capId }).content;
    for (const op of ["add", "change"] as const) {
      expect(
        locksFor(deltaOp({ itemId: id("r2"), kind: "requirement", op, content }), living),
      ).toEqual([want(item(id("r2"), capId))]);
    }
  });

  test("requirement remove takes capability from living item", () => {
    expect(
      locksFor(deltaOp({ itemId: id("r1"), kind: "requirement", op: "remove" }), living),
    ).toEqual([want(item(id("r1"), capId))]);
  });

  test("capability add and purpose-only change are item locks", () => {
    const add = capability({ id: id("new"), name: "x" }).content;
    expect(
      locksFor(deltaOp({ itemId: id("new"), kind: "capability", op: "add", content: add }), living),
    ).toEqual([want(item(id("new"), id("new")))]);
    const same = { name: "rate-limit", purpose: "changed", paths: [] };
    expect(
      locksFor(deltaOp({ itemId: capId, kind: "capability", op: "change", content: same }), living),
    ).toEqual([want(item(capId, capId))]);
  });

  test("capability rename and remove are capability locks", () => {
    const renamed = { name: "other", purpose: "", paths: [] };
    expect(
      locksFor(
        deltaOp({ itemId: capId, kind: "capability", op: "change", content: renamed }),
        living,
      ),
    ).toEqual([want(capLock(capId))].map((l) => ({ ...l, key: capId })));
    expect(locksFor(deltaOp({ itemId: capId, kind: "capability", op: "remove" }), living)).toEqual([
      { ...want(capLock(capId)), key: capId },
    ]);
  });

  test("product and constraints lock their fixed key", () => {
    for (const kind of ["product", "constraints"] as const) {
      expect(
        locksFor(deltaOp({ itemId: id(kind), kind, op: "change", content: { text: "t" } }), living),
      ).toEqual([{ projectId: project, key: kind, scope: "item", capabilityId: null }]);
    }
  });

  test("term and decision lock their item", () => {
    const t = term({ id: id("t") });
    const d = decision({ id: id("d") });
    const ops = [
      deltaOp({ itemId: t.id, kind: t.kind, op: "add", content: t.content }),
      deltaOp({ itemId: d.id, kind: d.kind, op: "add", content: d.content }),
    ];
    for (const o of ops) {
      expect(locksFor(o, living)).toEqual([
        { projectId: project, key: o.itemId, scope: "item", capabilityId: null },
      ]);
    }
  });
});

describe("lockHolder", () => {
  test("same key held by another change", () => {
    expect(lockHolder([item("a", null)], [want(item("a", null))], c1)).toBe(c2);
  });
  test("own lock is ignored", () => {
    expect(lockHolder([item("a", null, c1)], [want(item("a", null))], c1)).toBeUndefined();
  });
  test("capability scope blocks held item locks of that capability and vice versa", () => {
    expect(lockHolder([item("r1", capId)], [want(capLock(capId))], c1)).toBe(c2);
    expect(lockHolder([item(capId, capId)], [want(capLock(capId))], c1)).toBe(c2);
    expect(lockHolder([capLock(capId)], [want(item("r9", capId))], c1)).toBe(c2);
  });
  test("different requirements do not conflict", () => {
    expect(lockHolder([item("r1", capId)], [want(item("r2", capId))], c1)).toBeUndefined();
  });
  test("returns deterministic first holder", () => {
    const c3 = idOf("change", "change-3");
    expect(
      lockHolder([item("a", null, c3), item("a", null, c2)], [want(item("a", null))], c1),
    ).toBe(c2);
  });
});
