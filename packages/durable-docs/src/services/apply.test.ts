import type { DocItem } from "../domain/records.ts";
import { decisionNumberOf } from "../domain/content.ts";
import { expect, test } from "bun:test";
import { P, START, change, content, forEachRepository, unwrap, must } from "./harness.ts";

const A = change("a");
const B = change("b");

forEachRepository((setup) => {
  test("Merge produces new versions", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req] = await h.seed([{ kind: "requirement", content: content.requirement(must(cap)) }]);
    await h.write({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: must(req),
      content: content.requirement(must(cap), "Per-IP cap", "The API SHALL cap at 2."),
    });
    await h.apply(B);
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: must(req),
      content: content.requirement(must(cap), "Per-IP cap", "The API SHALL cap at 3."),
    });
    const term = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term("Cap"),
    });
    h.clock.advance(5_000);
    const at = h.clock.now();

    const result = unwrap(await h.docs.applyOnMerge(P, A));

    expect(result.versions).toEqual([
      { itemId: must(req), version: 3 },
      { itemId: term, version: 1 },
    ]);
    expect(result.events.map((e) => e.type)).toEqual([
      "doc.version-created",
      "doc.version-created",
    ]);
    expect(result.events.map((e) => e.payload)).toEqual([
      { docId: must(req), version: 3 },
      { docId: term, version: 1 },
    ]);
    for (const e of result.events) {
      expect(e.projectId).toBe(P);
      expect(e.occurredAt).toEqual(at);
      expect(String(e.id)).toMatch(/^event-\d+$/);
    }
    expect(new Set(result.events.map((e) => e.id)).size).toBe(2);
    expect(await h.docs.delta(A)).toEqual([]);
    const history = unwrap(await h.docs.history(P, term));
    expect(history).toMatchObject([{ version: 1, changeId: A, createdAt: at, removed: false }]);
    expect(at).not.toEqual(START);
  });

  test("Decisions numbered in write order", async () => {
    await using h = await setup();
    await h.seed([{ kind: "decision", content: content.decision("A") }]);
    const b = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "decision",
      content: content.decision("B"),
    });
    const c = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "decision",
      content: content.decision("C"),
    });
    await h.apply(A);

    const living = await h.docs.living(P);
    const number = (id: string) => decisionNumberOf(living.find((i) => i.id === id)?.content);
    expect([number(b), number(c)]).toEqual([2, 3]);
  });

  test("Superseding keeps the decision number", async () => {
    await using h = await setup();
    const [, d2] = await h.seed([
      { kind: "decision", content: content.decision("First") },
      { kind: "decision", content: content.decision("Second") },
    ]);
    const next = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "decision",
      content: content.decision("Third"),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: must(d2),
      content: content.decision("Second", "superseded", next),
    });
    await h.apply(A);

    const living = await h.docs.living(P);
    expect(living.find((i) => i.id === d2)?.content).toMatchObject({
      number: 2,
      status: "superseded",
      supersededBy: next,
    });
    expect(living.find((i) => i.id === next)?.content).toMatchObject({ number: 3 });
    expect((await h.docs.render(P)).map((f) => f.path)).toContain("specs/decisions/0003-third.md");
  });

  test("Delta preview", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(must(cap), "Burst"),
    });

    const spec = async (c?: typeof A) =>
      (await h.docs.render(P, c)).find((f) => f.path === "specs/rate-limit/spec.md")?.content;
    expect(await spec(A)).toContain("### Requirement: Burst");
    expect(await spec()).not.toContain("### Requirement: Burst");
    expect((await h.docs.preview(P, A)).filter((i) => i.kind === "requirement")).toHaveLength(1);
  });

  test("Pending decision gets its merge number in the preview", async () => {
    await using h = await setup();
    await h.seed([
      { kind: "decision", content: content.decision("One") },
      { kind: "decision", content: content.decision("Two") },
    ]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "decision",
      content: content.decision("Three"),
    });
    expect((await h.docs.render(P, A)).map((f) => f.path)).toContain(
      "specs/decisions/0003-three.md",
    );
  });

  test("Rendering after merge equals the preview", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(must(cap), "Burst"),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "product",
      content: content.text("Line one.\r\nLine two.  \r\n\r\n"),
    });
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "decision",
      content: content.decision("Use SQLite, not files!"),
    });
    const preview = await h.docs.render(P, A);
    await h.apply(A);
    expect(await h.docs.render(P)).toEqual(preview);
  });

  test("Conflicting delta is not applied", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    for (const c of [A, B]) {
      await h.write({
        projectId: P,
        changeId: c,
        op: "change",
        itemId: must(term),
        content: content.term("Unit", `by ${c}`),
      });
    }
    await h.apply(A);
    const delta = await h.docs.delta(B);

    const r = await h.docs.applyOnMerge(P, B);

    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("spec-conflict");
    expect(r.error.details).toEqual({
      conflicts: [{ itemId: must(term), kind: "glossary-term", baseVersion: 1, currentVersion: 2 }],
    });
    expect(unwrap(await h.docs.history(P, must(term)))).toHaveLength(2);
    expect(await h.docs.delta(B)).toEqual(delta);
  });

  test("Invalid delta is not applied", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const req = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: { ...content.requirement(must(cap)), scenarios: [] },
    });
    const locks = await h.docs.locks(P);

    const r = await h.docs.applyOnMerge(P, A);

    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("invalid-docs");
    expect(r.error.details).toMatchObject({ issues: [{ code: "no-scenario", itemId: req }] });
    expect((await h.docs.history(P, req)).ok).toBe(false);
    expect(await h.docs.delta(A)).toHaveLength(1);
    expect(await h.docs.locks(P)).toEqual(locks);
  });

  test("Empty delta releases locks", async () => {
    await using h = await setup();
    const unit = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term(),
    });
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: unit });

    const result = unwrap(await h.docs.applyOnMerge(P, A));

    expect(result).toEqual({ versions: [], events: [] });
    expect(await h.docs.locks(P)).toEqual([]);
  });

  test("failed apply rolls back at service level", async () => {
    await using h = await setup();
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term("One"),
    });
    const second = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "glossary-term",
      content: content.term("Two"),
    });
    const delta = await h.docs.delta(A);
    const locks = await h.docs.locks(P);
    await h.failVersionInsertFor(second);

    await expect(h.docs.applyOnMerge(P, A)).rejects.toThrow();

    expect(await h.docs.living(P)).toEqual([]);
    expect(await h.docs.delta(A)).toEqual(delta);
    expect(await h.docs.locks(P)).toEqual(locks);
  });

  test("a refusal and an apply each log one info entry", async () => {
    await using h = await setup();
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: must(term),
      content: content.term("Unit", "x"),
    });
    expect(h.logs).toEqual([]);

    await h.docs.writeDelta({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: must(term),
      content: content.term(),
    });
    expect(h.logs).toEqual([
      {
        level: "info",
        msg: "delta write refused",
        fields: { projectId: P, changeId: B, itemId: must(term), code: "spec-locked" },
      },
    ]);

    h.logs.length = 0;
    await h.apply(A);
    expect(h.logs).toEqual([
      { level: "info", msg: "delta applied", fields: { projectId: P, changeId: A, versions: 1 } },
    ]);
  });

  test("Rewriting a pending decision keeps its write order", async () => {
    await using h = await setup();
    await h.seed([{ kind: "decision", content: content.decision("A") }]);
    const base = { projectId: P, changeId: A, kind: "decision" } as const;
    const x = await h.write({ ...base, op: "add", content: content.decision("X") });
    const y = await h.write({ ...base, op: "add", content: content.decision("Y") });
    await h.write({ ...base, op: "change", itemId: x, content: content.decision("X2") });

    const number = (items: readonly DocItem[], id: string) =>
      decisionNumberOf(items.find((i) => i.id === id)?.content);
    const preview = await h.docs.preview(P, A);
    expect([number(preview, x), number(preview, y)]).toEqual([2, 3]);

    await h.apply(A);
    const living = await h.docs.living(P);
    expect([number(living, x), number(living, y)]).toEqual([2, 3]);
  });

  test("A refused apply logs one info entry", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: { ...content.requirement(must(cap)), scenarios: [] },
    });

    const r = await h.docs.applyOnMerge(P, A);

    expect(r.ok).toBe(false);
    expect(h.logs.filter((l) => l.msg.startsWith("delta apply"))).toEqual([
      {
        level: "info",
        msg: "delta apply refused",
        fields: { projectId: P, changeId: A, code: "invalid-docs" },
      },
    ]);
  });
});
