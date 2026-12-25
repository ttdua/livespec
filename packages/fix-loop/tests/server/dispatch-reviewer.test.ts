import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, MAIN, UNIT, loopFinding, loopRound } from "../testing/builders.ts";
import { loopReceipt, loopUnit } from "../testing/builders.ts";
import {
  IN_REVIEW,
  PIN,
  buildGreen,
  dispatchReviewer,
  subagents,
  taskOfSubagent,
  withPack,
} from "./review-support.ts";
import { unitDone, unitsOf } from "./scenarios.ts";
import { codeOf, modelOf, must, setupLoop, type Loop } from "./test-support.ts";

async function reviewing(units = [unitDone()]): Promise<Loop> {
  const h = await setupLoop(units);
  h.setChange(IN_REVIEW);
  return h;
}

const roundsOf = async (h: Loop) =>
  (await h.reviews.ofChange(CHANGE)).map((r) => ({ number: r.number, state: r.state }));

describe("Dispatching a reviewer", () => {
  test("Whole-change review", async () => {
    const h = await reviewing();
    const dispatched = must(await dispatchReviewer(h));
    const [round] = await h.reviews.ofChange(CHANGE);
    expect(round).toMatchObject({
      id: dispatched.roundId,
      number: 1,
      state: "open",
      subject: { kind: "change" },
      reviewerSession: dispatched.sessionId,
    });
    expect(round?.persona).toBeUndefined();
    const [request] = subagents(h);
    expect(request).toMatchObject({
      id: dispatched.sessionId,
      taskId: `review:${dispatched.sessionId}`,
      role: "reviewer",
      cwd: `/work/${CHANGE}`,
      phaseKind: "review",
      work: { kind: "reviewer" },
      brief: { kind: "reviewer", diff: { files: "small", lines: "small" } },
    });
    expect(request?.work).not.toHaveProperty("persona");
    const inputs = await h.taskInputs(dispatched.sessionId);
    expect(inputs.map((i) => [i.class, i.key])).toEqual([
      ["instruction", `fix-loop:task:review:${dispatched.sessionId}`],
    ]);
    expect(await h.repo.review(dispatched.sessionId)).toMatchObject({
      phaseId: "review",
      iteration: 1,
      work: { kind: "reviewer", roundId: dispatched.roundId },
      state: { kind: "running", reminded: false },
    });
    await h.dispose();
  });

  test("Performance persona", async () => {
    const h = await reviewing();
    must(await dispatchReviewer(h, { persona: "performance" }));
    expect((await h.reviews.ofChange(CHANGE))[0]?.persona).toBe("performance");
    expect(subagents(h)[0]).toMatchObject({
      work: { persona: "performance" },
      brief: { persona: "performance" },
    });
    expect(await taskOfSubagent(h)).toContain("Persona: performance");
    await h.dispose();
  });

  test("the pack gives the reviewer of a persona its skills and its pin", async () => {
    const h = await reviewing();
    withPack(h, "reviewer");
    must(await dispatchReviewer(h, { persona: "security" }));
    expect(h.pack.contexts).toEqual([[CHANGE, "reviewer", "security"]]);
    expect(h.pack.pins).toEqual([[CHANGE]]);
    expect(subagents(h)[0]?.pack).toEqual(PIN);
    const text = await taskOfSubagent(h);
    expect(text).toContain("reviewer-checklist");
    expect(text).toContain("/skills/reviewer/SKILL.md");
    await h.dispose();
  });

  test("Round refused", async () => {
    const h = await reviewing();
    const findingIds = [idOf("finding", "f-1")];
    h.reviews.faults.refuse("openRound", "previous-round-open-findings", { findingIds });
    const refused = await dispatchReviewer(h);
    expect(refused.ok ? undefined : refused.error).toMatchObject({
      code: "previous-round-open-findings",
      details: { findingIds },
    });
    expect(subagents(h)).toEqual([]);
    expect(await h.mainInputs()).toEqual([]);
    const records = await h.repo.reviewsOfChange(CHANGE);
    expect(records.map((r) => r.state.kind)).toEqual(["cancelled"]);
    await h.dispose();
  });

  test("Session cannot be opened", async () => {
    const h = await reviewing();
    h.sessions.faults.refuse("open", "unavailable");
    expect(codeOf(await dispatchReviewer(h))).toBe("session-unavailable");
    expect(await roundsOf(h)).toEqual([{ number: 1, state: "cancelled" }]);
    expect(h.reviews.cancelled.map((c) => c.reason)).toEqual([
      "the fix loop cancelled the round: session-unavailable",
    ]);
    expect(await h.mainInputs()).toEqual([]);
    must(await dispatchReviewer(h));
    expect(await roundsOf(h)).toEqual([
      { number: 1, state: "cancelled" },
      { number: 2, state: "open" },
    ]);
    await h.dispose();
  });

  test.each(["refuse", "fail"] as const)(
    "a task the pool does not take (%s) cancels the round and closes the session",
    async (how) => {
      const h = await reviewing();
      if (how === "refuse") h.sessions.faults.refuse("enqueue", "session-not-found");
      else h.sessions.faults.fail("enqueue");
      expect(codeOf(await dispatchReviewer(h))).toBe("session-unavailable");
      expect(await roundsOf(h)).toEqual([{ number: 1, state: "cancelled" }]);
      expect(await h.mainInputs()).toEqual([]);
      const [request] = subagents(h);
      expect(request && h.sessions.stateOf(request.id)).toBe("closed");
      expect(h.sessions.inputsOf(MAIN)).toEqual([]);
      await h.dispose();
    },
  );

  test("Task names the shared worktree", async () => {
    const h = await reviewing();
    must(await dispatchReviewer(h));
    const [round] = await h.reviews.ofChange(CHANGE);
    expect(subagents(h)[0]?.cwd).toBe(`/work/${CHANGE}`);
    const text = await taskOfSubagent(h);
    expect(text).toContain(`Reviewed commit: ${round?.headSha}`);
    expect(text).toContain("You work in the change's worktree.");
    expect(text).not.toContain("Check out");
    await h.dispose();
  });

  test("the round is already cancelled when the call answers session-unavailable", async () => {
    const h = await reviewing();
    h.sessions.faults.refuse("open", "unavailable");
    const subject = { kind: "change" } as const;
    const result = await h.service.dispatchReviewer({ changeId: CHANGE, subject });
    expect(codeOf(result)).toBe("session-unavailable");
    expect(await roundsOf(h)).toEqual([{ number: 1, state: "cancelled" }]);
    await h.dispose();
  });

  test("an open round call that throws rejects and leaves no dispatch behind", async () => {
    const h = await reviewing();
    h.reviews.faults.fail("openRound");
    await expect(dispatchReviewer(h)).rejects.toThrow("openRound");
    await h.idle();
    const records = await h.repo.reviewsOfChange(CHANGE);
    expect(records.map((r) => r.state.kind)).toEqual(["cancelled"]);
    expect(subagents(h)).toEqual([]);
    expect(await h.mainInputs()).toEqual([]);
    await h.dispose();
  });

  test("a round that cannot be cancelled at once is cancelled by a retried step", async () => {
    const h = await reviewing();
    h.sessions.faults.refuse("open", "unavailable");
    h.reviews.faults.fail("cancelRound");
    expect(codeOf(await dispatchReviewer(h))).toBe("session-unavailable");
    expect(await roundsOf(h)).toEqual([{ number: 1, state: "cancelled" }]);
    await h.dispose();
  });

  test.each([
    ["change-not-active", { stage: "closed" }, {}],
    ["change-paused", { paused: true }, {}],
    ["wrong-phase", { phase: { id: "plan", kind: "plan", iteration: 1 } }, {}],
    ["invalid-persona", {}, { persona: "whole-change" }],
    ["unit-not-built", {}, { subject: { kind: "unit", unitId: idOf("unit", "u-9") } }],
  ] as const)("%s opens no round", async (code, change, asked) => {
    const h = await reviewing();
    h.setChange({ ...IN_REVIEW, ...change });
    expect(codeOf(await dispatchReviewer(h, asked))).toBe(code);
    expect(await h.reviews.ofChange(CHANGE)).toEqual([]);
    expect(await h.repo.reviewsOfChange(CHANGE)).toEqual([]);
    expect(subagents(h)).toEqual([]);
    await h.dispose();
  });

  test("a unit whose latest finish is red is not built", async () => {
    const h = await reviewing([loopUnit()]);
    const subject = { kind: "unit", unitId: UNIT } as const;
    expect(codeOf(await dispatchReviewer(h, { subject }))).toBe("unit-not-built");
    await h.dispose();
  });
});

describe("an interrupt during a dispatch", () => {
  test("stops the reviewer that was being opened", async () => {
    const h = await reviewing();
    const ofChange = h.units.ofChange.bind(h.units);
    let interrupted = false;
    h.units.ofChange = async (id) => {
      if (!interrupted) {
        interrupted = true;
        h.clock.advance(1);
        h.setChange({ ...IN_REVIEW, lastInterruptAt: h.clock.now() });
      }
      return ofChange(id);
    };
    const dispatched = must(await dispatchReviewer(h));
    expect((await h.repo.review(dispatched.sessionId))?.state).toMatchObject({
      kind: "cancelled",
      reason: "interrupted",
    });
    await h.dispose();
  });
});

describe("Reviewer task", () => {
  test("First review range", async () => {
    const h = await reviewing();
    h.git.base = "merge-base";
    must(await dispatchReviewer(h));
    const text = await taskOfSubagent(h);
    expect(text).toContain("Reviewed commit: head-1");
    expect(text).toContain("Diff range: merge-base..head-1");
    await h.dispose();
  });

  test("a first unit review runs from its start receipt to its latest finish", async () => {
    const green = { outcome: "green", run: { outcome: "green", outputTail: "ok" } } as const;
    const receipts = [
      loopReceipt({ seq: 1, kind: "start", sha: "start-1" }),
      loopReceipt({ seq: 2, round: 1, sha: "finish-1" }),
      loopReceipt({ seq: 3, kind: "start", sha: "start-2" }),
      loopReceipt({ seq: 4, round: 2, sha: "finish-2", ...green, merge: { sha: "merge-4" } }),
    ];
    const h = await reviewing([unitDone({ receipts })]);
    must(await dispatchReviewer(h, { subject: { kind: "unit", unitId: UNIT } }));
    const text = await taskOfSubagent(h);
    expect(text).toContain("Subject: unit form");
    expect(text).toContain("Diff range: start-1..finish-2");
    await h.dispose();
  });

  test("Re-review is scoped and fresh", async () => {
    const h = await reviewing();
    const first = loopRound({
      headSha: "abc1",
      findings: [loopFinding({ open: false, disposition: "fixed" })],
    });
    h.reviews.add(CHANGE, first);
    h.reviews.head = "abc2";
    const dispatched = must(await dispatchReviewer(h));
    expect(dispatched.sessionId).not.toBe(first.reviewerSession);
    const text = await taskOfSubagent(h);
    expect(text).toContain("Diff range: abc1..abc2");
    expect(text).toContain("Finding f-1");
    expect(text).toContain("Disposition: fixed");
    await h.dispose();
  });

  test("Review of an earlier phase is not the base", async () => {
    const h = await reviewing();
    h.git.base = "merge-base";
    const findings = [loopFinding({ open: false, disposition: "fixed" })];
    h.reviews.add(CHANGE, loopRound({ phaseId: "build", headSha: "abc1", findings }));
    h.reviews.head = "abc1";
    must(await dispatchReviewer(h));
    const text = await taskOfSubagent(h);
    expect(text).toContain("Diff range: merge-base..abc1");
    expect(text).not.toContain("Finding f-1");
    await h.dispose();
  });

  test("Cancelled round is not the base", async () => {
    const h = await reviewing();
    h.reviews.add(CHANGE, loopRound({ headSha: "abc1" }));
    h.reviews.add(
      CHANGE,
      loopRound({ id: idOf("review", "rev-c"), number: 2, headSha: "abc2", state: "cancelled" }),
    );
    h.reviews.head = "abc3";
    must(await dispatchReviewer(h));
    expect(await taskOfSubagent(h)).toContain("Diff range: abc1..abc3");
    await h.dispose();
  });

  test("the size of the diff goes into the brief", async () => {
    const h = await reviewing();
    h.git.size = { files: 30, lines: 200 };
    must(await dispatchReviewer(h));
    expect(subagents(h)[0]?.brief).toMatchObject({ diff: { files: "large", lines: "medium" } });
    await h.dispose();
  });
});

describe("the model that built the work", () => {
  const built = async () => {
    const h = await setupLoop(unitsOf({}, {}, {}));
    const [first, second, third] = h.unitIds;
    await buildGreen(h, "m1", first);
    await buildGreen(h, "m2", second);
    await buildGreen(h, "m2", third);
    h.setChange(IN_REVIEW);
    return h;
  };

  test("a unit review names the unit's implementer", async () => {
    const h = await built();
    const [first] = h.unitIds;
    if (first === undefined) throw new Error("no unit");
    must(await dispatchReviewer(h, { subject: { kind: "unit", unitId: first } }));
    expect(subagents(h)[0]?.work).toMatchObject({ implementerModel: modelOf("m1") });
    await h.dispose();
  });

  test("a whole-change review names the model that built most units", async () => {
    const h = await built();
    must(await dispatchReviewer(h));
    expect(subagents(h)[0]?.work).toMatchObject({ implementerModel: modelOf("m2") });
    await h.dispose();
  });

  test("an inline unit was built by the main session's model", async () => {
    const h = await reviewing([unitDone({ buildMode: "inline" })]);
    h.sessions.main = modelOf("main-model");
    must(await dispatchReviewer(h, { subject: { kind: "unit", unitId: UNIT } }));
    expect(subagents(h)[0]?.work).toMatchObject({ implementerModel: modelOf("main-model") });
    await h.dispose();
  });
});
