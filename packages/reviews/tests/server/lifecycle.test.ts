import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type FindingId } from "@livespec/contracts";
import type { DecisionAnswer } from "../../src/server/ports.ts";
import { CHANGE, PROJECT } from "../testing/builders.ts";
import { attachReviewsLifecycle } from "../../src/server/lifecycle.ts";
import {
  changeFact,
  decisionInput,
  findingItem,
  must,
  setupReviews,
  type Harness,
} from "./test-support.ts";

let h: Harness;
let detach: () => void;
beforeEach(async () => {
  h = await setupReviews();
  detach = attachReviewsLifecycle(h.deps);
});
afterEach(() => {
  detach();
  return h.dispose();
});

const UNIT = idOf("unit", "api");
const REASON = "outside the rate-limit scope";

async function stored(id: FindingId) {
  const f = await h.repo().getFinding(id);
  if (f === undefined) throw new Error(`finding ${id} is not stored`);
  return f;
}

/** Submits one finding and opens its decision. */
async function decided() {
  const round = must(await h.open());
  const added = must(await h.service.submitFindings(round.id, [findingItem()]));
  const f1 = added.accepted[0]?.id;
  if (f1 === undefined) throw new Error("no finding");
  const decision = must(await h.service.requestFindingDecision(f1, decisionInput()));
  return { f1, requestId: decision.requestId };
}

async function answer(requestId: ReturnType<typeof idOf<"request">>, a: DecisionAnswer) {
  h.decisions.setAnswer(requestId, a);
  await h.publishRequest(a === "withdrawn" ? "request.withdrawn" : "request.answered", requestId);
}

const codes = (r: { refused: { code: string }[] }) => r.refused.map((x) => x.code);

describe("applying a finding decision", () => {
  test("New change from the user's choice", async () => {
    const { f1, requestId } = await decided();
    await answer(requestId, { option: "new-change", notes: "after v1" });
    expect((await stored(f1)).disposition).toBeUndefined();
    const effects = await h.effects();
    expect(effects.map((e) => [e.kind, e.idempotency_key, JSON.parse(e.payload)])).toEqual([
      ["reviews.follow-up", `finding:${f1}`, { findingId: f1 }],
    ]);
    expect(await h.dispatcher.runDue()).toBe(1);
    expect(h.followUp.changes).toEqual([
      {
        id: idOf("change", "follow-1"),
        projectId: PROJECT,
        name: "limit-later",
        priority: "normal",
        dependsOn: CHANGE,
        summary: `Missing guard\n\n${REASON}\n\nUser notes: after v1`,
        references: [`ref:finding/${f1}@1`],
        key: `finding:${f1}`,
      },
    ]);
    const f = await stored(f1);
    expect(f.disposition).toMatchObject({
      kind: "new-change",
      changeId: idOf("change", "follow-1"),
      by: "user",
      reason: `${REASON}\n\nUser notes: after v1`,
    });
    expect(f.choice).toBe("new-change");
  });

  test("the follow-up of a closed origin change is followUpOf", async () => {
    const { f1, requestId } = await decided();
    await answer(requestId, { option: "new-change" });
    h.changes.set(changeFact({ stage: "closed", closeOutcome: "merged" }));
    await h.dispatcher.runDue();
    const created = h.followUp.changes[0];
    expect(created?.followUpOf).toBe(CHANGE);
    expect(created && "dependsOn" in created).toBe(false);
    expect((await stored(f1)).disposition?.kind).toBe("new-change");
  });

  test("Skip is a deliberate full skip", async () => {
    const { f1, requestId } = await decided();
    await answer(requestId, { option: "skip", notes: "accepted risk for v1" });
    const f = await stored(f1);
    expect(f.disposition).toMatchObject({
      kind: "rejected",
      by: "user",
      reason: `${REASON}\n\nUser notes: accepted risk for v1`,
    });
    expect(await h.effects()).toEqual([]);
    expect(h.followUp.changes).toEqual([]);
    expect(h.followUp.shapings).toEqual([]);
  });

  test("Fix here keeps the finding open", async () => {
    h.unitFiles.set(CHANGE, [{ unitId: UNIT, files: ["src/a.ts"] }]);
    const { f1, requestId } = await decided();
    await answer(requestId, { option: "fix-here" });
    const f = await stored(f1);
    expect(f.disposition).toBeUndefined();
    expect(f.choice).toBe("fix-here");
    expect(f.route).toEqual({ kind: "reopen-unit", unitId: UNIT });
    expect(f.decisions.some((d) => d.state === "pending")).toBe(false);
    expect(await h.effects()).toEqual([]);
  });

  test("Fix here outside every unit file stays fix-here", async () => {
    const { f1, requestId } = await decided();
    await answer(requestId, { option: "fix-here" });
    expect((await stored(f1)).route).toEqual({ kind: "fix-here" });
  });

  test("Withdrawal leaves the finding open", async () => {
    const { f1, requestId } = await decided();
    await answer(requestId, "withdrawn");
    const f = await stored(f1);
    expect(f.disposition).toBeUndefined();
    expect(f.decisions.map((d) => d.state)).toEqual(["withdrawn"]);
    const next = must(await h.service.requestFindingDecision(f1, decisionInput()));
    expect(next.n).toBe(2);
  });

  test("Answered decision guards the finding until recorded", async () => {
    const { f1, requestId } = await decided();
    await answer(requestId, { option: "shaping" });
    const reject = { findingId: f1, kind: "rejected", reason: "x" };
    expect(codes(must(await h.service.closeFindings(CHANGE, [reject])))).toEqual([
      "decision-pending",
    ]);
    expect(codeOf(await h.service.requestFindingDecision(f1, decisionInput()))).toBe(
      "decision-pending",
    );
    await h.dispatcher.runDue();
    expect(h.followUp.shapings).toEqual([
      {
        id: idOf("shaping", "follow-1"),
        projectId: PROJECT,
        title: "Limit later",
        ref: `ref:finding/${f1}@1`,
        content: expect.stringContaining("Missing guard"),
        key: `finding:${f1}`,
      },
    ]);
    expect((await stored(f1)).disposition).toMatchObject({
      kind: "needs-shaping",
      shapingId: idOf("shaping", "follow-1"),
    });
  });

  test("an answer on an already closed finding is recorded and nothing else", async () => {
    const { f1, requestId } = await decided();
    h.fixEvidence.setCommitVerified(CHANGE, "c2", true);
    const fixed = { findingId: f1, kind: "fixed", evidence: { commit: "c2" } };
    must(await h.service.closeFindings(CHANGE, [fixed]));
    h.decisions.setAnswer(requestId, { option: "new-change" });
    await h.publishRequest("request.answered", requestId);
    const f = await stored(f1);
    expect(f.decisions[0]?.state).toEqual({ answered: "new-change" });
    expect(f.disposition?.kind).toBe("fixed");
    expect(await h.effects()).toEqual([]);
  });

  test("events of other requests change nothing", async () => {
    const { f1 } = await decided();
    const before = await stored(f1);
    const other = idOf("request", "other");
    h.decisions.setAnswer(other, { option: "skip", notes: "n" });
    await h.publishRequest("request.answered", other);
    await h.publishRequest("request.withdrawn", other);
    expect(await stored(f1)).toEqual(before);
  });

  test("detaching stops the subscription", async () => {
    detach();
    const { f1, requestId } = await decided();
    await answer(requestId, { option: "skip", notes: "n" });
    expect((await stored(f1)).disposition).toBeUndefined();
    detach = () => {};
  });
});

describe("resumeDecisions", () => {
  test("Crash before recording is recovered", async () => {
    detach();
    detach = () => {};
    const { f1, requestId } = await decided();
    h.decisions.setAnswer(requestId, { option: "new-change" });
    must(
      await h.followUp.createChange({
        projectId: PROJECT,
        name: "limit-later",
        priority: "normal",
        dependsOn: CHANGE,
        summary: "s",
        references: [],
        key: `finding:${f1}`,
      }),
    );
    expect(await h.service.resumeDecisions()).toBe(1);
    expect(await h.service.resumeDecisions()).toBe(0);
    expect(await h.dispatcher.runDue()).toBe(1);
    const [effect] = await h.effects();
    if (effect === undefined) throw new Error("no effect");
    await h.handlers["reviews.follow-up"]({
      id: effect.id,
      kind: effect.kind,
      idempotencyKey: effect.idempotency_key,
      payload: JSON.parse(effect.payload),
    });
    expect(await h.service.resumeDecisions()).toBe(0);
    expect(h.followUp.changes).toHaveLength(1);
    expect((await stored(f1)).disposition).toMatchObject({
      kind: "new-change",
      changeId: h.followUp.changes[0]?.id,
    });
  });

  test("a pending decision with no answer stays pending", async () => {
    const { f1 } = await decided();
    expect(await h.service.resumeDecisions()).toBe(0);
    expect((await stored(f1)).decisions[0]?.state).toBe("pending");
  });
});

const codeOf = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "ok" : r.error?.code);

describe("a failed answer", () => {
  test("A failed answer is applied without a restart", async () => {
    const { f1, requestId } = await decided();
    h.decisions.setAnswer(requestId, { option: "skip", notes: "accepted risk" });
    const real = h.decisions.answered.bind(h.decisions);
    let failures = 4;
    h.decisions.answered = async (ids) => {
      if (failures > 0 && ids.includes(requestId)) {
        failures -= 1;
        throw new Error("requests unavailable");
      }
      return real(ids);
    };
    await h.publishRequest("request.answered", requestId).catch(() => {});
    expect((await stored(f1)).disposition).toBeUndefined();
    expect(
      h.logger.logs.some((l) => l.level === "warn" && JSON.stringify(l.fields).includes(f1)),
    ).toBe(true);
    await h.dispatcher.runDue();
    expect((await stored(f1)).disposition).toMatchObject({
      kind: "rejected",
      reason: expect.stringContaining("accepted risk"),
    });
  });

  test("A failing finding lookup is retried, warned and resumed", async () => {
    const { f1, requestId } = await decided();
    h.decisions.setAnswer(requestId, { option: "skip", notes: "accepted risk" });
    let failures = 4;
    const real = h.deps.repos;
    detach();
    detach = attachReviewsLifecycle({
      ...h.deps,
      repos: (executor) => {
        const repo = real(executor);
        return {
          ...repo,
          findingByDecisionRequest: async (id) => {
            if (failures > 0) {
              failures -= 1;
              throw new Error("store unavailable");
            }
            return repo.findingByDecisionRequest(id);
          },
        };
      },
    });
    await h.publishRequest("request.answered", requestId).catch(() => {});
    expect((await stored(f1)).disposition).toBeUndefined();
    expect(
      h.logger.logs.some((l) => l.level === "warn" && JSON.stringify(l.fields).includes(requestId)),
    ).toBe(true);
    expect((await h.effects()).map((e) => e.kind)).toEqual(["reviews.resume"]);
    await h.dispatcher.runDue();
    expect((await stored(f1)).disposition).toMatchObject({ kind: "rejected" });
  });
});
