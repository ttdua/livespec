import { describe, expect, test } from "bun:test";
import { merged } from "../testing/evidence.ts";
import { receiptOf, unitOf, verifyRun } from "../testing/builders.ts";
import {
  deriveStatus,
  deriveStatuses,
  mergeShaOf,
  nextRound,
  type StatusFacts,
} from "../../src/domain/status.ts";

const f = (patch: Partial<StatusFacts> = {}): StatusFacts => ({
  locked: true,
  depsDone: true,
  budget: 5,
  ...patch,
});
const unit = unitOf("form");
const red = (seq: number) =>
  receiptOf(unit, { seq, kind: "finish", outcome: "red", round: seq, run: verifyRun("red") });
const green = (seq: number, extra = {}) => merged(unit, seq, extra);

describe("deriveStatus", () => {
  test("Done needs a merged green receipt", () => {
    expect(deriveStatus(unit, [red(1)], f()).status).toBe("ready");
    expect(deriveStatus(unit, [green(1)], f()).status).toBe("done");
    expect(
      deriveStatus(unit, [receiptOf(unit, { seq: 1, kind: "finish", outcome: "green" })], f())
        .status,
    ).toBe("ready");
  });
  test("a skipped merge makes the unit done", () => {
    const r = green(1, { merge: { sha: "head", skipped: true } });
    expect(deriveStatus(unit, [r], f()).status).toBe("done");
    expect(mergeShaOf(unit, [r])).toBe("head");
  });
  test("Open finding of any severity keeps a unit from done", () => {
    const v = deriveStatus(unit, [green(1)], f({ review: { latestClean: true, openFindings: 1 } }));
    expect(v).toMatchObject({ status: "reopened", reasons: ["open-findings"] });
  });
  test("an unclean latest round reopens; none ran is clean", () => {
    const v = deriveStatus(
      unit,
      [green(1)],
      f({ review: { latestClean: false, openFindings: 0 } }),
    );
    expect(v).toMatchObject({ status: "reopened", reasons: ["review-not-clean"] });
    expect(
      deriveStatus(unit, [green(1)], f({ review: { latestClean: undefined, openFindings: 0 } }))
        .status,
    ).toBe("done");
  });
  test("Reopened unit being fixed is running, then reopened after a red finish", () => {
    const open = f({ review: { latestClean: true, openFindings: 1 } });
    const start = receiptOf(unit, { seq: 2, kind: "start" });
    expect(deriveStatus(unit, [green(1), start], open).status).toBe("running");
    expect(deriveStatus(unit, [green(1), start, red(3)], open).status).toBe("reopened");
  });
  test("Finding closed while its fix runs keeps the unit running", () => {
    const start = receiptOf(unit, { seq: 2, kind: "start" });
    const closed = f({ review: { latestClean: true, openFindings: 0 } });
    expect(deriveStatus(unit, [green(1), start], closed).status).toBe("running");
    expect(deriveStatus(unit, [green(1), start, green(3)], closed).status).toBe("done");
  });
  test("a start for another contract does not keep the unit from done", () => {
    const start = receiptOf(unit, { seq: 2, kind: "start", digest: "other" });
    expect(deriveStatus(unit, [green(1), start], f()).status).toBe("done");
  });
  test("Green last round is done, not stuck", () => {
    expect(deriveStatus(unit, [...[1, 2, 3, 4].map(red), green(5)], f()).status).toBe("done");
  });
  test("stuck after 5 finishes with budget 5", () => {
    const rs = [1, 2, 3, 4, 5].map(red);
    expect(deriveStatus(unit, rs, f())).toMatchObject({
      status: "stuck",
      reasons: ["budget-used"],
      round: 5,
      budget: 5,
    });
    expect(deriveStatus(unit, rs.slice(0, 4), f()).status).toBe("ready");
  });
  test("budget restart via budgetFrom gives round 1", () => {
    const restarted = { ...unit, budgetFrom: 5 };
    const rs = [1, 2, 3, 4, 5].map(red);
    expect(nextRound(restarted, rs)).toBe(1);
    expect(deriveStatus(restarted, rs, f()).status).toBe("ready");
  });
  test("a receipt for an old digest does not make the unit done", () => {
    const old = { ...green(1), digest: "old" };
    expect(deriveStatus(unit, [old], f()).status).toBe("ready");
    const oldStart = receiptOf(unit, { seq: 1, digest: "old" });
    expect(deriveStatus(unit, [oldStart], f()).status).toBe("ready");
  });
  test("blocked with plan-not-locked and dependency-not-done", () => {
    expect(deriveStatus(unit, [], f({ locked: false, depsDone: false }))).toMatchObject({
      status: "blocked",
      reasons: ["plan-not-locked", "dependency-not-done"],
    });
  });
});

describe("deriveStatuses", () => {
  test("a unit is blocked until every dependency is done", () => {
    const api = unitOf("api");
    const form = unitOf("form", { contract: { ...unit.contract, depends: ["api"] } });
    const facts = { locked: true, budget: 5, reviews: new Map() };
    const before = deriveStatuses([form, api], [], facts);
    expect(before.get(form.id)).toMatchObject({
      status: "blocked",
      reasons: ["dependency-not-done"],
    });
    expect(before.get(api.id)?.status).toBe("ready");
    const after = deriveStatuses([form, api], [merged(api, 1)], facts);
    expect(after.get(api.id)?.status).toBe("done");
    expect(after.get(form.id)?.status).toBe("ready");
  });
});
