import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { OpenDelta, SpecLock } from "@livespec/durable-docs";
import { deltaOp, term } from "@livespec/durable-docs/testing";
import { specsVersion } from "../../../apps/web/src/lib/features/specs/domain.ts";

const projectId = idOf("project", "p1");
const t1 = term({ id: idOf("doc", "t1") });
const t2 = term({ id: idOf("doc", "t2") });
const c1 = idOf("change", "c1");
const c2 = idOf("change", "c2");

function lock(key: string, changeId = c1): SpecLock {
  return { projectId, key, scope: "item", capabilityId: null, changeId };
}

function delta(changeId = c1, itemId = t1.id): OpenDelta {
  const op = deltaOp({
    itemId,
    op: "change",
    changeId,
    kind: "glossary-term",
    content: { term: "x", definition: "y" },
  });
  return { changeId, ops: [op], itemIds: [itemId] };
}

describe("specsVersion", () => {
  test("is stable regardless of input order", () => {
    const x = specsVersion([t1, t2], [lock("a"), lock("b")], [delta(c1, t1.id), delta(c2, t2.id)]);
    const y = specsVersion([t2, t1], [lock("b"), lock("a")], [delta(c2, t2.id), delta(c1, t1.id)]);
    expect(y).toBe(x);
  });

  test("a new lock, op or version changes it", () => {
    const base = specsVersion([t1], [], []);
    expect(specsVersion([t1], [lock("a")], [])).not.toBe(base);
    expect(specsVersion([t1], [], [delta()])).not.toBe(base);
    expect(specsVersion([{ ...t1, version: 2 }], [], [])).not.toBe(base);
    expect(specsVersion([t1], [lock("a", c1)], [])).not.toBe(
      specsVersion([t1], [lock("a", c2)], []),
    );
  });
});
