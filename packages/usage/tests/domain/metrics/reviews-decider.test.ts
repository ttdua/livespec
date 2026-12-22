import { describe, expect, test } from "bun:test";
import { decisionFact, requestFact, reviewFact } from "../../test-support/metrics-fixtures.ts";
import { reviewsAndDecider } from "../../../src/domain/metrics/reviews-decider.ts";

const run = (f: Partial<Parameters<typeof reviewsAndDecider>[0]>) =>
  reviewsAndDecider({ requests: [], reviews: [], decisions: [], ...f });

describe("reviewsAndDecider", () => {
  test("stuck count", () => {
    const requests = [
      requestFact({ kind: "stuck" }),
      requestFact({ kind: "stuck" }),
      requestFact({ kind: "question" }),
    ];
    expect(run({ requests }).stuckCount).toBe(2);
  });

  test("findings per review and per persona", () => {
    const reviews = [
      reviewFact({ findings: 4, persona: "sec" }),
      reviewFact({ findings: 0, persona: "sec" }),
      reviewFact({ findings: 2 }),
    ];
    const m = run({ reviews });
    expect(m.findingsPerReview).toBe(2);
    expect(m.findingsPerPersona).toEqual([
      { persona: "sec", findingsPerReview: 2 },
      { persona: null, findingsPerReview: 2 },
    ]);
  });

  test("no reviews → no mean", () => {
    expect(run({}).findingsPerReview).toBeUndefined();
  });

  test("decider fallbacks and failures", () => {
    const decisions = [
      decisionFact({ entry: "jev" }),
      decisionFact({ entry: "jev" }),
      decisionFact({ entry: "rules", failedEntries: ["jev"] }),
    ];
    expect(run({ decisions }).decider).toEqual([
      {
        decision: "session",
        answersByEntry: { jev: 2 },
        fallbacks: 1,
        failuresByEntry: { jev: 1 },
      },
    ]);
  });
});
