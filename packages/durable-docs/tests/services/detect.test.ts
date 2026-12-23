import { expect, test } from "bun:test";
import { P, change, content, forEachRepository, must } from "./harness.ts";

const A = change("a");
const B = change("b");

forEachRepository((setup) => {
  test("Moved base version is reported", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req] = await h.seed([{ kind: "requirement", content: content.requirement(must(cap)) }]);
    for (const c of [A, B]) {
      await h.write({
        projectId: P,
        changeId: c,
        op: "change",
        itemId: must(req),
        content: content.requirement(must(cap), "Per-IP cap", `The API SHALL cap for ${c}.`),
      });
    }
    await h.apply(A);

    expect(await h.docs.conflicts(P, B)).toEqual([
      { itemId: must(req), kind: "requirement", baseVersion: 1, currentVersion: 2 },
    ]);
  });

  test("No conflict when nothing moved", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    await h.write({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: must(term),
      content: content.term("Unit", "x"),
    });
    await h.write({
      projectId: P,
      changeId: B,
      op: "add",
      kind: "glossary-term",
      content: content.term("Cap"),
    });
    expect(await h.docs.conflicts(P, B)).toEqual([]);
  });

  test("Removed item is reported", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    await h.write({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: must(term),
      content: content.term("Unit", "x"),
    });
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: must(term) });
    await h.apply(A);

    expect(await h.docs.conflicts(P, B)).toEqual([
      { itemId: must(term), kind: "glossary-term", baseVersion: 1, currentVersion: 2 },
    ]);
  });

  test("Preview survives a target removed by another change", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    await h.write({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: must(term),
      content: content.term("Unit", "x"),
    });
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: must(term) });
    await h.apply(A);

    expect(await h.docs.preview(P, B)).toEqual([]);
    expect(await h.docs.validate(P, B)).toBeDefined();
    expect(await h.docs.render(P, B)).toBeDefined();
    expect(await h.docs.conflicts(P, B)).toEqual([
      { itemId: must(term), kind: "glossary-term", baseVersion: 1, currentVersion: 2 },
    ]);
  });

  test("Detect mode takes no lock", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req] = await h.seed([{ kind: "requirement", content: content.requirement(must(cap)) }]);
    for (const c of [A, B]) {
      const r = await h.docs.writeDelta({
        projectId: P,
        changeId: c,
        op: "change",
        itemId: must(req),
        content: content.requirement(must(cap)),
      });
      expect(r.ok).toBe(true);
    }
    expect(await h.docs.locks(P)).toEqual([]);
  });

  test("Second product add fails on apply in detect mode", async () => {
    await using h = await setup();
    h.setMode("detect");
    for (const c of [A, B]) {
      await h.write({
        projectId: P,
        changeId: c,
        op: "add",
        kind: "product",
        content: content.text(),
      });
    }
    await h.apply(A);

    const r = await h.docs.applyOnMerge(P, B);
    expect(r.ok ? undefined : r.error.code).toBe("invalid-docs");
  });

  test("Requirement added since the removal conflicts", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    await h.write({ projectId: P, changeId: B, op: "remove", itemId: must(cap) });
    const burst = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(must(cap), "Burst"),
    });
    await h.apply(A);

    expect(await h.docs.conflicts(P, B)).toEqual([
      { itemId: burst, kind: "requirement", baseVersion: 0, currentVersion: 1 },
    ]);
    const r = await h.docs.applyOnMerge(P, B);
    expect(r.ok ? undefined : r.error.code).toBe("spec-conflict");
  });
});
