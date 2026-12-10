import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P, change, content, forEachRepository, type Harness } from "./harness.ts";

const A = change("a");
const B = change("b");

const addTerm = (h: Harness, changeId = A, term = "Unit", p = P) =>
  h.write({
    projectId: p,
    changeId,
    op: "add",
    kind: "glossary-term",
    content: content.term(term),
  });

forEachRepository((setup) => {
  test("groups equal delta(c)", async () => {
    await using h = await setup();
    await addTerm(h, A, "Unit");
    await addTerm(h, B, "Cap");

    const groups = await h.docs.openDeltas(P);

    expect(groups.map((g) => g.changeId)).toEqual([A, B]);
    for (const g of groups) expect(g.ops).toEqual(await h.docs.delta(g.changeId));
  });

  test("lists item ids in op order", async () => {
    await using h = await setup();
    const term = await addTerm(h, A);
    const text = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "product",
      content: content.text(),
    });

    const [group] = await h.docs.openDeltas(P);

    expect(group?.itemIds).toEqual([term, text]);
  });

  test("omits applied and discarded", async () => {
    await using h = await setup();
    await addTerm(h, A);
    await addTerm(h, B, "Cap");
    await h.apply(A);
    await h.docs.discard(P, B);

    expect(await h.docs.openDeltas(P)).toEqual([]);
  });

  test("excludes other projects", async () => {
    await using h = await setup();
    await addTerm(h, A, "Unit", idOf("project", "p2"));

    expect(await h.docs.openDeltas(P)).toEqual([]);
  });
});
