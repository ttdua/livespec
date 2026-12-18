import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type DomainError, type Result } from "@livespec/contracts";
import { CHANGE } from "../testing/builders.ts";
import { changeFact, findingItem, must, setupReviews, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupReviews();
});
afterEach(() => h.dispose());

const api = idOf("unit", "api");

async function cleanRound(persona?: string) {
  const round = must(await h.open(persona === undefined ? {} : { persona }));
  must(await h.service.completeReview(round.id));
  return round;
}

const refusal = <T>(r: Result<T, DomainError<string>>) => (r.ok ? undefined : r.error);
const requestOf = <T>(r: Result<T, DomainError<string>>) => refusal(r)?.details?.["requestId"];

function lastStuck() {
  const raised = h.reviewRequests.stuck.at(-1);
  if (raised === undefined) throw new Error("no Stuck request");
  return raised.id;
}

describe("openRound", () => {
  test("Round pinned to the head", async () => {
    const round = must(await h.open());
    expect(round).toMatchObject({
      number: 1,
      state: "open",
      headSha: "abc1",
      phaseId: "review",
      phaseKind: "review",
      iteration: 1,
      subject: { kind: "change" },
      advisory: false,
    });
    expect(await h.repo().getRound(round.id)).toEqual(round);
    expect(h.tracer.spans.find((s) => s.name === "reviews.openRound")?.attributes).toMatchObject({
      "change.id": CHANGE,
    });
    expect(h.versions()).toEqual([1]);
  });

  test("Personas are separate subjects", async () => {
    const plain = must(await h.open());
    const security = must(await h.open({ persona: "security", advisory: true }));
    expect([plain.number, security.number]).toEqual([1, 1]);
    expect(security).toMatchObject({ persona: "security", advisory: true });
  });

  test("Closed change cannot be reviewed", async () => {
    h.changes.set(changeFact({ stage: "closed", closeOutcome: "merged" }));
    expect(refusal(await h.open())?.code).toBe("change-not-active");
    h.changes.set(changeFact({ stage: "not-started" }));
    expect(refusal(await h.open())?.code).toBe("change-not-active");
    expect(await h.repo().roundsOfChange(CHANGE)).toEqual([]);
    expect(h.versions()).toEqual([]);
  });

  test("Invalid subject is refused", async () => {
    h.unitFiles.set(CHANGE, [{ unitId: api, files: ["src/api.ts"] }]);
    expect(refusal(await h.open({ reviewerSession: "" }))?.code).toBe("invalid-round");
    expect(refusal(await h.open({ subject: { kind: "nope" } }))?.code).toBe("invalid-round");
    const zz = { subject: { kind: "unit", unitId: "zz" } };
    expect(refusal(await h.open(zz))?.code).toBe("unknown-unit");
    expect(await h.repo().roundsOfChange(CHANGE)).toEqual([]);
    const unit = must(await h.open({ subject: { kind: "unit", unitId: "api" } }));
    expect(unit.subject).toEqual({ kind: "unit", unitId: api });
  });

  test("Rounds count across iterations", async () => {
    await cleanRound();
    h.changes.set(
      changeFact({ phase: { id: "review", kind: "review", iteration: 2, checks: [] } }),
    );
    const second = must(await h.open());
    expect(second).toMatchObject({ number: 2, iteration: 2 });
  });

  test("an open round or its open findings block the next one", async () => {
    const round = must(await h.open());
    expect(refusal(await h.open())?.code).toBe("round-open");
    const added = must(await h.service.submitFindings(round.id, [findingItem()]));
    must(await h.service.completeReview(round.id));
    const blocked = refusal(await h.open());
    expect(blocked?.code).toBe("previous-round-open-findings");
    expect(blocked?.details).toEqual({ findingIds: [added.accepted[0]?.id] });
  });
});

describe("review-round cap", () => {
  async function threeRounds() {
    for (let n = 0; n < 3; n++) await cleanRound();
  }

  test("Fourth round raises Stuck", async () => {
    await threeRounds();
    const first = refusal(await h.open());
    expect(first?.code).toBe("review-rounds-exhausted");
    const requestId = lastStuck();
    expect(first?.details).toEqual({ requestId });
    expect(h.reviewRequests.stuck).toEqual([
      expect.objectContaining({
        changeId: CHANGE,
        subject: `${CHANGE}/review/-/-`,
        rounds: 3,
        key: `${CHANGE}/review/-/-:3:1`,
      }),
    ]);
    expect(await h.repo().roundsOfChange(CHANGE)).toHaveLength(3);
    expect(requestOf(await h.open())).toBe(requestId);
    expect(h.reviewRequests.stuck).toHaveLength(1);
  });

  test("a failing Stuck raise fails the call and the next open converges on one request", async () => {
    await threeRounds();
    const real = h.reviewRequests.raiseStuck.bind(h.reviewRequests);
    let failing = true;
    h.reviewRequests.raiseStuck = async (req) => {
      const id = await real(req);
      if (failing) throw new Error("requests unavailable");
      return id;
    };
    await expect(h.open()).rejects.toThrow("requests unavailable");
    failing = false;
    const again = refusal(await h.open());
    expect(again?.code).toBe("review-rounds-exhausted");
    expect(again?.details).toEqual({ requestId: lastStuck() });
    expect(h.reviewRequests.stuck).toHaveLength(1);
    expect(requestOf(await h.open())).toBe(lastStuck());
  });

  test("Continue restarts the budget", async () => {
    await threeRounds();
    await h.open();
    const requestId = lastStuck();
    h.reviewRequests.setAnswer(requestId, "continue");
    const fourth = must(await h.open());
    expect(fourth.number).toBe(4);
    must(await h.service.completeReview(fourth.id));
    expect(must(await h.open()).number).toBe(5);
  });

  test("Another answer keeps the cap", async () => {
    await threeRounds();
    await h.open();
    const requestId = lastStuck();
    h.reviewRequests.setAnswer(requestId, "not-continue");
    const again = refusal(await h.open());
    expect(again?.code).toBe("review-rounds-exhausted");
    expect(again?.details).toEqual({ requestId: lastStuck() });
    expect(lastStuck()).not.toBe(requestId);
    expect(h.reviewRequests.stuck.map((s) => s.key)).toEqual([
      `${CHANGE}/review/-/-:3:1`,
      `${CHANGE}/review/-/-:3:2`,
    ]);
  });

  test("the cap comes from ReviewLimits", async () => {
    h.limits.setReviewRounds(CHANGE, 1);
    await cleanRound();
    expect(refusal(await h.open())?.code).toBe("review-rounds-exhausted");
  });
});
