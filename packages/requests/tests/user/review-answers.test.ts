import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type RequestId } from "@livespec/contracts";
import { sql } from "kysely";
import type { Request } from "../../src/domain/request.ts";
import { createUserAnswers, type UserAnswers } from "../../src/user/answers.ts";
import {
  P1,
  S1,
  codeOf,
  must,
  openedReview,
  present,
  setupRequests,
  shapingReview,
  withdrawStored,
  type Harness,
} from "../server/test-support.ts";

const SHAPING = idOf("shaping", "s-1");
const NOTES = "Split the cap";

let h: Harness;
let user: UserAnswers;
let review: Request;
beforeEach(async () => {
  h = await setupRequests();
  user = createUserAnswers(h.deps);
  review = await openedReview(h);
});
afterEach(() => h.dispose());

const versionOf = async (id: RequestId) => must(await h.service.get(id)).contentVersion;
const stored = async (id: RequestId) => present(await h.repo().get(id), "request");
const approval = async (id = review.id) => ({
  optionId: "approve",
  contentVersion: await versionOf(id),
});
const changes = async (id = review.id) => ({ notes: NOTES, contentVersion: await versionOf(id) });

/** The refusal of a result, with its details. */
function refusalOf(result: Awaited<ReturnType<UserAnswers["answer"]>>) {
  if (result.ok) throw new Error("expected a refusal");
  return result.error;
}

/** Nothing of the command remains: the review waits in round 1 and nothing was published. */
async function expectUntouched(published: number): Promise<void> {
  expect(await stored(review.id)).toEqual(review);
  expect((await h.repo().rounds(review.id)).map((r) => r.outcome)).toEqual(["open"]);
  expect(h.reviewedShapings.decisions).toEqual([]);
  expect(h.drafts.cleared).toEqual([]);
  expect(await h.inputEffects()).toEqual([]);
  expect(h.bus.published).toHaveLength(published);
}

describe("Shaping review decides its Shaping", () => {
  test("Approval decides both", async () => {
    const done = must(await user.answer(review.id, await approval()));
    expect(h.reviewedShapings.decisions).toEqual([
      { kind: "approve", shapingId: SHAPING, requestId: review.id, notes: "", comments: [] },
    ]);
    expect(done.state).toMatchObject({ stage: "answered", answer: { optionId: "approve" } });
    expect(await stored(review.id)).toEqual(done);
    expect(h.eventTypes()).toEqual(["request.opened", "shaping.approved", "request.answered"]);
    expect(h.drafts.cleared).toEqual([`request:${review.id}`]);
  });

  test("an approval with a reviewed proposal is accepted", async () => {
    const done = must(await user.answer(review.id, { ...(await approval()), proposal: [] }));
    expect(done.state.stage).toBe("answered");
  });

  test("Approval hands on what the user wrote", async () => {
    const comments = [{ target: "proposed/rate-limit", text: "Per route, please" }];
    const proposal = [{ base: "rate-limit", name: "rate-limit" }];
    const written = { notes: "Keep the header", comments };
    const done = must(
      await user.answer(review.id, { ...(await approval()), ...written, proposal }),
    );
    expect(h.reviewedShapings.decisions).toEqual([
      { kind: "approve", shapingId: SHAPING, requestId: review.id, ...written, proposal },
    ]);
    expect(done.state).toMatchObject({ answer: written });
    expect((await stored(review.id)).state).toMatchObject({ answer: written });
  });

  test("Name no longer free", async () => {
    const published = h.bus.published.length;
    h.reviewedShapings.takeName();
    expect(refusalOf(await user.answer(review.id, await approval()))).toEqual({
      code: "stale",
      message: "a name shown for a change is taken",
      details: { reason: "names" },
    });
    await expectUntouched(published);
  });

  test("Refused approval keeps the request open", async () => {
    const published = h.bus.published.length;
    h.reviewedShapings.refuse("amend-not-allowed", "change c-1 cannot be amended", {
      changeId: "c-1",
    });
    expect(refusalOf(await user.answer(review.id, await approval()))).toEqual({
      code: "shaping-refused",
      message: "change c-1 cannot be amended",
      details: { code: "amend-not-allowed", details: { changeId: "c-1" } },
    });
    await expectUntouched(published);
    expect((await user.answer(review.id, await approval())).ok).toBe(true);
  });

  test("Refused creation keeps both codes", async () => {
    h.reviewedShapings.refuse("change-refused", "the changes service refused create:1", {
      step: "create:1",
      code: "invalid-change",
    });
    expect(refusalOf(await user.answer(review.id, await approval())).details).toEqual({
      code: "change-refused",
      details: { step: "create:1", code: "invalid-change" },
    });
  });

  test("a refused Request changes without details keeps the request open", async () => {
    const published = h.bus.published.length;
    h.reviewedShapings.refuse("not-in-review", "the brief is not in review");
    expect(refusalOf(await user.requestChanges(review.id, await changes()))).toEqual({
      code: "shaping-refused",
      message: "the brief is not in review",
      details: { code: "not-in-review" },
    });
    await expectUntouched(published);
  });

  test("Source added before the answer is stale", async () => {
    const [approve, change] = [await approval(), await changes()];
    const published = h.bus.published.length;
    h.reviewedShapings.versions.set(SHAPING, 2);
    expect(await versionOf(review.id)).toBe(approve.contentVersion);
    expect(codeOf(await user.answer(review.id, approve))).toBe("stale");
    expect(codeOf(await user.requestChanges(review.id, change))).toBe("stale");
    await expectUntouched(published);
  });

  test("the version read after a source was added is accepted", async () => {
    h.reviewedShapings.versions.set(SHAPING, 2);
    h.evidence.set({ kind: "shaping", id: SHAPING, version: 1 }, "changed", 2);
    expect((await user.answer(review.id, await approval())).ok).toBe(true);
  });

  test("a Shaping that is gone makes the answer stale", async () => {
    const input = await approval();
    const { reviewedShapings } = h;
    const gone = createUserAnswers({
      ...h.deps,
      reviewedShapings: {
        transact: (work) =>
          reviewedShapings.transact((unit, shaping) =>
            work(unit, { ...shaping, version: async () => undefined }),
          ),
      },
    });
    expect(codeOf(await gone.answer(review.id, input))).toBe("stale");
    expect(reviewedShapings.decisions).toEqual([]);
  });

  test("Failed request write undoes the Shaping", async () => {
    const input = await approval();
    const published = h.bus.published.length;
    await sql`create trigger fail_write before update on request
      begin select raise(abort, 'boom'); end`.execute(h.store.db);
    const { reviewedShapings } = h;
    const approved: unknown[] = [];
    const watched = createUserAnswers({
      ...h.deps,
      reviewedShapings: {
        transact: (work) =>
          reviewedShapings.transact((unit, shaping) =>
            work(unit, {
              ...shaping,
              approve: async (req) => {
                const result = await shaping.approve(req);
                approved.push(...reviewedShapings.decisions);
                return result;
              },
            }),
          ),
      },
    });
    await expect(watched.answer(review.id, input)).rejects.toThrow("boom");
    expect(approved).toHaveLength(1);
    await expectUntouched(published);
  });

  test("Concurrent review answers", async () => {
    const [approve, change] = [await approval(), await changes()];
    const results = await Promise.all([
      user.answer(review.id, approve),
      user.requestChanges(review.id, change),
    ]);
    expect(results.map((r) => (r.ok ? "ok" : r.error.code)).toSorted()).toEqual([
      "ok",
      "request-closed",
    ]);
    expect(h.reviewedShapings.decisions).toHaveLength(1);
  });

  test("a double click on Approve approves once", async () => {
    const input = await approval();
    const results = await Promise.all([
      user.answer(review.id, input),
      user.answer(review.id, input),
    ]);
    expect(results.map((r) => (r.ok ? "ok" : r.error.code)).toSorted()).toEqual([
      "ok",
      "request-closed",
    ]);
    expect(h.reviewedShapings.decisions).toHaveLength(1);
    expect(h.eventTypes().filter((t) => t === "request.answered")).toHaveLength(1);
  });
});

describe("refused before the Shaping is asked", () => {
  test("an invalid answer never reaches the Shaping", async () => {
    const published = h.bus.published.length;
    const { contentVersion } = await approval();
    const codes = [
      codeOf(await user.answer(review.id, { contentVersion })),
      codeOf(await user.answer(review.id, { optionId: "zzz", contentVersion })),
      codeOf(await user.requestChanges(review.id, { notes: " ", contentVersion })),
    ];
    expect(codes).toEqual(["invalid-answer", "unknown-option", "invalid-answer"]);
    await expectUntouched(published);
  });

  test("a closed review never reaches the Shaping", async () => {
    const [approve, change] = [await approval(), await changes()];
    await withdrawStored(h, review.id);
    expect(codeOf(await user.answer(review.id, approve))).toBe("request-closed");
    expect(codeOf(await user.requestChanges(review.id, change))).toBe("request-closed");
    expect(h.reviewedShapings.decisions).toEqual([]);
  });

  test("an unknown request is request-not-found", async () => {
    const gone = idOf("request", "nope");
    expect(codeOf(await user.answer(gone, await approval()))).toBe("request-not-found");
    expect(codeOf(await user.requestChanges(gone, await changes()))).toBe("request-not-found");
    expect(h.reviewedShapings.decisions).toEqual([]);
  });
});

describe("Request changes on a Shaping review", () => {
  test("Request changes closes a Shaping review", async () => {
    const done = must(await user.requestChanges(review.id, await changes()));
    expect(h.reviewedShapings.decisions).toEqual([
      { kind: "request-changes", shapingId: SHAPING, requestId: review.id, note: NOTES },
    ]);
    expect(done.state).toEqual({ stage: "changes-requested", at: h.clock.now() });
    expect(await stored(review.id)).toEqual(done);
    expect(await h.repo().rounds(review.id)).toMatchObject([
      { round: 1, outcome: "changes-requested", notes: NOTES },
    ]);
    expect(h.eventTypes()).toEqual([
      "request.opened",
      "shaping.step-recorded",
      "request.changes-requested",
    ]);
    expect(h.drafts.cleared).toEqual([`request:${review.id}`]);
    expect(await h.service.listWaiting(P1)).toEqual([]);

    const later = {
      answer: codeOf(await user.answer(review.id, await approval())),
      requestChanges: codeOf(await user.requestChanges(review.id, await changes())),
      revise: codeOf(await h.service.revise(review.id, review.content, { application: true })),
      discuss: codeOf(await user.discuss(review.id, "why?")),
      withdraw: codeOf(await h.service.withdraw(review.id, "not needed")),
    };
    expect(later).toEqual({
      answer: "request-closed",
      requestChanges: "request-closed",
      revise: "owned-by-shaping",
      discuss: "request-closed",
      withdraw: "owned-by-shaping",
    });
    expect(h.reviewedShapings.decisions).toHaveLength(1);
  });

  test("Shaping review notes reach the current session", async () => {
    h.mainSessions.setShaping(SHAPING, idOf("session", "sh-1"));
    must(await user.requestChanges(review.id, await changes()));
    h.mainSessions.setShaping(SHAPING, idOf("session", "sh-2"));
    await h.runInputs();
    expect(h.inputs.inputs).toEqual([
      expect.objectContaining({
        sessionId: idOf("session", "sh-2"),
        class: "answer",
        text: `Changes requested: ${NOTES}`,
      }),
    ]);
  });

  test("Shaping review answer carries gate", async () => {
    const other = idOf("shaping", "s-2");
    const approved = await openedReview(
      h,
      { subject: { kind: "shaping", shapingId: other }, key: "shaping:s-2:review:1" },
      { evidence: [{ kind: "shaping", id: other, version: 1 }] },
    );
    h.mainSessions.setShaping(SHAPING, idOf("session", "sh-1"));
    h.mainSessions.setShaping(other, idOf("session", "sh-2"));
    must(await user.requestChanges(review.id, await changes()));
    must(await user.answer(approved.id, await approval(approved.id)));
    await h.runInputs();
    expect(h.inputs.inputs).toEqual([
      expect.objectContaining({
        sessionId: idOf("session", "sh-1"),
        class: "answer",
        trigger: { kind: "gate", id: `request:${review.id}:round:1` },
      }),
    ]);
  });
});

test("a question about a Shaping is answered without deciding the Shaping", async () => {
  const asked = must(
    await h.service.open(
      shapingReview(
        { kind: "question", asker: S1, key: "q" },
        { options: [{ id: "a", label: "A", consequence: "c" }] },
      ),
    ),
  );
  must(await user.answer(asked.id, { optionId: "a", contentVersion: await versionOf(asked.id) }));
  expect(h.reviewedShapings.decisions).toEqual([]);
});
