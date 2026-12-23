import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { findingOf, roundOf } from "../testing/builders.ts";
import { evaluatePhase, type PhaseInput } from "../../src/domain/clean.ts";

const phase = { id: "review", checks: ["review-clean"] };
const input = (patch: Partial<PhaseInput> = {}): PhaseInput => ({
  phase,
  iteration: 1,
  rounds: [],
  findings: [],
  head: "abc123",
  ...patch,
});
const done = (id: string, patch = {}) => roundOf(id, { state: "completed", ...patch });
const codes = (i: PhaseInput) => evaluatePhase(i).map((x) => x.code);

describe("evaluatePhase", () => {
  test("open findings block, with the finding as subject", () => {
    const r = done("r1", { phaseId: "define" });
    const f = findingOf("f1", r, { severity: "minor" });
    const out = evaluatePhase(
      input({ phase: { id: "define", checks: [] }, rounds: [r], findings: [f] }),
    );
    expect(out).toEqual([
      { source: "reviews", code: "open-finding", message: expect.any(String), subject: "f1" },
    ]);
  });
  test("a phase without a round or review-clean is not blocked", () => {
    expect(codes(input({ phase: { id: "plan", checks: [] } }))).toEqual([]);
  });
  test("a missing round is only reported with review-clean", () => {
    expect(codes(input())).toEqual(["review-missing"]);
  });
  test("an open round is reported", () => {
    expect(codes(input({ phase: { id: "review", checks: [] }, rounds: [roundOf("r1")] }))).toEqual([
      "review-open",
    ]);
  });
  test("Cancelled review is not a review", () => {
    const r = done("r1", { state: "cancelled" });
    expect(codes(input({ rounds: [r] }))).toEqual(["review-missing"]);
  });
  test("a cancelled round neither is stale nor replaces the latest round", () => {
    const stale = done("r1", { state: "cancelled", headSha: "old" });
    const persona = done("r2", { state: "cancelled", persona: "sec", headSha: "old" });
    const whole = done("r3");
    const later = done("r4", { number: 2, state: "cancelled", headSha: "old" });
    expect(codes(input({ rounds: [stale, persona] }))).toEqual(["review-missing"]);
    expect(codes(input({ rounds: [whole, later] }))).toEqual([]);
  });
  test("a cancelled round is not open, and its open findings still block", () => {
    const r = done("r1", { state: "cancelled" });
    const checks = { id: "review", checks: [] };
    expect(codes(input({ phase: checks, rounds: [r] }))).toEqual([]);
    expect(codes(input({ phase: checks, rounds: [r], findings: [findingOf("f1", r)] }))).toEqual([
      "open-finding",
    ]);
  });
  test("a new commit makes the review stale, only with review-clean", () => {
    const r = done("r1");
    expect(codes(input({ rounds: [r], head: "abc2" }))).toEqual(["review-stale"]);
    expect(
      codes(input({ phase: { id: "review", checks: [] }, rounds: [r], head: "abc2" })),
    ).toEqual([]);
    expect(codes(input({ rounds: [r] }))).toEqual([]);
  });
  test("only the latest round of a subject counts for staleness", () => {
    const rounds = [done("r1", { headSha: "old" }), done("r2", { number: 2 })];
    expect(codes(input({ rounds }))).toEqual([]);
  });
  test("persona rounds are checked, unit rounds are not", () => {
    const persona = done("r1", { persona: "sec", headSha: "old" });
    const unit = done("r2", {
      subject: { kind: "unit", unitId: idOf("unit", "api") },
      headSha: "old",
    });
    const whole = done("r3");
    expect(codes(input({ rounds: [whole, persona, unit] }))).toEqual(["review-stale"]);
  });
  test("findings of an earlier iteration still count; missing is per iteration", () => {
    const r = done("r1", { iteration: 1 });
    const f = findingOf("f1", r);
    expect(codes(input({ iteration: 2, rounds: [r], findings: [f] }))).toEqual([
      "open-finding",
      "review-missing",
    ]);
  });
  test("other phase ids are ignored", () => {
    const r = done("r1", { phaseId: "define" });
    expect(
      codes(
        input({ phase: { id: "build", checks: [] }, rounds: [r], findings: [findingOf("f1", r)] }),
      ),
    ).toEqual([]);
  });
});
