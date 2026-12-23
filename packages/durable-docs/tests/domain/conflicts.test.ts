import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { deltaOp } from "../testing/builders.ts";
import { findConflicts, type CurrentVersions } from "../../src/domain/conflicts.ts";

const id = (n: string) => idOf("doc", n);

function current(
  versions: Record<string, number>,
  reqs: Record<string, Record<string, number>> = {},
): CurrentVersions {
  return {
    version: (i) => versions[i],
    requirementsOf: (c) =>
      Object.entries(reqs[c] ?? {}).map(([k, version]) => ({ itemId: id(k), version })),
  };
}

describe("findConflicts", () => {
  test("stale base conflicts, equal does not", () => {
    const op = deltaOp({ itemId: id("r1"), kind: "requirement", op: "change", baseVersion: 1 });
    expect(findConflicts([op], current({ [id("r1")]: 2 }))).toEqual([
      { itemId: id("r1"), kind: "requirement", baseVersion: 1, currentVersion: 2 },
    ]);
    expect(findConflicts([op], current({ [id("r1")]: 1 }))).toEqual([]);
  });

  test("removed latest version conflicts", () => {
    const op = deltaOp({ itemId: id("r1"), kind: "requirement", op: "remove", baseVersion: 1 });
    expect(findConflicts([op], current({ [id("r1")]: 2 }))).toHaveLength(1);
  });

  test("adds never conflict", () => {
    const op = deltaOp({ itemId: id("r1"), kind: "requirement", op: "add" });
    expect(findConflicts([op], current({}))).toEqual([]);
  });

  test("unknown current version is a defect", () => {
    const op = deltaOp({ itemId: id("r1"), kind: "requirement", op: "change", baseVersion: 1 });
    expect(() => findConflicts([op], current({}))).toThrow();
  });

  test("capability remove compares requirement bases", () => {
    const op = deltaOp({
      itemId: id("cap"),
      kind: "capability",
      op: "remove",
      baseVersion: 1,
      requirementBases: [{ itemId: id("r1"), version: 1 }],
    });
    const cur = current(
      { [id("cap")]: 1, [id("r1")]: 2, [id("r2")]: 1 },
      { [id("cap")]: { r1: 2, r2: 1 } },
    );
    expect(findConflicts([op], cur)).toEqual([
      { itemId: id("r1"), kind: "requirement", baseVersion: 1, currentVersion: 2 },
      { itemId: id("r2"), kind: "requirement", baseVersion: 0, currentVersion: 1 },
    ]);
  });

  test("base requirement no longer living conflicts", () => {
    const op = deltaOp({
      itemId: id("cap"),
      kind: "capability",
      op: "remove",
      baseVersion: 1,
      requirementBases: [{ itemId: id("r1"), version: 1 }],
    });
    const cur = current({ [id("cap")]: 1, [id("r1")]: 2 });
    expect(findConflicts([op], cur)).toEqual([
      { itemId: id("r1"), kind: "requirement", baseVersion: 1, currentVersion: 2 },
    ]);
  });
});
