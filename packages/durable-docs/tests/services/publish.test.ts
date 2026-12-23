import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { P, change, content, forEachRepository, type Harness, must } from "./harness.ts";

const A = change("a");

const term = (h: Harness, name = "Unit", changeId = A) =>
  h.write({
    projectId: P,
    changeId,
    op: "add",
    kind: "glossary-term",
    content: content.term(name),
  });

const types = (h: Harness) => h.events.map((e) => e.type);

forEachRepository((setup) => {
  test("write publishes delta-changed", async () => {
    await using h = await setup();
    const id = await term(h);

    expect(h.events.map((e) => e.type)).toEqual(["doc.delta-changed", "doc.locks-changed"]);
    expect(h.events[0]?.payload).toEqual({ changeId: A, itemIds: [id] });
    expect(h.events[0]?.projectId).toBe(P);
  });

  test("refused write publishes nothing", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req] = await h.seed([{ kind: "requirement", content: content.requirement(must(cap)) }]);
    await h.write({
      projectId: P,
      changeId: change("b"),
      op: "change",
      itemId: must(req),
      content: content.requirement(must(cap), "Per-IP cap", "The API SHALL cap at 9."),
    });
    h.events.length = 0;

    const locked = await h.docs.writeDelta({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: must(req),
      content: content.requirement(must(cap), "Per-IP cap", "The API SHALL cap at 5."),
    });
    const invalid = await h.docs.writeDelta({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: idOf("doc", "doc_missing"),
      content: content.term(),
    });

    expect(locked.ok).toBe(false);
    expect(invalid.ok).toBe(false);
    expect(h.events).toEqual([]);
  });

  test("drop publishes item", async () => {
    await using h = await setup();
    const id = await term(h);
    h.events.length = 0;

    await h.write({ projectId: P, changeId: A, op: "remove", itemId: id });

    expect(h.events.map((e) => e.payload)).toEqual([{ changeId: A, itemIds: [id] }]);
  });

  test("removing a living capability publishes it and its dropped requirement op", async () => {
    await using h = await setup();
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req] = await h.seed([{ kind: "requirement", content: content.requirement(must(cap)) }]);
    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: must(req),
      content: content.requirement(must(cap), "Per-IP cap", "The API SHALL cap at 5."),
    });
    h.events.length = 0;

    await h.write({ projectId: P, changeId: A, op: "remove", itemId: must(cap) });

    expect(h.events[0]?.type).toBe("doc.delta-changed");
    expect(h.events[0]?.payload).toEqual({ changeId: A, itemIds: [must(cap), must(req)] });
  });

  test("dropping an own capability publishes its requirement and itself", async () => {
    await using h = await setup();
    const cap = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "capability",
      content: content.capability(),
    });
    const req = await h.write({
      projectId: P,
      changeId: A,
      op: "add",
      kind: "requirement",
      content: content.requirement(cap),
    });
    h.events.length = 0;

    await h.write({ projectId: P, changeId: A, op: "remove", itemId: cap });

    expect(h.events[0]?.payload).toEqual({ changeId: A, itemIds: [req, cap] });
  });

  test("new lock", async () => {
    await using h = await setup();
    await term(h);

    expect(h.events.filter((e) => e.type === "doc.locks-changed").map((e) => e.payload)).toEqual([
      { changeId: A },
    ]);
  });

  test("rewrite takes no lock", async () => {
    await using h = await setup();
    const id = await term(h);
    h.events.length = 0;

    await h.write({
      projectId: P,
      changeId: A,
      op: "change",
      itemId: id,
      content: content.term("Unit", "Changed."),
    });

    expect(types(h)).toEqual(["doc.delta-changed"]);
  });

  test("detect mode takes no lock event", async () => {
    await using h = await setup();
    h.setMode("detect");
    await term(h);

    expect(types(h)).toEqual(["doc.delta-changed"]);
  });

  test("discard publishes, empty discard too", async () => {
    await using h = await setup();
    const id = await term(h);
    h.events.length = 0;

    await h.docs.discard(P, A);

    expect(h.events.map((e) => e.payload)).toEqual([
      { changeId: A, itemIds: [id] },
      { changeId: A },
    ]);
    expect(types(h)).toEqual(["doc.delta-changed", "doc.locks-changed"]);

    h.events.length = 0;
    await h.docs.discard(P, change("none"));
    expect(h.events.map((e) => e.payload)).toEqual([{ changeId: change("none"), itemIds: [] }]);
  });

  test("discard in detect mode publishes no locks-changed", async () => {
    await using h = await setup();
    h.setMode("detect");
    await term(h);
    h.events.length = 0;

    await h.docs.discard(P, A);

    expect(types(h)).toEqual(["doc.delta-changed"]);
  });

  test("apply publishes versions and locks", async () => {
    await using h = await setup();
    await term(h, "Unit");
    await term(h, "Cap");
    h.events.length = 0;

    const result = await h.docs.applyOnMerge(P, A);

    expect(result.ok && result.value.events.length).toBe(2);
    expect(types(h)).toEqual(["doc.version-created", "doc.version-created", "doc.locks-changed"]);
    if (result.ok) expect(h.events.slice(0, 2)).toEqual([...result.value.events]);
    expect(h.events[2]?.payload).toEqual({ changeId: A });
  });

  test("apply publishes after commit", async () => {
    await using h = await setup();
    await term(h);
    const seen: number[] = [];
    h.bus.subscribe("doc.locks-changed", async () => {
      seen.push((await h.docs.locks(P)).length);
    });

    await h.apply(A);

    expect(seen).toEqual([0]);
  });

  test("empty delta apply publishes locks-changed", async () => {
    await using h = await setup();
    const id = await term(h);
    await h.write({ projectId: P, changeId: A, op: "remove", itemId: id });
    h.events.length = 0;

    await h.apply(A);

    expect(types(h)).toEqual(["doc.locks-changed"]);
  });

  test("refused apply", async () => {
    await using h = await setup();
    h.setMode("detect");
    const [cap] = await h.seed([{ kind: "capability", content: content.capability() }]);
    const [req] = await h.seed([{ kind: "requirement", content: content.requirement(must(cap)) }]);
    const edit = (changeId: ReturnType<typeof change>, text: string) =>
      h.write({
        projectId: P,
        changeId,
        op: "change",
        itemId: must(req),
        content: content.requirement(must(cap), "Per-IP cap", text),
      });
    await edit(A, "The API SHALL cap at 3.");
    await edit(change("b"), "The API SHALL cap at 4.");
    await h.apply(change("b"));
    h.events.length = 0;

    const result = await h.docs.applyOnMerge(P, A);

    expect(result.ok).toBe(false);
    expect(h.events).toEqual([]);
  });
});
