import { describe, expect, test } from "bun:test";
import { idOf, type ReviewId, type SessionId } from "@livespec/contracts";
import type { LoopVerdict } from "../../src/domain/facts.ts";
import { CHANGE, UNIT, loopFinding } from "../testing/builders.ts";
import {
  F1,
  F2,
  IN_REVIEW,
  dispatchReviewer,
  dispatchVerifier,
  endTurnOf,
  inReview,
  patchFinding,
  remindersOf,
  reviewState,
  subagents,
  withFindings,
} from "./review-support.ts";
import { must, type Loop } from "./test-support.ts";

async function reviewer() {
  const h = await inReview();
  return { h, ...must(await dispatchReviewer(h)) };
}

async function verifier() {
  const h = await withFindings();
  return { h, ...must(await dispatchVerifier(h, [F1, F2])) };
}

async function complete(h: Loop, roundId: ReviewId) {
  h.reviews.update(roundId, {
    state: "completed",
    findings: [loopFinding(), loopFinding({ id: F2 })],
  });
  await h.publish("review.finished", { changeId: CHANGE });
}

const verdictOf = (sessionId: SessionId, verdict: LoopVerdict = "confirmed") => ({
  verdicts: [{ sessionId, verdict }],
});

/** Runs `arrive` once, after the pool has found the session quiet and before it answers. */
function whileAskedForQuiet(h: Loop, arrive: () => unknown) {
  const isQuiet = h.sessions.isQuiet.bind(h.sessions);
  h.sessions.isQuiet = async (s) => {
    const quiet = await isQuiet(s);
    h.sessions.isQuiet = isQuiet;
    await arrive();
    return quiet;
  };
}

const changed = (h: Loop) => h.publish("reviews.changed", { changeId: CHANGE, version: 1 });

/** The outbox closes the session and hands the main agent its messages. */
async function delivered(h: Loop, sessionId: SessionId) {
  const inputs = await h.mainInputs();
  await h.idle();
  return {
    session: h.sessions.stateOf(sessionId),
    main: inputs.map((i) => [i.class, i.text] as const),
  };
}

describe("End of a review dispatch", () => {
  test("Review completed", async () => {
    const { h, sessionId, roundId } = await reviewer();
    await complete(h, roundId);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["signal", "Review round 1 is completed with 2 findings."]],
    });
    await h.dispose();
  });

  test("Reviewer dies", async () => {
    const { h, sessionId } = await reviewer();
    h.sessions.die(sessionId);
    await h.idle();
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "session-lost",
    });
    expect((await h.reviews.ofChange(CHANGE))[0]?.state).toBe("cancelled");
    expect((await delivered(h, sessionId)).main).toEqual([
      ["signal", "Review round 1 was cancelled: session-lost."],
    ]);
    must(await dispatchReviewer(h));
    expect((await h.reviews.ofChange(CHANGE)).at(-1)).toMatchObject({ number: 2, state: "open" });
    await h.dispose();
  });

  test("a successor of a dead reviewer keeps the dispatch", async () => {
    const { h, sessionId } = await reviewer();
    const next = await h.succeed(sessionId);
    await h.publish("session.ended", { sessionId, reason: "exited" });
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "running" });
    await endTurnOf(h, next);
    expect(remindersOf(h, next)).toHaveLength(1);
    expect(await reviewState(h, sessionId)).toEqual({ kind: "running", reminded: true });
    await h.dispose();
  });

  test("Verdicts given", async () => {
    const { h, sessionId } = await verifier();
    patchFinding(h, F1, verdictOf(sessionId));
    await changed(h);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "running" });
    patchFinding(h, F2, verdictOf(sessionId, "refuted"));
    await changed(h);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["signal", "Verification is done: f-1 confirmed, f-2 refuted."]],
    });
    await h.dispose();
  });

  test("Finding closed before its verdict", async () => {
    const { h, sessionId } = await verifier();
    patchFinding(h, F1, verdictOf(sessionId));
    patchFinding(h, F2, { open: false });
    await changed(h);
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["signal", "Verification is done: f-1 confirmed, f-2 closed without a verdict."]],
    });
    await h.dispose();
  });

  test("a verdict of a successor of the verifier counts", async () => {
    const { h, sessionId } = await verifier();
    const next = await h.succeed(sessionId);
    patchFinding(h, F1, verdictOf(sessionId));
    patchFinding(h, F2, verdictOf(next));
    await changed(h);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    await h.dispose();
  });

  test("a verdict of another session does not count", async () => {
    const { h, sessionId } = await verifier();
    patchFinding(h, F1, verdictOf(idOf("session", "s-other")));
    patchFinding(h, F2, verdictOf(sessionId));
    await changed(h);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "running" });
    await h.dispose();
  });

  test("Finding could not be checked", async () => {
    const h = await withFindings();
    const { sessionId } = must(await dispatchVerifier(h, [F1]));
    patchFinding(h, F1, verdictOf(sessionId, "unclear"));
    await changed(h);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    expect((await delivered(h, sessionId)).main).toEqual([
      ["signal", "Verification is done: f-1 unclear."],
    ]);
    await h.dispose();
  });

  test("Reviewer goes silent", async () => {
    const { h, sessionId } = await reviewer();
    await endTurnOf(h, sessionId);
    expect(remindersOf(h, sessionId).map((i) => [i.class, i.key])).toEqual([
      ["instruction", `fix-loop:remind:review:${sessionId}`],
    ]);
    expect(await reviewState(h, sessionId)).toEqual({ kind: "running", reminded: true });
    await endTurnOf(h, sessionId);
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "no-report",
    });
    expect((await h.reviews.ofChange(CHANGE))[0]?.state).toBe("cancelled");
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["signal", "Review round 1 was cancelled: no-report."]],
    });
    await h.dispose();
  });

  test("a silent verifier is reminded once and then cancelled", async () => {
    const { h, sessionId } = await verifier();
    await endTurnOf(h, sessionId);
    await endTurnOf(h, sessionId);
    expect(remindersOf(h, sessionId)).toHaveLength(1);
    expect((await delivered(h, sessionId)).main).toEqual([
      ["signal", "Verification was cancelled: no-report."],
    ]);
    await h.dispose();
  });

  test("a round cancelled by someone else cancels the dispatch", async () => {
    const { h, sessionId, roundId } = await reviewer();
    h.reviews.update(roundId, { state: "cancelled" });
    await changed(h);
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "round-cancelled",
    });
    await h.dispose();
  });

  test("a review completed while the pool is asked for quiet ends without a reminder", async () => {
    const { h, sessionId, roundId } = await reviewer();
    const isQuiet = h.sessions.isQuiet.bind(h.sessions);
    h.sessions.isQuiet = async (s) => {
      const quiet = await isQuiet(s);
      h.reviews.update(roundId, { state: "completed" });
      return quiet;
    };
    await endTurnOf(h, sessionId);
    expect(remindersOf(h, sessionId)).toEqual([]);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    await h.dispose();
  });

  test.each([1, 2])(
    "a round cancelled by someone else while turn %d is checked for quiet is not reminded",
    async (turns) => {
      const { h, sessionId, roundId } = await reviewer();
      for (let turn = 1; turn < turns; turn++) await endTurnOf(h, sessionId);
      whileAskedForQuiet(h, () => h.reviews.update(roundId, { state: "cancelled" }));
      await endTurnOf(h, sessionId);
      expect(remindersOf(h, sessionId)).toHaveLength(turns - 1);
      expect(await reviewState(h, sessionId)).toMatchObject({ reason: "round-cancelled" });
      await h.dispose();
    },
  );

  test.each([1, 2])(
    "a session closed while turn %d is checked for quiet stops with a notice only",
    async (turns) => {
      const { h, sessionId } = await reviewer();
      for (let turn = 1; turn < turns; turn++) await endTurnOf(h, sessionId);
      whileAskedForQuiet(h, () => h.sessions.close(sessionId));
      await endTurnOf(h, sessionId);
      expect(remindersOf(h, sessionId)).toHaveLength(turns - 1);
      expect((await delivered(h, sessionId)).main).toEqual([
        ["notice", "Review round 1 was stopped: session-closed."],
      ]);
      await h.dispose();
    },
  );

  test.each([1, 2])(
    "a session that fails while turn %d is checked for quiet is session-lost",
    async (turns) => {
      const { h, sessionId } = await reviewer();
      for (let turn = 1; turn < turns; turn++) await endTurnOf(h, sessionId);
      whileAskedForQuiet(h, () => h.sessions.die(sessionId));
      await endTurnOf(h, sessionId);
      expect(remindersOf(h, sessionId)).toHaveLength(turns - 1);
      expect(await reviewState(h, sessionId)).toMatchObject({ reason: "session-lost" });
      await h.dispose();
    },
  );

  test("a successor stored while the pool is asked for quiet is the one reminded", async () => {
    const { h, sessionId } = await reviewer();
    let next = sessionId;
    whileAskedForQuiet(h, async () => {
      next = await h.succeed(sessionId);
    });
    await endTurnOf(h, sessionId);
    expect(remindersOf(h, next)).toHaveLength(1);
    expect(await reviewState(h, sessionId)).toEqual({ kind: "running", reminded: true });
    await h.dispose();
  });

  test("a round completed while it is being cancelled ends and is not traced as cancelled", async () => {
    const { h, sessionId, roundId } = await reviewer();
    h.reviews.cancelRound = async () => h.reviews.update(roundId, { state: "completed" });
    h.sessions.die(sessionId);
    await h.idle();
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    expect(h.tracer.spans.map((s) => s.attributes["error.code"])).not.toContain("session-lost");
    expect(h.logger.logs.map((l) => l.msg)).not.toContain("fix loop review cancelled");
    await h.dispose();
  });

  test("the step of a unit review is traced with its unit", async () => {
    const h = await inReview();
    const subject = { kind: "unit", unitId: UNIT } as const;
    must(await dispatchReviewer(h, { subject }));
    const step = h.tracer.spans.find((s) => s.name === "fix_loop.review");
    expect(step?.attributes).toMatchObject({ "change.id": CHANGE, "unit.id": UNIT });
    await h.dispose();
  });

  test("a step leaves a dispatch alone while its command is opening it", async () => {
    const h = await inReview();
    const release = h.sessions.holdChain("open");
    const call = h.service.dispatchReviewer({ changeId: CHANGE, subject: { kind: "change" } });
    await h.turns();
    await h.emit("change.resumed", { changeId: CHANGE });
    await h.turns();
    expect((await h.repo.activeReviews())[0]?.state.kind).toBe("opening");
    release();
    const { sessionId } = must(await call);
    await h.idle();
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "running" });
    await h.dispose();
  });

  test("a paused change is not reminded until it is resumed", async () => {
    const { h, sessionId } = await reviewer();
    h.setChange({ ...IN_REVIEW, paused: true });
    await endTurnOf(h, sessionId);
    expect(remindersOf(h, sessionId)).toEqual([]);
    h.setChange(IN_REVIEW);
    await h.publish("change.resumed", { changeId: CHANGE });
    expect(remindersOf(h, sessionId)).toHaveLength(1);
    await h.dispose();
  });

  test("a step that keeps failing cancels the dispatch with internal-error", async () => {
    const { h, sessionId } = await reviewer();
    h.sessions.faults.fail("isQuiet", 4);
    await endTurnOf(h, sessionId);
    for (let retry = 0; retry < 3; retry++) {
      h.timers.runPending();
      await h.idle();
    }
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "internal-error",
    });
    expect(h.tracer.spans.map((s) => s.attributes["error.code"])).toContain("internal-error");
    await h.dispose();
  });
});

const OUTDATED_REVIEW =
  "Review round 1 is completed with 2 findings. The change moved on meanwhile, so this result is outdated: review again once its findings are closed.";
const CURRENT_REVIEW = "Review round 1 is completed with 2 findings.";

describe("A change that moved on", () => {
  test("Change moved during the review", async () => {
    const { h, sessionId, roundId } = await reviewer();
    h.git.headSha = "head-2";
    await complete(h, roundId);
    expect((await delivered(h, sessionId)).main).toEqual([["signal", OUTDATED_REVIEW]]);
    await h.dispose();
  });

  test("Change moved during a verification", async () => {
    const h = await withFindings();
    const { sessionId } = must(await dispatchVerifier(h, [F1]));
    h.git.headSha = "head-2";
    patchFinding(h, F1, verdictOf(sessionId));
    await changed(h);
    expect((await delivered(h, sessionId)).main).toEqual([
      [
        "signal",
        "Verification is done: f-1 confirmed. The change moved on meanwhile, so these verdicts are outdated: verify again.",
      ],
    ]);
    await h.dispose();
  });

  test("a verifier dispatch stored without a head is never outdated", async () => {
    const { h, sessionId } = await verifier();
    const stored = await h.repo.review(sessionId);
    if (stored?.work.kind !== "verifier") throw new Error("no verifier dispatch");
    const { headSha: _, ...work } = stored.work;
    await h.repo.putReview({ ...stored, work });
    h.git.headSha = "head-2";
    patchFinding(h, F1, verdictOf(sessionId));
    patchFinding(h, F2, verdictOf(sessionId));
    await changed(h);
    expect((await delivered(h, sessionId)).main).toEqual([
      ["signal", "Verification is done: f-1 confirmed, f-2 confirmed."],
    ]);
    await h.dispose();
  });

  test("a head that cannot be read is read again before the dispatch ends", async () => {
    const { h, sessionId, roundId } = await reviewer();
    h.git.headSha = "head-2";
    h.git.faults.fail("head", 1);
    await complete(h, roundId);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "running" });
    h.timers.runPending();
    await h.idle();
    expect((await delivered(h, sessionId)).main).toEqual([["signal", OUTDATED_REVIEW]]);
    await h.dispose();
  });

  /** Gives the change a head that is never read and runs every retry of the step. */
  async function headNeverRead(h: Loop) {
    h.git.headSha = "head-2";
    h.git.faults.fail("head", 10);
    await changed(h);
    for (let retry = 0; retry < 3; retry++) {
      h.timers.runPending();
      await h.idle();
    }
  }

  test("a finished verification keeps its verdicts when the head is never read", async () => {
    const { h, sessionId } = await verifier();
    patchFinding(h, F1, verdictOf(sessionId));
    patchFinding(h, F2, verdictOf(sessionId, "refuted"));
    await headNeverRead(h);
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["signal", "Verification is done: f-1 confirmed, f-2 refuted."]],
    });
    expect(h.tracer.spans.map((s) => s.attributes["error.code"])).not.toContain("internal-error");
    await h.dispose();
  });

  test("an unfinished verification that keeps failing is still cancelled", async () => {
    const { h, sessionId } = await verifier();
    patchFinding(h, F1, verdictOf(sessionId));
    h.sessions.faults.fail("isQuiet", 4);
    h.sessions.endTurn(sessionId);
    await headNeverRead(h);
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "internal-error",
    });
    expect((await delivered(h, sessionId)).main).toEqual([
      ["signal", "Verification was cancelled: internal-error."],
    ]);
    await h.dispose();
  });

  async function completedWhileCancelled(arrange: (h: Loop) => void) {
    const { h, sessionId, roundId } = await reviewer();
    const findings = [loopFinding(), loopFinding({ id: F2 })];
    h.reviews.cancelRound = async () => h.reviews.update(roundId, { state: "completed", findings });
    arrange(h);
    h.sessions.die(sessionId);
    await h.idle();
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    const { main } = await delivered(h, sessionId);
    return { h, main };
  }

  test("a round completed while its dispatch is cancelled can be outdated", async () => {
    const { h, main } = await completedWhileCancelled((loop) => (loop.git.headSha = "head-2"));
    expect(main).toEqual([["signal", OUTDATED_REVIEW]]);
    await h.dispose();
  });

  test("on a cancel a head that cannot be read counts as not moved", async () => {
    const { h, main } = await completedWhileCancelled((loop) => {
      loop.git.headSha = "head-2";
      loop.git.faults.fail("head", 1);
    });
    expect(main).toEqual([["signal", CURRENT_REVIEW]]);
    expect(h.logger.logs.map((l) => l.msg)).toContain("fix loop change head not read");
    await h.dispose();
  });
});

describe("Stopping reviews", () => {
  test("Return from review", async () => {
    const { h, sessionId } = await reviewer();
    h.setChange({ phase: { id: "build", kind: "build", iteration: 2 } });
    await h.publish("change.phase-entered", { changeId: CHANGE, phaseKind: "build" });
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "phase-left",
    });
    expect((await h.reviews.ofChange(CHANGE)).map((r) => r.state)).toEqual(["cancelled"]);
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["notice", "Review round 1 was stopped: phase-left."]],
    });
    await h.dispose();
  });

  test.each([
    [
      "phase-left",
      "change.phase-entered",
      { phase: { id: "review", kind: "review", iteration: 2 } },
    ],
    ["change-closed", "change.abandoned", { stage: "closed" }],
    ["change-closed", "change.merged", { stage: "closed" }],
  ] as const)("%s by %s stops a verifier", async (reason, event, change) => {
    const { h, sessionId } = await verifier();
    h.setChange({ ...IN_REVIEW, ...change });
    await h.publish(event, { changeId: CHANGE });
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "cancelled", reason });
    expect((await delivered(h, sessionId)).main).toEqual([
      ["notice", `Verification was stopped: ${reason}.`],
    ]);
    await h.dispose();
  });

  test("an interrupt stops the reviewer", async () => {
    const { h, sessionId } = await reviewer();
    h.clock.advance(1000);
    h.setChange({ ...IN_REVIEW, lastInterruptAt: h.clock.now() });
    await h.publish("change.interrupted", { changeId: CHANGE });
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "interrupted",
    });
    await h.dispose();
  });

  test("a stop does not ask the session pool for quiet", async () => {
    const { h, sessionId } = await reviewer();
    const release = h.sessions.holdChain("isQuiet");
    h.clock.advance(1000);
    h.setChange({ ...IN_REVIEW, lastInterruptAt: h.clock.now() });
    await h.publish("change.interrupted", { changeId: CHANGE });
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "cancelled" });
    release();
    await h.dispose();
  });

  test("a session closed by someone else stops the dispatch", async () => {
    const { h, sessionId } = await reviewer();
    await h.sessions.close(sessionId);
    await h.idle();
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "session-closed",
    });
    expect((await delivered(h, sessionId)).main).toEqual([
      ["notice", "Review round 1 was stopped: session-closed."],
    ]);
    await h.dispose();
  });

  test.each([1, 2])(
    "an interrupt while turn %d is checked for quiet stops with a notice only",
    async (turns) => {
      const { h, sessionId } = await reviewer();
      for (let turn = 1; turn < turns; turn++) await endTurnOf(h, sessionId);
      const isQuiet = h.sessions.isQuiet.bind(h.sessions);
      h.sessions.isQuiet = async (s) => {
        h.clock.advance(1000);
        h.setChange({ ...IN_REVIEW, lastInterruptAt: h.clock.now() });
        return isQuiet(s);
      };
      await endTurnOf(h, sessionId);
      expect(remindersOf(h, sessionId)).toHaveLength(turns - 1);
      expect((await delivered(h, sessionId)).main).toEqual([
        ["notice", "Review round 1 was stopped: interrupted."],
      ]);
      await h.dispose();
    },
  );

  test("the reviewer's turn end in a held chain is not waited for by the publisher", async () => {
    const { h, sessionId } = await reviewer();
    const release = h.sessions.holdChain();
    await h.emit("session.ended", { sessionId, reason: "exited" });
    release();
    await h.idle();
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "running" });
    await h.dispose();
  });
});

describe("No model for a subagent", () => {
  test("No sandbox for a reviewer", async () => {
    const { h, sessionId } = await reviewer();
    h.sessions.block(sessionId, "no-sandbox");
    await h.idle();
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "no-sandbox",
    });
    expect((await h.reviews.ofChange(CHANGE))[0]?.state).toBe("cancelled");
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["signal", "Review round 1 was cancelled: no-sandbox."]],
    });
    await h.dispose();
  });

  test("a launch blocked while the dispatch is being opened is kept", async () => {
    const h = await inReview();
    h.sessions.onInput = (s) => h.sessions.block(s, "no-model");
    const { sessionId } = must(await dispatchReviewer(h));
    expect(subagents(h)).toHaveLength(1);
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "no-model",
    });
    await h.dispose();
  });
});

describe("Continuing after a restart", () => {
  test("Half-opened review", async () => {
    const h = await inReview();
    const release = h.sessions.holdChain("open");
    const call = h.service.dispatchReviewer({ changeId: CHANGE, subject: { kind: "change" } });
    await h.turns();
    const [opening] = await h.repo.activeReviews();
    if (opening?.state.kind !== "opening") throw new Error("no dispatch is being opened");
    const stopped = h.stop();
    await h.boot();
    expect((await h.reviews.ofChange(CHANGE))[0]?.state).toBe("cancelled");
    expect(await reviewState(h, opening.sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "app-restarted",
    });
    release();
    await stopped;
    await call;
    await h.idle();
    expect((await reviewState(h, opening.sessionId))?.kind).toBe("cancelled");
    expect(await h.mainInputs()).toEqual([]);
    await h.dispose();
  });

  test("a half-opened review is cancelled before the pool has recovered", async () => {
    const { h } = await stoppedBeforeTheRoundId();
    const recovery = Promise.withResolvers<void>();
    h.sessions.recovery = recovery.promise;
    const resumed = h.start();
    must(await dispatchReviewer(h));
    expect((await h.reviews.ofChange(CHANGE)).map((r) => r.state)).toEqual(["cancelled", "open"]);
    recovery.resolve();
    await resumed;
    await h.dispose();
  });

  /** Stores the dispatch as it stands after a stop right after the round was opened. */
  async function stoppedBeforeTheRoundId() {
    const { h, sessionId } = await reviewer();
    const stored = await h.repo.review(sessionId);
    if (stored === undefined) throw new Error("no dispatch");
    await h.stop();
    await h.repo.putReview({
      ...stored,
      work: { kind: "reviewer", subject: { kind: "change" } },
      state: { kind: "opening" },
    });
    return { h, sessionId };
  }

  test("a half-opened review without a stored round id is found by its session", async () => {
    const { h, sessionId } = await stoppedBeforeTheRoundId();
    await h.boot();
    expect((await h.reviews.ofChange(CHANGE))[0]?.state).toBe("cancelled");
    expect((await delivered(h, sessionId)).session).toBe("closed");
    await h.dispose();
  });

  test("a half-opened review whose round is already completed ends and is told", async () => {
    const { h, sessionId } = await stoppedBeforeTheRoundId();
    const [round] = await h.reviews.ofChange(CHANGE);
    if (round === undefined) throw new Error("no round");
    h.reviews.update(round.id, { state: "completed" });
    await h.boot();
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    expect(await delivered(h, sessionId)).toEqual({
      session: "closed",
      main: [["signal", "Review round 1 is completed with 0 findings."]],
    });
    await h.dispose();
  });

  test("a half-opened verification with every verdict ends and is told as outdated", async () => {
    const { h, sessionId } = await verifier();
    const stored = await h.repo.review(sessionId);
    if (stored === undefined) throw new Error("no dispatch");
    await h.stop();
    await h.repo.putReview({ ...stored, state: { kind: "opening" } });
    patchFinding(h, F1, verdictOf(sessionId));
    patchFinding(h, F2, verdictOf(sessionId));
    h.git.headSha = "head-2";
    await h.boot();
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    expect((await delivered(h, sessionId)).main).toEqual([
      [
        "signal",
        "Verification is done: f-1 confirmed, f-2 confirmed. The change moved on meanwhile, so these verdicts are outdated: verify again.",
      ],
    ]);
    await h.dispose();
  });

  test("a completed round whose dispatch is still running ends", async () => {
    const { h, sessionId, roundId } = await reviewer();
    await h.stop();
    h.reviews.update(roundId, { state: "completed" });
    await h.boot();
    expect(await reviewState(h, sessionId)).toMatchObject({ kind: "ended" });
    await h.dispose();
  });

  test("an idle reviewer that was never reminded is reminded", async () => {
    const { h, sessionId } = await reviewer();
    await h.stop();
    h.sessions.endTurn(sessionId);
    await h.boot();
    expect(remindersOf(h, sessionId)).toHaveLength(1);
    await h.dispose();
  });

  test("a reviewer closed while the app was stopped is stopped", async () => {
    const { h, sessionId } = await reviewer();
    await h.stop();
    await h.sessions.close(sessionId);
    await h.boot();
    expect(await reviewState(h, sessionId)).toMatchObject({
      kind: "cancelled",
      reason: "session-closed",
    });
    await h.dispose();
  });

  test("a running review is not touched before the pool has recovered", async () => {
    const { h, sessionId } = await reviewer();
    await h.stop();
    h.sessions.endTurn(sessionId);
    const recovery = Promise.withResolvers<void>();
    h.sessions.recovery = recovery.promise;
    const resumed = h.start();
    await h.idle();
    expect(remindersOf(h, sessionId)).toEqual([]);
    recovery.resolve();
    await resumed;
    await h.idle();
    expect(remindersOf(h, sessionId)).toHaveLength(1);
    await h.dispose();
  });
});
