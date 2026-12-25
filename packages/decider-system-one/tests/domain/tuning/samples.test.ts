import { expect, test } from "bun:test";
import { milestoneRecord, sessionRecord } from "../../testing/tuning-records.ts";
import { effortSamples, tierSamples } from "../../../src/domain/tuning/samples.ts";

test("Reviewer decisions enter", () => {
  const records = [
    ...Array.from({ length: 60 }, () => sessionRecord({ role: "implementer", tierScore: 1 })),
    ...Array.from({ length: 50 }, () => sessionRecord({ role: "reviewer", tierScore: 1 })),
  ];
  expect(tierSamples(records, 500)).toHaveLength(110);
});

test("Rules decisions never enter", () => {
  const rules = sessionRecord({ entry: "rules", tierScore: 1 });
  expect(tierSamples([rules], 500)).toHaveLength(0);
  expect(effortSamples([sessionRecord({ entry: "rules", effortScore: 1 })], 500)).toHaveLength(0);
});

test("Answer without probabilities never enters", () => {
  const bare = sessionRecord({});
  expect(tierSamples([bare], 500)).toHaveLength(0);
  expect(effortSamples([bare], 500)).toHaveLength(0);
});

test("Tier down keeps Jev's score", () => {
  const record = sessionRecord({ tierScore: 1.9 });
  const [sample] = tierSamples([record], 500);
  expect(sample?.score).toBe(1.9);
});

test("Rules after an empty tier", () => {
  const record = sessionRecord({
    entry: "rules",
    answeredBy: "A",
    tierScore: 1.2,
    effortScore: 1.5,
  });
  expect(tierSamples([record], 500).map((s) => s.score)).toEqual([1.2]);
  expect(effortSamples([record], 500)).toHaveLength(0);
});

test("a sample knows whether frontier was offered and the role", () => {
  const record = sessionRecord({
    role: "main",
    tierScore: 2,
    offered: ["broad", "deep", "frontier"],
  });
  expect(tierSamples([record], 500)[0]).toMatchObject({ frontierOffered: true, role: "main" });
});

test("Older rubric never enters", () => {
  const records = [
    ...Array.from({ length: 80 }, () => sessionRecord({ tierScore: 1, rubricVersion: null })),
    ...Array.from({ length: 30 }, () => sessionRecord({ tierScore: 1 })),
  ];
  expect(tierSamples(records, 500)).toHaveLength(30);
});

test("Session of an older rubric gives no sample", () => {
  const session = sessionRecord({ effortScore: 1, rubricVersion: null });
  const gate = milestoneRecord({ sessionId: session.sessionId ?? "", score: 2 });
  expect(effortSamples([session, gate], 500)).toHaveLength(0);
});

test("Current rubric session keeps its milestone samples", () => {
  const session = sessionRecord({ effortScore: 1 });
  const gate = milestoneRecord({ sessionId: session.sessionId ?? "", score: 2 });
  expect(effortSamples([session, gate], 500).map((s) => s.score)).toEqual([2]);
});

test("Window keeps the latest samples", () => {
  const records = Array.from({ length: 620 }, (_, i) => {
    const session = sessionRecord({ tierScore: i });
    const id = session.sessionId ?? "";
    return [
      session,
      ...Array.from({ length: 10 }, () => milestoneRecord({ sessionId: id, score: 1 })),
    ];
  }).flat();
  const samples = tierSamples(records, 500);
  expect(samples).toHaveLength(500);
  expect(samples[0]?.score).toBe(120);
});

test("Modes are not mixed", () => {
  const standard = Array.from({ length: 120 }, () =>
    sessionRecord({ mode: "standard", tierScore: 1 }),
  );
  const budget = Array.from({ length: 30 }, () => sessionRecord({ mode: "budget", tierScore: 1 }));
  expect(tierSamples(standard, 500)).toHaveLength(120);
  expect(tierSamples(budget, 500)).toHaveLength(30);
});

test("Subagent gives its creation score", () => {
  const session = sessionRecord({ role: "implementer", effortScore: 1.2, sessionId: "x" });
  const [sample] = effortSamples([session], 500);
  expect(effortSamples([session], 500)).toHaveLength(1);
  expect(sample).toMatchObject({ score: 1.2, segment: 0, sessionId: "x" });
});

test("First milestone replaces the creation score", () => {
  const session = sessionRecord({ role: "main", effortScore: 0.2, sessionId: "x" });
  const gate = milestoneRecord({ sessionId: "x", score: 1.4 });
  expect(effortSamples([session, gate], 500).map((s) => s.score)).toEqual([1.4]);
});

test("One sample per phase segment", () => {
  const session = sessionRecord({ role: "main", effortScore: 0.2, sessionId: "x" });
  const records = [
    session,
    milestoneRecord({ sessionId: "x", score: 0.5 }),
    milestoneRecord({ sessionId: "x", score: 0.6 }),
    milestoneRecord({ sessionId: "x", score: 0.7 }),
    milestoneRecord({ sessionId: "x", kind: "phase", score: 1.0 }),
    milestoneRecord({ sessionId: "x", kind: "answer", score: 2.0 }),
  ];
  expect(effortSamples(records, 500).map((s) => s.score)).toEqual([0.5, 1.0]);
});

test("Kept level gives no sample", () => {
  const session = sessionRecord({ role: "main", effortScore: 0.2, sessionId: "x" });
  const records = [
    session,
    milestoneRecord({ sessionId: "x", score: 0.5 }),
    milestoneRecord({ sessionId: "x", kind: "phase", entry: "rules" }),
  ];
  expect(effortSamples(records, 500).map((s) => s.score)).toEqual([0.5]);
});

test("the first scored milestone of a segment is kept when an earlier one is a rules decision", () => {
  const records = [
    sessionRecord({ role: "main", sessionId: "x" }),
    milestoneRecord({ sessionId: "x", entry: "rules", score: 9 }),
    milestoneRecord({ sessionId: "x", score: 1.1 }),
  ];
  expect(effortSamples(records, 500).map((s) => s.score)).toEqual([1.1]);
});

test("Chat decision counts as a trigger decision", () => {
  const session = sessionRecord({ sessionId: "x", effortScore: 0.2 });
  const chat = milestoneRecord({ sessionId: "x", kind: "chat", score: 1.1 });
  expect(effortSamples([session, chat], 500).map((s) => s.score)).toEqual([1.1]);
});

test("Batch with a phase trigger starts a segment", () => {
  const session = sessionRecord({ sessionId: "x" });
  const first = milestoneRecord({ sessionId: "x", kind: "chat", score: 0.9 });
  const batch = milestoneRecord({
    sessionId: "x",
    triggers: [
      { kind: "phase", id: "p1" },
      { kind: "chat", id: "c1" },
    ],
    score: 1.6,
  });
  expect(effortSamples([session, first, batch], 500).map((s) => s.score)).toEqual([0.9, 1.6]);
});

test("Refused decision never enters", () => {
  const records = [
    sessionRecord({ sessionId: "x", tierScore: 0.4, refused: true }),
    sessionRecord({ sessionId: "x", tierScore: 0.5 }),
  ];
  expect(tierSamples(records, 500).map((s) => s.score)).toEqual([0.5]);
});

test("Launch decided on two models counts once", () => {
  const records = [
    sessionRecord({ sessionId: "x", tierScore: 1.1, effortScore: 1 }),
    sessionRecord({ sessionId: "x", tierScore: 1.3, effortScore: 2 }),
  ];
  expect(tierSamples(records, 500).map((s) => s.score)).toEqual([1.3]);
  expect(effortSamples(records, 500).map((s) => [s.segment, s.score])).toEqual([[0, 2]]);
});

test("Session decided again counts once", () => {
  const records = [
    sessionRecord({ sessionId: "x", effortScore: 0.4, refused: true }),
    sessionRecord({ sessionId: "x", effortScore: 1 }),
    milestoneRecord({ sessionId: "x", score: 2 }),
  ];
  expect(effortSamples(records, 500).map((s) => s.score)).toEqual([2]);
});

test("a later refusal does not replace the decision that chose a model", () => {
  const records = [
    sessionRecord({ sessionId: "x", tierScore: 1.1 }),
    sessionRecord({ sessionId: "x", tierScore: 0.4, refused: true }),
  ];
  expect(tierSamples(records, 500).map((s) => s.score)).toEqual([1.1]);
});

test("session decisions without a session id each stand for themselves", () => {
  const records = [1.1, 1.3].map((tierScore) => {
    const { sessionId: _sessionId, ...record } = sessionRecord({ tierScore });
    return record;
  });
  expect(tierSamples(records, 500).map((s) => s.score)).toEqual([1.1, 1.3]);
});
