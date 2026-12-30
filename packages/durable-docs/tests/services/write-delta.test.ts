import { expect, test } from "bun:test";
import { idOf, type DocId } from "@livespec/contracts";
import { positionOf } from "../../src/domain/content.ts";
import type { DeltaWrite } from "../../src/services/durable-docs.ts";
import { P, change, content, forEachRepository, unwrap, type Harness, must } from "./harness.ts";

const A = change("a");
const B = change("b");
const C = change("c");

async function expectInvalidOp(r: Promise<{ ok: boolean; error?: { code: string } }>) {
  const result = await r;
  expect(result.ok).toBe(false);
  expect(result.error?.code).toBe("invalid-op");
}

/** Seeds capability `rate-limit` with requirements `Per-IP cap` and `Burst`. */
async function seedCapability(h: Harness): Promise<[DocId, DocId, DocId]> {
  const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
  const [r1, r2] = await h.seed([
    { kind: "requirement", content: content.requirement(must(cap), "Per-IP cap") },
    { kind: "requirement", content: content.requirement(must(cap), "Burst") },
  ]);
  return [must(cap), must(r1), must(r2)];
}

/** Merges a change of `req` by `by`, so its version moves up by one. */
async function bump(h: Harness, cap: DocId, req: DocId, by: string, text: string) {
  const c = change(by);
  await h.write({
    projectId: P,
    changeId: c,
    op: "change",
    itemId: req,
    content: content.requirement(cap, "Per-IP cap", text),
  });
  await h.apply(c);
}

forEachRepository((setup) => {
  test("Base version recorded", async () => {
    await using h = await setup();
    const [cap, req] = await seedCapability(h);
    await bump(h, cap, req, "m2", "The API SHALL cap at 2.");
    await bump(h, cap, req, "m3", "The API SHALL cap at 3.");

    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: req,
      content: content.requirement(cap, "Per-IP cap", "The API SHALL cap at 4."),
    });

    expect(await h.docs.delta(A)).toMatchObject([{ itemId: req, op: "change", baseVersion: 3 }]);
    const living = await h.docs.living(P);
    expect(living.find((i) => i.id === req)).toMatchObject({
      version: 3,
      content: { text: "The API SHALL cap at 3." },
    });
  });

  test("Second write keeps the base version", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [cap, req] = await seedCapability(h);
    await bump(h, cap, req, "m2", "The API SHALL cap at 2.");
    await bump(h, cap, req, "m3", "The API SHALL cap at 3.");
    const write = (text: string) =>
      h.write({
        projectId: P,
        changeId: A,
        op: "change",
        itemId: req,
        content: content.requirement(cap, "Per-IP cap", text),
      });
    await write("The API SHALL cap at 10.");
    await bump(h, cap, req, "m4", "The API SHALL cap at 4.");

    await write("The API SHALL cap at 11.");

    expect(await h.docs.delta(A)).toMatchObject([
      { op: "change", baseVersion: 3, content: { text: "The API SHALL cap at 11." } },
    ]);
  });

  test("Removing an own addition drops it", async () => {
    await using h = await setup();
    const term = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term(),
    });
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: term });
    expect(await h.docs.delta(A)).toEqual([]);
  });

  test("a change of an own addition stays an add", async () => {
    await using h = await setup();
    const term = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term(),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: term,
      content: content.term("Unit", "Changed."),
    });
    expect(await h.docs.delta(A)).toMatchObject([
      { op: "add", baseVersion: null, seq: 1, content: { definition: "Changed." } },
    ]);
  });

  test("Decision removal refused", async () => {
    await using h = await setup();
    const [d] = await h.seed([{ kind: "decision", content: content.decision() }]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term(),
    });
    const before = await h.docs.delta(A);

    await expectInvalidOp(
      h.docs.writeDelta({ projectId: P, changeId: A, op: "remove", itemId: must(d) }),
    );
    expect(await h.docs.delta(A)).toEqual(before);
  });

  test("product and constraints removal refused", async () => {
    await using h = await setup();
    const ids = await h.seed([
      { kind: "product", content: content.text() },
      { kind: "constraints", content: content.text() },
    ]);
    for (const itemId of ids) {
      await expectInvalidOp(h.docs.writeDelta({ projectId: P, changeId: A, op: "remove", itemId }));
    }
  });

  test("Change of a missing item refused", async () => {
    await using h = await setup();
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "change",
        itemId: idOf("doc", "missing"),
        content: content.term(),
      }),
    );
  });

  test("change of another project's item refused", async () => {
    await using h = await setup();
    const [term] = await h.seed(
      [{ kind: "glossary-term", content: content.term() }],
      idOf("project", "p2"),
    );
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "change",
        itemId: must(term),
        content: content.term(),
      }),
    );
  });

  test("Second product add refused", async () => {
    await using h = await setup();
    await h.seed([{ kind: "product", content: content.text() }]);
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "add",
        kind: "product",
        content: content.text(),
      }),
    );
  });

  test("second product add in the same change refused", async () => {
    await using h = await setup();
    const add = () =>
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "add",
        kind: "constraints",
        content: content.text(),
      });
    expect((await add()).ok).toBe(true);
    await expectInvalidOp(add());
  });

  test("Wrong kind for an item", async () => {
    await using h = await setup();
    const [constraints] = await h.seed([{ kind: "constraints", content: content.text() }]);
    const write = (kind: string) =>
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "change",
        itemId: must(constraints),
        kind,
        content: content.text("New."),
      });
    unwrap(await write("constraints"));
    const delta = await h.docs.delta(A);

    await expectInvalidOp(write("product"));

    expect(await h.docs.delta(A)).toEqual(delta);
  });

  test("Invalid draft is accepted", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const req = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: { ...content.requirement(must(cap)), scenarios: [] },
    });

    const issues = await h.docs.validate(P, A);
    expect(issues).toMatchObject([{ code: "no-scenario", itemId: req }]);
    expect(await h.docs.validate(P)).toEqual([]);
  });

  test("malformed content refused", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    // `kind` is a string on the write: it comes from callers outside the type system.
    const write = (body: unknown, kind = "requirement") =>
      h.docs.writeDelta({ projectId: P, changeId: A, op: "add", kind, content: body });
    await expectInvalidOp(write({ ...content.requirement(must(cap)), name: "Per-IP\ncap" }));
    await expectInvalidOp(write({ ...content.requirement(must(cap)), text: 3 }));
    await expectInvalidOp(write(content.capability("Not Kebab"), "capability"));
    await expectInvalidOp(write(content.term(), "unknown-kind"));
    expect(await h.docs.delta(A)).toEqual([]);
  });

  test("an unknown operation is not a delta write", () => {
    // No caller passes an untyped `op`: `DeltaWrite` is a closed union, so the
    // spec's "unknown operation" is refused by the compiler (checked by typecheck).
    // @ts-expect-error "rename" is not a delta operation
    const write: DeltaWrite = { projectId: P, changeId: A, op: "rename", itemId: idOf("doc", "x") };
    expect(write).toBeDefined();
  });

  test("requirement of an unknown capability refused", async () => {
    await using h = await setup();
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "add",
        kind: "requirement",
        content: content.requirement(idOf("doc", "nope")),
      }),
    );
  });

  test("requirement of a capability pending in the delta is accepted", async () => {
    await using h = await setup();
    const cap = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "capability",
      content: content.capability(),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap),
    });
    expect(await h.docs.delta(A)).toHaveLength(2);
  });

  test("requirement whose capability the delta removes refused", async () => {
    await using h = await setup();
    const [cap] = await seedCapability(h);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: cap });
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "add",
        kind: "requirement",
        content: content.requirement(cap, "New"),
      }),
    );
  });

  test("remove of a requirement whose capability the delta removes refused", async () => {
    await using h = await setup();
    const [cap, r1] = await seedCapability(h);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: cap });
    await expectInvalidOp(
      h.docs.writeDelta({ projectId: P, changeId: A, op: "remove", itemId: r1 }),
    );
  });

  test("capability removal overrides own requirement op", async () => {
    await using h = await setup();
    const [cap, r1, r2] = await seedCapability(h);
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: r1,
      content: content.requirement(cap, "Per-IP cap", "The API SHALL cap at 5."),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap, "Extra"),
    });
    const term = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term(),
    });

    await h.write({ projectId: P, changeId: A, op: "remove", itemId: cap });

    const delta = await h.docs.delta(A);
    expect(delta.map((o) => [o.itemId, o.op])).toEqual([
      [term, "add"],
      [cap, "remove"],
    ]);
    expect(delta[1]).toMatchObject({
      baseVersion: 1,
      seq: 4,
      requirementBases: [r1, r2].map((itemId) => ({ itemId, version: 1 })),
    });
    expect((await h.docs.preview(P, A)).filter((i) => i.kind === "requirement")).toEqual([]);

    await h.apply(A);
    const removed = [];
    for (const r of [r1, r2]) {
      const history = unwrap(await h.docs.history(P, r));
      removed.push(history.filter((v) => v.removed).length);
    }
    expect(removed).toEqual([1, 1]);
  });

  test("capability removal drops an own requirement remove", async () => {
    await using h = await setup();
    const [cap, r1] = await seedCapability(h);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: r1 });

    await h.write({ projectId: P, changeId: A, op: "remove", itemId: cap });

    expect((await h.docs.delta(A)).map((o) => [o.itemId, o.op])).toEqual([[cap, "remove"]]);
    await h.apply(A);
    const history = unwrap(await h.docs.history(P, r1));
    expect(history.filter((v) => v.removed)).toHaveLength(1);
  });

  test("removing an own-added capability drops its requirement ops", async () => {
    await using h = await setup();
    const cap = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "capability",
      content: content.capability(),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap),
    });
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: cap });
    expect(await h.docs.delta(A)).toEqual([]);
  });

  test("change after own remove refused", async () => {
    await using h = await setup();
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: must(term) });
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "change",
        itemId: must(term),
        content: content.term(),
      }),
    );
    await expectInvalidOp(
      h.docs.writeDelta({ projectId: P, changeId: A, op: "remove", itemId: must(term) }),
    );
  });

  test("change of a removed item refused", async () => {
    await using h = await setup();
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    await h.write({ projectId: P, changeId: B, op: "remove", itemId: must(term) });
    await h.apply(B);
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "change",
        itemId: must(term),
        content: content.term(),
      }),
    );
  });

  test("a requirement change keeps its living position", async () => {
    await using h = await setup();
    const [cap, , r2] = await seedCapability(h);
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: r2,
      content: content.requirement(cap, "Burst", "The API MUST burst."),
    });
    expect(await h.docs.delta(A)).toMatchObject([
      { content: { position: 2, text: "The API MUST burst." } },
    ]);
  });

  test("a requirement add goes after living and pending ones", async () => {
    await using h = await setup();
    const [cap] = await seedCapability(h);
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap, "Third"),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap, "Fourth"),
    });
    expect((await h.docs.delta(A)).map((o) => positionOf(o))).toEqual([3, 4]);
  });

  test("changing decision 2 to superseded keeps number 2 on the op", async () => {
    await using h = await setup();
    const [d1, d2] = await h.seed([
      { kind: "decision", content: content.decision("First") },
      { kind: "decision", content: content.decision("Second") },
    ]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: must(d2),
      content: content.decision("Second", "superseded", must(d1)),
    });
    expect(await h.docs.delta(A)).toMatchObject([{ content: { number: 2, status: "superseded" } }]);
  });

  test("a change op that alters capabilityId refused", async () => {
    await using h = await setup();
    const [, r1] = await seedCapability(h);
    const [other] = await h.seed([{ kind: "capability", content: content.capability("other") }]);
    await expectInvalidOp(
      h.docs.writeDelta({
        projectId: P,
        changeId: A,
        op: "change",
        itemId: r1,
        content: content.requirement(must(other)),
      }),
    );
  });

  test("writing does not change the living docs and other changes are separate", async () => {
    await using h = await setup();
    const [cap] = await seedCapability(h);
    const before = await h.docs.living(P);
    await h.write({
      projectId: P,
      changeId: C,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap, "Third"),
    });
    expect(await h.docs.living(P)).toEqual(before);
    expect(await h.docs.delta(B)).toEqual([]);
  });
});
