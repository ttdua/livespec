import { capabilityNameOf } from "../domain/content.ts";
import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P, change, content, forEachRepository, unwrap, must } from "./harness.ts";

const A = change("a");
const B = change("b");

forEachRepository((setup) => {
  test("Living docs list every kind", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req, product, constraints, term, decision] = await h.seed([
      { kind: "requirement", content: content.requirement(must(cap)) },
      { kind: "product", content: content.text("The product.") },
      { kind: "constraints", content: content.text("The constraints.") },
      { kind: "glossary-term", content: content.term() },
      { kind: "decision", content: content.decision() },
    ]);

    const living = await h.docs.living(P);

    const byId = new Map(living.map((i) => [i.id, i]));
    expect(living).toHaveLength(6);
    expect(byId.get(must(cap))?.content).toEqual(content.capability());
    expect(byId.get(must(req))?.content).toEqual({
      ...content.requirement(must(cap)),
      position: 1,
    });
    expect(byId.get(must(product))?.content).toEqual({ text: "The product." });
    expect(byId.get(must(constraints))?.content).toEqual({ text: "The constraints." });
    expect(byId.get(must(term))?.content).toEqual(content.term());
    expect(byId.get(must(decision))?.content).toEqual({ ...content.decision(), number: 1 });
  });

  test("Rename keeps the item id", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: must(cap),
      content: content.capability("request-limits"),
    });
    unwrap(await h.docs.applyOnMerge(P, A));

    const living = await h.docs.living(P);
    expect(living.map((i) => i.id)).toEqual([must(cap)]);
    const history = unwrap(await h.docs.history(P, must(cap)));
    expect(history.map((v) => capabilityNameOf(v.content))).toEqual([
      "rate-limit",
      "request-limits",
    ]);
  });

  test("History keeps old versions", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const req = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(must(cap), "Per-IP cap", "The API SHALL cap at 100."),
    });
    unwrap(await h.docs.applyOnMerge(P, A));
    await h.write({
      projectId: P,
      changeId: B,
      op: "change",
      itemId: req,
      content: content.requirement(must(cap), "Per-IP cap", "The API SHALL cap at 200."),
    });
    unwrap(await h.docs.applyOnMerge(P, B));

    const history = unwrap(await h.docs.history(P, req));
    expect(
      history.map((v) => [v.version, "text" in v.content ? v.content.text : undefined, v.changeId]),
    ).toEqual([
      [1, "The API SHALL cap at 100.", A],
      [2, "The API SHALL cap at 200.", B],
    ]);
  });

  test("Removed item leaves the living docs", async () => {
    await using h = await setup();
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: must(term) });
    unwrap(await h.docs.applyOnMerge(P, A));

    expect(await h.docs.living(P)).toEqual([]);
    const history = unwrap(await h.docs.history(P, must(term)));
    expect(history.at(-1)).toMatchObject({ version: 2, removed: true, content: content.term() });
  });

  test("Requirements go with their capability", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const reqs = await h.seed([
      { kind: "requirement", content: content.requirement(must(cap), "Per-IP cap") },
      { kind: "requirement", content: content.requirement(must(cap), "Burst") },
    ]);
    expect((await h.docs.render(P)).map((f) => f.path)).toContain("specs/rate-limit/spec.md");

    await h.write({ projectId: P, changeId: A, op: "remove", itemId: must(cap) });
    unwrap(await h.docs.applyOnMerge(P, A));

    expect(await h.docs.living(P)).toEqual([]);
    for (const req of reqs) {
      const history = unwrap(await h.docs.history(P, req));
      expect(history.at(-1)).toMatchObject({ version: 2, removed: true, changeId: A });
    }
    expect((await h.docs.render(P)).map((f) => f.path)).not.toContain("specs/rate-limit/spec.md");
  });

  test("history of an unknown id is not-found", async () => {
    await using h = await setup();
    const r = await h.docs.history(P, idOf("doc", "nope"));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("not-found");
  });

  test("history of another project's item is not-found", async () => {
    await using h = await setup();
    const [term] = await h.seed([{ kind: "glossary-term", content: content.term() }]);
    const r = await h.docs.history(idOf("project", "p2"), must(term));
    expect(r.ok).toBe(false);
  });

  test("two stores render identically whatever the insertion order", async () => {
    await using h1 = await setup();
    await using h2 = await setup();
    const terms = [content.term("Zeta"), content.term("Alpha"), content.term("Mu")];
    const caps = [content.capability("b-cap"), content.capability("a-cap")];
    await h1.seed([
      ...terms.map((c) => ({ kind: "glossary-term" as const, content: c })),
      ...caps.map((c) => ({ kind: "capability" as const, content: c })),
    ]);
    await h2.seed([
      ...caps.toReversed().map((c) => ({ kind: "capability" as const, content: c })),
      ...terms.toReversed().map((c) => ({ kind: "glossary-term" as const, content: c })),
    ]);

    expect(await h1.docs.render(P)).toEqual(await h2.docs.render(P));
  });
});
