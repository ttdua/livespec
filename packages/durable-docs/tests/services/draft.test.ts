import { expect, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import type { DeltaWrite } from "../../src/services/durable-docs.ts";
import { P, START, change, content, forEachRepository, must, type Harness } from "./harness.ts";

const A = change("a");
const B = change("b");
const HOUR_MS = 3_600_000;

const addTerm = (h: Harness, name: string) =>
  h.write({
    projectId: P,
    changeId: A,
    op: "add",
    kind: "glossary-term",
    content: content.term(name),
  });

const revisionOf = async (h: Harness) => (await h.docs.draft(P, A))?.revision;

forEachRepository((setup) => {
  test("Revision follows writes", async () => {
    await using h = await setup();
    const [seeded] = await h.seed([{ kind: "glossary-term", content: content.term("Held") }]);
    const rewrite = (changeId: ChangeId): DeltaWrite => ({
      projectId: P,
      changeId,
      op: "change",
      itemId: must(seeded),
      content: content.term("Held", `by ${changeId}`),
    });
    await h.write(rewrite(B));
    const own = await addTerm(h, "Unit");
    const refused = await h.docs.writeDelta(rewrite(A));
    expect(refused.ok ? "written" : refused.error.code).toBe("spec-locked");
    h.clock.advance(HOUR_MS);

    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: own,
      content: content.term("Unit", "Changed."),
    });

    expect(await h.docs.draft(P, A)).toEqual({
      revision: 2,
      updatedAt: new Date(START.getTime() + HOUR_MS),
      ops: await h.docs.delta(A),
    });
  });

  test("a refused apply leaves the revision unchanged", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [seeded] = await h.seed([{ kind: "glossary-term", content: content.term("Held") }]);
    const rewrite = (changeId: ChangeId): DeltaWrite => ({
      projectId: P,
      changeId,
      op: "change",
      itemId: must(seeded),
      content: content.term("Held", `by ${changeId}`),
    });
    await h.write(rewrite(A));
    await h.write(rewrite(B));
    await h.apply(A);
    const before = await h.docs.draft(P, B);

    const refused = await h.docs.applyOnMerge(P, B);

    expect(refused.ok ? "applied" : refused.error.code).toBe("spec-conflict");
    expect(await h.docs.draft(P, B)).toEqual(before);
    expect(before?.revision).toBe(1);
  });

  test("Emptied delta", async () => {
    await using h = await setup();
    const term = await addTerm(h, "Unit");
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: term });
    expect(await h.docs.draft(P, A)).toBeUndefined();

    await addTerm(h, "Other");

    expect(await revisionOf(h)).toBe(3);
  });

  test("a discard of a written delta raises the revision", async () => {
    await using h = await setup();
    await addTerm(h, "Unit");
    await h.docs.discard(P, A);
    expect(await h.docs.draft(P, A)).toBeUndefined();

    await addTerm(h, "Unit");

    expect(await revisionOf(h)).toBe(3);
  });

  test("a merge of a written delta raises the revision", async () => {
    await using h = await setup();
    await addTerm(h, "Unit");
    await h.apply(A);
    expect(await h.docs.draft(P, A)).toBeUndefined();

    await addTerm(h, "Other");

    expect(await revisionOf(h)).toBe(3);
  });

  test("a discard of an empty delta does not raise the revision", async () => {
    await using h = await setup();
    await h.docs.discard(P, A);
    const term = await addTerm(h, "Unit");
    expect(await revisionOf(h)).toBe(1);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: term });
    await h.docs.discard(P, A);

    await addTerm(h, "Other");

    expect(await revisionOf(h)).toBe(3);
  });

  test("a draft read with another project is nothing", async () => {
    await using h = await setup();
    await addTerm(h, "Unit");

    expect(await h.docs.draft(idOf("project", "p2"), A)).toBeUndefined();
  });
});
