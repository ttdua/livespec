import { expect, test } from "bun:test";
import type { DocId } from "@livespec/contracts";
import { P, change, content, forEachRepository, type Harness, must } from "./harness.ts";

const A = change("a");
const B = change("b");
const ADD_CACHE = change("add-cache");
const FIX_LIMITS = change("fix-limits");

async function seedCapability(h: Harness): Promise<[DocId, DocId, DocId]> {
  const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
  const [r1, r2] = await h.seed([
    { kind: "requirement", content: content.requirement(must(cap), "Per-IP cap") },
    { kind: "requirement", content: content.requirement(must(cap), "Burst") },
  ]);
  return [must(cap), must(r1), must(r2)];
}

type Refusal = { ok: boolean; error?: { code: string; message: string; details?: unknown } };

function expectLocked(r: Refusal, holder: string) {
  expect(r.ok).toBe(false);
  expect(r.error?.code).toBe("spec-locked");
  expect(r.error?.message).toBe(`spec item locked by ${holder}`);
  expect(r.error?.details).toMatchObject({ holder });
}

const changeReq = (cap: DocId, req: DocId, changeId = A, text = "The API SHALL cap at 5.") => ({
  projectId: P,
  changeId,
  op: "change" as const,
  itemId: req,
  content: content.requirement(cap, "Per-IP cap", text),
});

forEachRepository((setup) => {
  test("Second change refused with the holder named", async () => {
    await using h = await setup();
    const [cap, req] = await seedCapability(h);
    await h.write(changeReq(cap, req, ADD_CACHE));

    const r = await h.docs.writeDelta(changeReq(cap, req, FIX_LIMITS));

    expectLocked(r, "add-cache");
    expect(r.ok ? undefined : r.error.details).toEqual({
      holder: ADD_CACHE,
      itemId: req,
      key: req,
    });
    expect(await h.docs.delta(FIX_LIMITS)).toEqual([]);
  });

  test("Refused write changes nothing", async () => {
    await using h = await setup();
    const [cap, req, other] = await seedCapability(h);
    await h.write(changeReq(cap, req, A));
    await h.write({ ...changeReq(cap, other, B), content: content.requirement(cap, "Burst") });
    const delta = await h.docs.delta(B);
    const locks = await h.docs.locks(P);

    expectLocked(await h.docs.writeDelta(changeReq(cap, req, B)), "a");

    expect(await h.docs.delta(B)).toEqual(delta);
    expect(await h.docs.locks(P)).toEqual(locks);
  });

  test("a change writing an item it holds is not refused", async () => {
    await using h = await setup();
    const [cap, req] = await seedCapability(h);
    await h.write(changeReq(cap, req, A));
    await h.write(changeReq(cap, req, A, "The API SHALL cap at 6."));
    expect((await h.docs.locks(P)).filter((l) => l.changeId === A)).toHaveLength(1);
  });

  test("Lock outlives a dropped operation", async () => {
    await using h = await setup();
    const unit = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term(),
    });
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: unit });

    expect(await h.docs.delta(A)).toEqual([]);
    expect(await h.docs.locks(P)).toEqual([
      { projectId: P, key: unit, scope: "item", capabilityId: null, changeId: A },
    ]);
  });

  test("Lock released after discard", async () => {
    await using h = await setup();
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    const write = (changeId = A) =>
      h.docs.writeDelta({
        projectId: P,
        changeId,
        op: "change",
        itemId: must(term),
        content: content.term("Unit", "x"),
      });
    expect((await write(A)).ok).toBe(true);
    await h.docs.discard(P, A);

    expect(await h.docs.delta(A)).toEqual([]);
    expect((await write(B)).ok).toBe(true);
  });

  test("Lock released after merge", async () => {
    await using h = await setup();
    const product = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "product",
      content: content.text(),
    });
    await h.apply(A);

    await h.write({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: product,
      content: content.text("v2"),
    });

    expect(await h.docs.delta(B)).toMatchObject([{ itemId: product, baseVersion: 1 }]);
  });

  test("Different requirements do not conflict", async () => {
    await using h = await setup();
    const [cap, r1, r2] = await seedCapability(h);
    await h.write(changeReq(cap, r1, A));
    await h.write({ ...changeReq(cap, r2, B), content: content.requirement(cap, "Burst") });
    expect((await h.docs.locks(P)).map((l) => l.changeId).sort()).toEqual([A, B]);
  });

  test("Capability rename blocked by a requirement lock", async () => {
    await using h = await setup();
    const [cap, req] = await seedCapability(h);
    await h.write(changeReq(cap, req, A));
    const r = await h.docs.writeDelta({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: cap,
      content: content.capability("request-limits"),
    });
    expectLocked(r, "a");
  });

  test("Requirement write blocked by a capability lock", async () => {
    await using h = await setup();
    const [cap, req] = await seedCapability(h);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: cap });
    expectLocked(await h.docs.writeDelta(changeReq(cap, req, B)), "a");
  });

  test("Rename blocked by a pending requirement add", async () => {
    await using h = await setup();
    const [cap] = await seedCapability(h);
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap, "New"),
    });
    const r = await h.docs.writeDelta({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: cap,
      content: content.capability("request-limits"),
    });
    expectLocked(r, "a");
  });

  test("Concurrent product adds conflict", async () => {
    await using h = await setup();
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "product",
      content: content.text(),
    });
    const r = await h.docs.writeDelta({
      projectId: P,
      changeId: B,
      op: "add",
      kind: "product",
      content: content.text(),
    });
    expectLocked(r, "a");
    expect(await h.docs.delta(B)).toEqual([]);
  });

  test("concurrent writes take the lock once", async () => {
    await using h = await setup();
    const [cap, req] = await seedCapability(h);
    const results = await Promise.all([
      h.docs.writeDelta(changeReq(cap, req, A)),
      h.docs.writeDelta(changeReq(cap, req, B)),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok).map((r) => (r.ok ? "" : r.error.code))).toEqual([
      "spec-locked",
    ]);
    expect(await h.docs.locks(P)).toHaveLength(1);
  });

  test("invalid-op is reported before spec-locked", async () => {
    await using h = await setup();
    const [cap, req] = await seedCapability(h);
    await h.write(changeReq(cap, req, A));
    const r = await h.docs.writeDelta({ ...changeReq(cap, req, B), content: { name: 3 } });
    expect(r.ok ? undefined : r.error.code).toBe("invalid-op");
  });
});
