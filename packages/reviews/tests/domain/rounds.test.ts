import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { findingOf, roundOf } from "../testing/builders.ts";
import { decideOpen, type OpenInput } from "../../src/domain/rounds.ts";

const done = (n: number, patch = {}) =>
  roundOf(`r${n}`, { number: n, state: "completed", ...patch });
const budget = { budgetFrom: 1, attempt: 0 };
const input = (patch: Partial<OpenInput> = {}): OpenInput => ({
  prior: [],
  priorFindings: [],
  cap: 3,
  budget,
  ...patch,
});
const three = [done(1), done(2), done(3)];
const KEY = "chg-1/review/-/-";

describe("decideOpen", () => {
  test("first round is number 1; numbering continues across iterations", () => {
    expect(decideOpen(input())).toMatchObject({ kind: "open", number: 1 });
    const prior = [done(1, { iteration: 1 })];
    expect(decideOpen(input({ prior }))).toMatchObject({ kind: "open", number: 2 });
  });
  test("an open previous round refuses", () => {
    const prior = [roundOf("r1")];
    expect(decideOpen(input({ prior }))).toMatchObject({ kind: "refuse", code: "round-open" });
  });
  test("Cancelled round lets the next one open", () => {
    const prior = [done(1, { state: "cancelled" })];
    expect(decideOpen(input({ prior }))).toMatchObject({ kind: "open", number: 2 });
  });
  test("Findings of a cancelled round still block", () => {
    const r1 = done(1, { state: "cancelled" });
    const out = decideOpen(input({ prior: [r1], priorFindings: [findingOf("f1", r1)] }));
    expect(out).toMatchObject({
      kind: "refuse",
      code: "previous-round-open-findings",
      details: { findingIds: ["f1"] },
    });
  });
  test("Cancelled round is not counted", () => {
    const prior = [done(1), done(2), done(3, { state: "cancelled" })];
    expect(decideOpen(input({ prior }))).toEqual({ kind: "open", number: 4, budget });
  });
  test("a cancelled round is left out of the count since the budget start", () => {
    const prior = [...three, done(4, { state: "cancelled" }), done(5), done(6)];
    const restarted = { budgetFrom: 4, attempt: 1 };
    expect(decideOpen(input({ prior, budget: restarted }))).toMatchObject({
      kind: "open",
      number: 7,
    });
    expect(decideOpen(input({ prior: [...prior, done(7)], budget: restarted }))).toMatchObject({
      kind: "raise-stuck",
      rounds: 3,
    });
  });
  test("open findings of the previous round are listed", () => {
    const r1 = done(1);
    const nit = findingOf("n1", r1, { severity: "nit" });
    const closed = findingOf("c1", r1, {
      disposition: { kind: "rejected", reason: "x", by: "agent", at: "" },
    });
    const out = decideOpen(input({ prior: [r1], priorFindings: [nit, closed] }));
    expect(out).toMatchObject({
      kind: "refuse",
      code: "previous-round-open-findings",
      details: { findingIds: ["n1"] },
    });
  });
  test("the round after the cap raises Stuck", () => {
    const out = decideOpen(input({ prior: three }));
    expect(out).toEqual({
      kind: "raise-stuck",
      key: `${KEY}:3:1`,
      rounds: 3,
      budget: { budgetFrom: 1, attempt: 1 },
    });
  });
  test("a pending request returns the same id", () => {
    const requestId = idOf("request", "q1");
    const b = { ...budget, attempt: 1, stuckRequestId: requestId };
    const out = decideOpen(input({ prior: three, budget: b, stuckAnswer: "pending" }));
    expect(out).toEqual({
      kind: "refuse",
      code: "review-rounds-exhausted",
      details: { requestId },
    });
  });
  test("continue opens round 4 and restarts the budget from it", () => {
    const b = { ...budget, attempt: 1, stuckRequestId: idOf("request", "q1") };
    const out = decideOpen(input({ prior: three, budget: b, stuckAnswer: "continue" }));
    expect(out).toEqual({ kind: "open", number: 4, budget: { budgetFrom: 4, attempt: 1 } });
    const next = decideOpen(
      input({ prior: [...three, done(4)], budget: { budgetFrom: 4, attempt: 1 } }),
    );
    expect(next).toMatchObject({ kind: "open", number: 5 });
  });
  test("not-continue raises again with attempt + 1", () => {
    const b = { ...budget, attempt: 1, stuckRequestId: idOf("request", "q1") };
    const out = decideOpen(input({ prior: three, budget: b, stuckAnswer: "not-continue" }));
    expect(out).toMatchObject({ kind: "raise-stuck", key: `${KEY}:3:2`, budget: { attempt: 2 } });
  });
});
