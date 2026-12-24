import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { builderModel } from "../../src/domain/builder-model.ts";
import { reviewRange } from "../../src/domain/review-range.ts";
import { MODEL, UNIT, loopFinding, loopReceipt, loopRound, loopUnit } from "../testing/builders.ts";

const change = { kind: "change" as const };
const unitSubject = { kind: "unit" as const, unitId: UNIT };

describe("reviewRange", () => {
  test("First review range", () => {
    expect(
      reviewRange({
        subject: change,
        phaseId: "review",
        rounds: [],
        head: "abc1",
        base: "base0",
      }),
    ).toEqual({
      from: "base0",
      to: "abc1",
    });
  });

  test("Re-review is scoped and fresh", () => {
    const previous = loopRound({
      findings: [loopFinding({ open: false, disposition: "fixed" })],
    });
    expect(
      reviewRange({
        subject: change,
        phaseId: "review",
        rounds: [previous],
        head: "abc2",
        base: "b",
      }),
    ).toEqual({
      from: "abc1",
      to: "abc2",
      previous,
    });
  });

  test("Cancelled round is not the base", () => {
    const first = loopRound();
    const cancelled = loopRound({ number: 2, headSha: "abc2", state: "cancelled" });
    const range = reviewRange({
      subject: change,
      phaseId: "review",
      rounds: [first, cancelled],
      head: "abc3",
      base: "b",
    });
    expect(range).toEqual({ from: "abc1", to: "abc3", previous: first });
  });

  test("a round of an earlier iteration of the same phase is still the base", () => {
    const earlier = loopRound({ phaseId: "review", headSha: "abc1" });
    const other = loopRound({ phaseId: "build", headSha: "abc2" });
    const range = reviewRange({
      subject: change,
      phaseId: "review",
      rounds: [earlier, other],
      head: "abc3",
      base: "b",
    });
    expect(range).toEqual({ from: "abc1", to: "abc3", previous: earlier });
  });

  test("rounds of another subject or persona are not the base", () => {
    const rounds = [
      loopRound({ persona: "security" }),
      loopRound({ subject: unitSubject }),
      loopRound({ subject: { kind: "unit", unitId: idOf("unit", "u-2") } }),
    ];
    expect(
      reviewRange({ subject: change, phaseId: "review", rounds, head: "abc9", base: "b" }).from,
    ).toBe("b");
    const security = reviewRange({
      subject: change,
      phaseId: "review",
      persona: "security",
      rounds,
      head: "abc9",
      base: "b",
    });
    expect(security.previous).toBe(rounds[0]);
  });

  test("a first unit review spans the unit from its first start to its latest finish", () => {
    const unit = loopUnit({
      receipts: [
        loopReceipt({ seq: 1, kind: "start", sha: "s1" }),
        loopReceipt({ seq: 2, sha: "f1" }),
        loopReceipt({ seq: 3, kind: "start", sha: "f1" }),
        loopReceipt({ seq: 4, sha: "f2", outcome: "green" }),
      ],
    });
    const range = reviewRange({
      subject: unitSubject,
      phaseId: "review",
      rounds: [],
      head: "h",
      base: "b",
      unit,
    });
    expect(range).toEqual({ from: "s1", to: "f2" });
  });

  test("a first review of a unit that was never built throws", () => {
    const question = {
      subject: unitSubject,
      phaseId: "review",
      rounds: [],
      head: "h",
      base: "b",
      unit: loopUnit(),
    };
    expect(() => reviewRange(question)).toThrow(UNIT);
  });
});

describe("builderModel", () => {
  const other = { agentId: MODEL.agentId, modelId: "m2" };
  test("the model with the most units", () => {
    const built = [
      { position: 0, model: MODEL },
      { position: 1, model: other },
      { position: 2, model: { ...other } },
    ];
    expect(builderModel(built)).toEqual(other);
  });
  test("the first in plan order on a tie", () => {
    const built = [
      { position: 1, model: MODEL },
      { position: 0, model: other },
    ];
    expect(builderModel(built)).toEqual(other);
  });
  test("none without built units", () => {
    expect(builderModel([])).toBeUndefined();
  });
});
