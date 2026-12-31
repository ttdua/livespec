import { describe, expect, test } from "bun:test";
import { decideRequestChanges, decideRevise, decideWithdraw } from "../../src/domain/rounds.ts";
import { decideDiscuss } from "../../src/domain/thread.ts";
import { content, facts, noAsker, NOW, openRequest, rid, sid, valid } from "./testkit.ts";
import type { Decision } from "../../src/domain/decision.ts";

const CV = "1|document/d1@1";
const code = (d: Decision): string => (d.ok ? "ok" : d.error.code);
const input = {
  notes: "Split the scenario",
  comments: [{ target: "s1", text: "too big" }],
  contentVersion: CV,
};
const ctx = { contentVersion: CV };
const awaiting = openRequest({ round: 1, state: { stage: "open", awaitingRevision: true } });

describe("decideRequestChanges", () => {
  test("closes the round and awaits a revision", () => {
    const d = decideRequestChanges(openRequest(), input, ctx, facts());
    if (!d.ok) throw new Error("expected ok");
    expect(d.value.request.state).toEqual({ stage: "open", awaitingRevision: true });
    expect(d.value.rounds[0]).toMatchObject({
      round: 1,
      outcome: "changes-requested",
      notes: "Split the scenario",
    });
    expect(d.value.events.map((e) => e.type)).toEqual(["request.changes-requested"]);
    expect(d.value.inputs[0]).toMatchObject({ class: "answer", key: `request:${rid}:round:1` });
    expect(d.value.inputs[0]?.text).toContain("Split the scenario");
    expect(d.value.inputs[0]?.text).toContain("s1: too big");
    expect(d.value.clearDraft).toBe(true);
  });
  test("refusals", () => {
    const run = (r = openRequest(), i = input, c = ctx) =>
      code(decideRequestChanges(r, i, c, facts()));
    expect(run(openRequest(), { ...input, notes: " " })).toBe("invalid-answer");
    expect(run(openRequest({ state: { stage: "withdrawn", reason: "x", at: new Date(0) } }))).toBe(
      "request-closed",
    );
    expect(run(awaiting)).toBe("awaiting-revision");
    expect(run(noAsker())).toBe("no-asker");
    expect(run(openRequest(), input, { contentVersion: "other" })).toBe("stale");
  });
});

describe("decideRevise", () => {
  const revised = valid({ content: { ...content, ask: "New ask" } });
  test("after changes requested starts round 2", () => {
    const d = decideRevise(awaiting, revised, { sessionId: sid("s1") }, sid("s1"), facts());
    if (!d.ok) throw new Error("expected ok");
    expect(d.value.request).toMatchObject({ round: 2, revision: 2, version: 2 });
    expect(d.value.request.state).toEqual({ stage: "open", awaitingRevision: false });
    expect(d.value.rounds[0]).toMatchObject({ round: 2, outcome: "open" });
    expect(d.value.events.map((e) => e.type)).toEqual(["request.revised"]);
  });
  test("open round keeps its number", () => {
    const d = decideRevise(openRequest(), revised, { application: true }, undefined, facts());
    expect(d.ok && d.value.request).toMatchObject({ round: 1, revision: 2 });
    expect(d.ok && d.value.request.content.ask).toBe("New ask");
  });
  test("refusals", () => {
    expect(
      code(decideRevise(openRequest(), revised, { sessionId: sid("s2") }, sid("s1"), facts())),
    ).toBe("not-the-asker");
    expect(
      code(decideRevise(noAsker(), revised, { sessionId: sid("s1") }, undefined, facts())),
    ).toBe("not-the-asker");
    const closed = openRequest({ state: { stage: "withdrawn", reason: "x", at: new Date(0) } });
    expect(code(decideRevise(closed, revised, { application: true }, undefined, facts()))).toBe(
      "request-closed",
    );
  });
});

describe("the holder of the asker's role revises", () => {
  const revised = valid({ content: { ...content, ask: "New ask" } });
  const by = (session: string) =>
    decideRevise(openRequest(), revised, { sessionId: sid(session) }, sid("s2"), facts());
  test("Successor revises", () => {
    const d = by("s2");
    if (!d.ok) throw new Error(d.error.code);
    expect(d.value.request).toMatchObject({ asker: sid("s1"), revision: 2 });
    expect(d.value.request.content.ask).toBe("New ask");
  });
  test("Unrelated session is refused", () => {
    expect([by("s3"), by("s1")].map(code)).toEqual(["not-the-asker", "not-the-asker"]);
  });
});

describe("decideWithdraw", () => {
  test("open request is withdrawn", () => {
    const d = decideWithdraw(openRequest(), "abandoned", facts());
    if (!d.ok) throw new Error("expected ok");
    expect(d.value.request.state).toMatchObject({ stage: "withdrawn", reason: "abandoned" });
    expect(d.value.events.map((e) => e.type)).toEqual(["request.withdrawn"]);
    expect(d.value.rounds[0]?.outcome).toBe("withdrawn");
  });
  test("awaiting revision is withdrawn too", () => {
    const d = decideWithdraw(awaiting, "merged", facts());
    expect(d.ok && d.value.request.state.stage).toBe("withdrawn");
    expect(d.ok && d.value.events).toHaveLength(1);
  });
  test("closed request is a no-op", () => {
    const answered = openRequest({
      state: {
        stage: "answered",
        answer: { optionId: "a", notes: "", comments: [], at: new Date(0), actor: "user" },
      },
    });
    const d = decideWithdraw(answered, "x", facts());
    expect(d.ok && d.value.events).toEqual([]);
    expect(d.ok && d.value.request).toBe(answered);
  });
});

describe("request-changes trigger", () => {
  const gate = (round: number) => openRequest({ kind: "define-gate", round });
  test("Request changes on a gate carries gate", () => {
    const d = decideRequestChanges(gate(1), input, ctx, facts());
    expect(d.ok && d.value.inputs[0]?.trigger).toEqual({
      kind: "gate",
      id: `request:${rid}:round:1`,
    });
  });
  test("Each round of a gate is its own milestone", () => {
    const first = decideRequestChanges(gate(1), input, ctx, facts());
    const second = decideRequestChanges(gate(2), input, ctx, facts());
    const ids = [first, second].map((d) => d.ok && d.value.inputs[0]?.trigger?.id);
    expect(ids).toEqual([`request:${rid}:round:1`, `request:${rid}:round:2`]);
  });
  test("Questions and stuck carry no trigger", () => {
    for (const kind of ["question", "stuck"] as const) {
      const d = decideRequestChanges(openRequest({ kind }), input, ctx, facts());
      expect(d.ok && d.value.inputs[0]).not.toHaveProperty("trigger");
    }
  });
});

describe("Request changes on a Shaping review", () => {
  const review = () => ({ ...noAsker(), kind: "shaping-review" as const });

  test("Request changes closes a Shaping review", () => {
    const d = decideRequestChanges(review(), input, ctx, facts());
    if (!d.ok) throw new Error(`unexpected ${d.error.code}`);
    expect(d.value.request.state).toEqual({ stage: "changes-requested", at: NOW });
    expect(d.value.rounds).toEqual([
      expect.objectContaining({
        round: 1,
        outcome: "changes-requested",
        notes: "Split the scenario",
      }),
    ]);
    expect(d.value.events.map((e) => e.type)).toEqual(["request.changes-requested"]);
    expect(d.value.inputs.map((i) => i.trigger)).toEqual([
      { kind: "gate", id: `request:${rid}:round:1` },
    ]);
  });

  test("the closed review refuses every later command and ignores a withdrawal", () => {
    const closed = { ...review(), state: { stage: "changes-requested" as const, at: NOW } };
    expect(code(decideRequestChanges(closed, input, ctx, facts()))).toBe("request-closed");
    expect(code(decideRevise(closed, valid(), { application: true }, undefined, facts()))).toBe(
      "request-closed",
    );
    expect(code(decideDiscuss(closed, "still there?", facts()))).toBe("request-closed");
    const withdrawn = decideWithdraw(closed, "x", facts());
    expect(withdrawn.ok && withdrawn.value.events).toEqual([]);
    expect(withdrawn.ok && withdrawn.value.request).toBe(closed);
  });

  test("a Define gate still stays open and awaits a revision", () => {
    const d = decideRequestChanges(openRequest({ kind: "define-gate" }), input, ctx, facts());
    expect(d.ok && d.value.request.state).toEqual({ stage: "open", awaitingRevision: true });
  });
});

test("Labelled comment in an Input", () => {
  const d = decideRequestChanges(
    openRequest({ kind: "define-gate" }),
    {
      notes: "Split it",
      comments: [{ target: "requirement/d-1", label: "Per-IP cap", text: "Name the limit" }],
      contentVersion: ctx.contentVersion,
    },
    ctx,
    facts(),
  );
  expect(d.ok && d.value.inputs.map((i) => i.text)).toEqual([
    "Changes requested: Split it\nPer-IP cap (requirement/d-1): Name the limit",
  ]);
});
