import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type FindingId } from "@livespec/contracts";
import { CHANGE } from "../testing/builders.ts";
import type { DecisionAnswer } from "../../src/server/ports.ts";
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

const C12 = idOf("change", "follow-1");
const S12 = idOf("session", "s-12");

async function stored(id: FindingId) {
  const f = await h.repo().getFinding(id);
  if (f === undefined) throw new Error(`finding ${id} is not stored`);
  return f;
}

async function answered(a: DecisionAnswer) {
  const round = must(await h.open());
  const added = must(await h.service.submitFindings(round.id, [findingItem()]));
  const f1 = added.accepted[0]?.id;
  if (f1 === undefined) throw new Error("no finding");
  const { requestId } = must(await h.service.requestFindingDecision(f1, decisionInput()));
  h.decisions.setAnswer(requestId, a);
  await h.publishRequest("request.answered", requestId);
  return { f1, requestId };
}

const effectStates = async () => (await h.effects()).map((e) => e.state);

describe("reviews.follow-up effect", () => {
  test("Effect on a closed finding creates nothing", async () => {
    const { f1 } = await answered({ option: "new-change" });
    h.fixEvidence.setCommitVerified(CHANGE, "c2", true);
    const fixed = { findingId: f1, kind: "fixed", evidence: { commit: "c2" } };
    expect(must(await h.service.closeFindings(CHANGE, [fixed])).refused).toEqual([]);
    expect(await h.dispatcher.runDue()).toBe(1);
    expect(h.followUp.changes).toEqual([]);
    expect((await stored(f1)).disposition?.kind).toBe("fixed");
    expect(await effectStates()).toEqual(["done"]);
  });

  test("A failed creation is retried", async () => {
    const { f1 } = await answered({ option: "shaping" });
    h.followUp.setFailure("unavailable");
    expect(await h.dispatcher.runDue()).toBe(1);
    expect((await stored(f1)).disposition).toBeUndefined();
    expect(await effectStates()).toEqual(["pending"]);
    h.followUp.setFailure(undefined);
    h.clock.advance(60_000);
    expect(await h.dispatcher.runDue()).toBe(1);
    expect((await stored(f1)).disposition?.kind).toBe("needs-shaping");
    expect(h.followUp.shapings).toHaveLength(1);
    expect(await effectStates()).toEqual(["done"]);
  });

  test("Target started before the disposition is recorded", async () => {
    h.changes.set(changeFact({ id: C12, name: "limit-later", mainSession: S12 }));
    h.handoff.setContextDelivered(C12, true);
    const { f1 } = await answered({ option: "new-change", notes: "after v1" });
    await h.dispatcher.runDue();
    expect((await stored(f1)).disposition?.kind).toBe("new-change");
    expect(h.handoff.enqueued).toEqual([
      expect.objectContaining({ sessionId: S12, key: `finding:${f1}:handoff` }),
    ]);
    expect(h.handoff.enqueued[0]?.text).toContain("Missing guard");
  });

  test("no handoff while the target's context Input is not delivered", async () => {
    h.changes.set(changeFact({ id: C12, stage: "not-started", mainSession: S12 }));
    const { f1 } = await answered({ option: "new-change" });
    await h.dispatcher.runDue();
    expect((await stored(f1)).disposition?.kind).toBe("new-change");
    expect(h.handoff.enqueued).toEqual([]);
  });

  test("a fixed between creation and recording keeps the change and records nothing", async () => {
    const { f1 } = await answered({ option: "new-change" });
    const create = h.followUp.createChange.bind(h.followUp);
    h.fixEvidence.setCommitVerified(CHANGE, "c2", true);
    h.followUp.createChange = async (req) => {
      const created = await create(req);
      const fixed = { findingId: f1, kind: "fixed", evidence: { commit: "c2" } };
      must(await h.service.closeFindings(CHANGE, [fixed]));
      return created;
    };
    await h.dispatcher.runDue();
    expect(h.followUp.changes).toHaveLength(1);
    expect((await stored(f1)).disposition?.kind).toBe("fixed");
    expect(await effectStates()).toEqual(["done"]);
  });

  test("a malformed payload throws so the dispatcher records the failure", async () => {
    const run = h.handlers["reviews.follow-up"];
    const effect = { id: 1, kind: "reviews.follow-up", idempotencyKey: "k" };
    await expect(run({ ...effect, payload: { findingId: 3 } })).rejects.toThrow("malformed");
  });

  test("an unknown finding creates nothing", async () => {
    const run = h.handlers["reviews.follow-up"];
    const effect = { id: 1, kind: "reviews.follow-up", idempotencyKey: "k" };
    await run({ ...effect, payload: { findingId: "nope" } });
    expect(h.followUp.changes).toEqual([]);
  });
});
