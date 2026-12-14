import { expect, test } from "bun:test";
import { content, forEachRepository, must, P } from "./harness.ts";

forEachRepository((setup) => {
  test("histories returns the same versions as the repository transaction", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req] = await h.seed([
      { kind: "requirement", content: content.requirement(must(cap), "Per-IP cap") },
    ]);
    const ids = [must(req), must(cap)];
    const all = await h.docs.histories(P, ids);
    const first = must(await h.docs.history(P, must(cap)).then((r) => (r.ok ? r.value : null)));
    expect(all.map((v) => v.itemId)).toEqual([must(cap), must(req)].toSorted());
    expect(all.filter((v) => v.itemId === cap)).toEqual([...first]);
  });

  test("histories opens the durable-docs.histories span", async () => {
    await using h = await setup();
    await h.docs.histories(P, []);
    expect(h.spans).toContain("durable-docs.histories");
  });
});
