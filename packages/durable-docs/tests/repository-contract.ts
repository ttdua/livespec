import { expect, test } from "bun:test";
import {
  idOf,
  type ChangeId,
  type DocId,
  type DomainEvent,
  type ProjectId,
} from "@livespec/contracts";
import type { OpByKind, SpecLock, VersionByKind } from "../src/domain/records.ts";
import { must } from "./services/harness.ts";
import type { DocsRepository } from "../src/ports.ts";

type Made = {
  repo: DocsRepository;
  failVersionInsertFor(itemId: DocId): Promise<void>;
  /** Events of committed transactions, in order. */
  recorded(): readonly DomainEvent[];
} & AsyncDisposable;

const P1: ProjectId = idOf("project", "p1");
const P2: ProjectId = idOf("project", "p2");
const C1: ChangeId = idOf("change", "c1");
const C2: ChangeId = idOf("change", "c2");
const cap = idOf("doc", "cap-1");
const req = idOf("doc", "req-1");
const req2 = idOf("doc", "req-2");

const version = (
  itemId: DocId,
  n: number,
  o: Partial<VersionByKind["product"]> = {},
): VersionByKind["product"] => ({
  itemId,
  kind: "product",
  version: n,
  content: { text: `v${n}` },
  removed: false,
  changeId: C1,
  createdAt: new Date(1_000 * n),
  ...o,
});

const op = (
  itemId: DocId,
  seq: number,
  o: Partial<OpByKind["product"]> = {},
): OpByKind["product"] => ({
  changeId: C1,
  projectId: P1,
  itemId,
  kind: "product",
  op: "change",
  baseVersion: 1,
  content: { text: "x" },
  requirementBases: null,
  seq,
  ...o,
});

const created = (itemId: DocId): DomainEvent => ({
  id: idOf("event", `event-${itemId}`),
  type: "doc.version-created",
  occurredAt: new Date(1_000),
  projectId: P1,
  payload: { docId: itemId, version: 1 },
});

const lock = (key: string, changeId: ChangeId, o: Partial<SpecLock> = {}): SpecLock => ({
  projectId: P1,
  key,
  scope: "item",
  capabilityId: null,
  changeId,
  ...o,
});

/** Shared behaviour every `DocsRepository` must satisfy. */
export function docsRepositoryContract(make: () => Promise<Made>): void {
  test("history of another project's item is empty", async () => {
    await using m = await make();
    await m.repo.transaction((tx) => tx.insertVersion(P1, version(cap, 1)));
    const other = await m.repo.transaction((tx) => tx.history(P2, cap));
    expect(other).toEqual([]);
  });

  test("histories equals each item's history, by item id then version", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.insertVersion(P1, version(req2, 1));
      await tx.insertVersion(P1, version(cap, 1));
      await tx.insertVersion(P1, version(req, 1));
      await tx.insertVersion(P1, version(req2, 2));
      await tx.insertVersion(P1, version(cap, 2));
    });
    const [all, each] = await m.repo.transaction(async (tx) => {
      const ids = [req2, cap, req];
      const histories = await tx.histories(P1, ids);
      const parts = [cap, req, req2].map((id) => tx.history(P1, id));
      return [histories, (await Promise.all(parts)).flat()] as const;
    });
    expect(all.map((v) => `${v.itemId}@${v.version}`)).toEqual([
      "cap-1@1",
      "cap-1@2",
      "req-1@1",
      "req-2@1",
      "req-2@2",
    ]);
    expect(all).toEqual(each);
  });

  test("histories skips another project's and unknown ids", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.insertVersion(P1, version(cap, 1));
      await tx.insertVersion(P2, version(req, 1));
    });
    const got = await m.repo.transaction((tx) => tx.histories(P1, [cap, req, idOf("doc", "nope")]));
    expect(got.map((v) => v.itemId)).toEqual([cap]);
  });

  test("histories of no ids is empty", async () => {
    await using m = await make();
    expect(await m.repo.transaction((tx) => tx.histories(P1, []))).toEqual([]);
  });

  test("History keeps old versions", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.insertVersion(P1, version(cap, 1));
      await tx.insertVersion(P1, version(cap, 2));
    });
    const [history, living] = await m.repo.transaction(
      async (tx) => [await tx.history(P1, cap), await tx.living(P1)] as const,
    );
    expect(history.map((v) => v.version)).toEqual([1, 2]);
    expect(history[0]?.content).toEqual({ text: "v1" });
    expect(living).toEqual([{ id: cap, kind: "product", version: 2, content: { text: "v2" } }]);
  });

  test("dates and change ids round-trip", async () => {
    await using m = await make();
    await m.repo.transaction((tx) => tx.insertVersion(P1, version(cap, 1)));
    const [v] = await m.repo.transaction((tx) => tx.history(P1, cap));
    expect(v?.createdAt).toEqual(new Date(1_000));
    expect(v?.changeId).toBe(C1);
    expect(v?.removed).toBe(false);
  });

  test("living is sorted by id and scoped to the project", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.insertVersion(P1, version(req2, 1));
      await tx.insertVersion(P1, version(req, 1));
      await tx.insertVersion(P2, version(cap, 1));
    });
    const living = await m.repo.transaction((tx) => tx.living(P1));
    expect(living.map((i) => i.id)).toEqual([req, req2]);
  });

  test("a removed latest version leaves living", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.insertVersion(P1, version(cap, 1));
      await tx.insertVersion(P1, version(cap, 2, { removed: true }));
    });
    expect(await m.repo.transaction((tx) => tx.living(P1))).toEqual([]);
    expect(await m.repo.transaction((tx) => tx.history(P1, cap))).toHaveLength(2);
  });

  test("putOp twice for the same change and item keeps one row", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.putOp(op(cap, 1));
      await tx.putOp(op(cap, 2, { content: { text: "y" } }));
    });
    const ops = await m.repo.transaction((tx) => tx.ops(C1));
    expect(ops).toEqual([op(cap, 2, { content: { text: "y" } })]);
  });

  test("mutating an input after putOp does not change stored ops", async () => {
    await using m = await make();
    const o = op(cap, 1, { content: { text: "x" } });
    await m.repo.transaction((tx) => tx.putOp(o));
    Object.assign(must(o.content), { text: "mutated" });
    const ops = await m.repo.transaction((tx) => tx.ops(C1));
    expect(ops).toEqual([op(cap, 1, { content: { text: "x" } })]);
  });

  test("ops come in seq order and deleteOp removes one", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.putOp(op(req2, 3));
      await tx.putOp(op(cap, 1));
      await tx.putOp(op(req, 2));
    });
    expect((await m.repo.transaction((tx) => tx.ops(C1))).map((o) => o.seq)).toEqual([1, 2, 3]);
    await m.repo.transaction((tx) => tx.deleteOp(C1, req));
    expect((await m.repo.transaction((tx) => tx.ops(C1))).map((o) => o.itemId)).toEqual([
      cap,
      req2,
    ]);
  });

  test("requirementBases round-trip", async () => {
    await using m = await make();
    const o = op(cap, 1, {
      op: "remove",
      content: null,
      requirementBases: [{ itemId: req, version: 3 }],
    });
    await m.repo.transaction((tx) => tx.putOp(o));
    expect(await m.repo.transaction((tx) => tx.ops(C1))).toEqual([o]);
  });

  test("addLock is idempotent and capabilityId round-trips", async () => {
    await using m = await make();
    const l = lock(req, C1, { capabilityId: cap });
    await m.repo.transaction(async (tx) => {
      await tx.addLock(l);
      await tx.addLock(l);
    });
    expect(await m.repo.transaction((tx) => tx.locks(P1))).toEqual([l]);
    expect(await m.repo.transaction((tx) => tx.locks(P2))).toEqual([]);
  });

  test("addLock by another change on a held row throws", async () => {
    await using m = await make();
    await m.repo.transaction((tx) => tx.addLock(lock(req, C1)));
    await expect(m.repo.transaction((tx) => tx.addLock(lock(req, C2)))).rejects.toThrow();
  });

  test("clearChange removes ops and locks of that change only", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.putOp(op(cap, 1));
      await tx.putOp(op(cap, 1, { changeId: C2 }));
      await tx.addLock(lock("a", C1));
      await tx.addLock(lock("b", C2));
    });
    await m.repo.transaction((tx) => tx.clearChange(C1));
    expect(await m.repo.transaction((tx) => tx.ops(C1))).toEqual([]);
    expect(await m.repo.transaction((tx) => tx.ops(C2))).toHaveLength(1);
    expect((await m.repo.transaction((tx) => tx.locks(P1))).map((l) => l.key)).toEqual(["b"]);
  });

  test("a revision counts from the first bump and outlives clearChange", async () => {
    await using m = await make();
    expect(await m.repo.transaction((tx) => tx.revision(C1))).toBeUndefined();
    await m.repo.transaction(async (tx) => {
      await tx.bumpRevision(C1, new Date(1_000));
      await tx.bumpRevision(C1, new Date(2_000));
      await tx.bumpRevision(C2, new Date(3_000));
      await tx.clearChange(C1);
    });
    const [c1, c2] = await m.repo.transaction(
      async (tx) => [await tx.revision(C1), await tx.revision(C2)] as const,
    );
    expect(c1).toEqual({ revision: 2, updatedAt: new Date(2_000) });
    expect(c2).toEqual({ revision: 1, updatedAt: new Date(3_000) });
  });

  test("a rejected transaction leaves the revision", async () => {
    await using m = await make();
    await m.repo.transaction((tx) => tx.bumpRevision(C1, new Date(1_000)));
    await expect(
      m.repo.transaction(async (tx) => {
        await tx.bumpRevision(C1, new Date(2_000));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await m.repo.transaction((tx) => tx.revision(C1))).toEqual({
      revision: 1,
      updatedAt: new Date(1_000),
    });
  });

  test("openOps returns a project's ops by change id then seq", async () => {
    await using m = await make();
    const C3: ChangeId = idOf("change", "c3");
    await m.repo.transaction(async (tx) => {
      await tx.putOp(op(req2, 2, { changeId: C2 }));
      await tx.putOp(op(cap, 1, { changeId: C2 }));
      await tx.putOp(op(req, 2));
      await tx.putOp(op(cap, 1));
      await tx.putOp(op(cap, 1, { changeId: C3, projectId: P2 }));
    });
    const [open, c1, c2, other] = await m.repo.transaction(
      async (tx) =>
        [await tx.openOps(P1), await tx.ops(C1), await tx.ops(C2), await tx.openOps(P2)] as const,
    );
    expect(open).toEqual([...c1, ...c2]);
    expect(open.map((o) => [o.changeId, o.seq])).toEqual([
      [C1, 1],
      [C1, 2],
      [C2, 1],
      [C2, 2],
    ]);
    expect(other.map((o) => o.changeId)).toEqual([C3]);
  });

  test("openOps omits a cleared change", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.putOp(op(cap, 1));
      await tx.putOp(op(cap, 1, { changeId: C2 }));
    });
    await m.repo.transaction((tx) => tx.clearChange(C1));
    const open = await m.repo.transaction((tx) => tx.openOps(P1));
    expect(open.map((o) => o.changeId)).toEqual([C2]);
  });

  test("a committed transaction records its events in order", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      tx.recordEvent(created(req));
      tx.recordEvent(created(cap));
    });
    expect(m.recorded()).toEqual([created(req), created(cap)]);
  });

  test("a rejected transaction records none", async () => {
    await using m = await make();
    await expect(
      m.repo.transaction(async (tx) => {
        tx.recordEvent(created(cap));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(m.recorded()).toEqual([]);
  });

  test("a rejected transaction leaves no writes", async () => {
    await using m = await make();
    await expect(
      m.repo.transaction(async (tx) => {
        await tx.insertVersion(P1, version(cap, 1));
        await tx.putOp(op(cap, 1));
        await tx.addLock(lock("a", C1));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await m.repo.transaction((tx) => tx.living(P1))).toEqual([]);
    expect(await m.repo.transaction((tx) => tx.ops(C1))).toEqual([]);
    expect(await m.repo.transaction((tx) => tx.locks(P1))).toEqual([]);
  });

  test("Failed apply rolls back", async () => {
    await using m = await make();
    await m.repo.transaction((tx) => tx.insertVersion(P1, version(req, 1)));
    await m.failVersionInsertFor(cap);
    await expect(
      m.repo.transaction(async (tx) => {
        await tx.insertVersion(P1, version(req, 2));
        await tx.insertVersion(P1, version(cap, 1));
      }),
    ).rejects.toThrow();
    const history = await m.repo.transaction((tx) => tx.history(P1, req));
    expect(history.map((v) => v.version)).toEqual([1]);
    expect(await m.repo.transaction((tx) => tx.history(P1, cap))).toEqual([]);
  });

  test("locks are ordered by key then scope", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.addLock(lock("b", C1));
      await tx.addLock(lock("b", C1, { scope: "capability" }));
      await tx.addLock(lock("Z", C1));
      await tx.addLock(lock("a", C1));
    });
    const got = await m.repo.transaction((tx) => tx.locks(P1));
    expect(got.map((l) => `${l.key}/${l.scope}`)).toEqual([
      "Z/item",
      "a/item",
      "b/capability",
      "b/item",
    ]);
  });

  test("a duplicate item version is rejected", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.insertVersion(P1, version(cap, 1));
      await tx.insertVersion(P1, version(cap, 2));
    });
    await expect(
      m.repo.transaction((tx) => tx.insertVersion(P1, version(cap, 2))),
    ).rejects.toThrow();
  });

  test("version 1 for an existing item is rejected", async () => {
    await using m = await make();
    await m.repo.transaction((tx) => tx.insertVersion(P1, version(cap, 1)));
    await expect(
      m.repo.transaction((tx) => tx.insertVersion(P1, version(cap, 1))),
    ).rejects.toThrow();
  });

  test("a later version of an unknown item is rejected", async () => {
    await using m = await make();
    await expect(
      m.repo.transaction((tx) => tx.insertVersion(P1, version(cap, 2))),
    ).rejects.toThrow();
  });

  test("results cannot mutate stored state", async () => {
    await using m = await make();
    await m.repo.transaction(async (tx) => {
      await tx.insertVersion(P1, version(cap, 1));
      await tx.putOp(op(cap, 1));
    });
    await m.repo.transaction(async (tx) => {
      for (const v of await tx.history(P1, cap)) Object.assign(v.content, { text: "mutated" });
      for (const o of await tx.ops(C1)) Object.assign(must(o.content), { text: "mutated" });
    });
    const [v] = await m.repo.transaction((tx) => tx.history(P1, cap));
    const [o] = await m.repo.transaction((tx) => tx.ops(C1));
    expect(v?.content).toEqual({ text: "v1" });
    expect(o?.content).toEqual({ text: "x" });
  });
}
