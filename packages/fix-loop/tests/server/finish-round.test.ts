import { describe, expect, test } from "bun:test";
import type { LoopRound } from "../../src/domain/facts.ts";
import { CHANGE, FINDING, UNIT, loopFinding, loopRound, loopUnit } from "../testing/builders.ts";
import { unitDone } from "./scenarios.ts";
import {
  API,
  REPORT,
  apiUnit,
  codeOf,
  implementers,
  must,
  setupLoop,
  type Loop,
} from "./test-support.ts";

const conflictRun = {
  outcome: "red",
  run: { outcome: "green", outputTail: "" },
  merge: { conflict: ["x.ts"] },
} as const;

async function reportBoth(h: Loop) {
  must(await h.dispatch(UNIT));
  must(await h.dispatch(API));
  must(await h.report(UNIT));
  must(await h.report(API));
}

/** A merged unit that an open finding of `round` reopened. */
async function reopened(round: Partial<LoopRound>) {
  const h = await setupLoop([unitDone({ status: "reopened" })]);
  h.reviews.add(CHANGE, loopRound(round));
  return h;
}
const routedToUnit = { findings: [loopFinding({ unitId: UNIT })] };
const closeFinding = (h: Loop) => h.reviews.patchFinding(FINDING, { open: false });
const taskText = async (h: Loop) => (await h.taskInputs(await h.sessionOf()))[0]?.text;

describe("Implementer task of a reopened unit", () => {
  test("Finding closed before the task was delivered", async () => {
    const h = await reopened(routedToUnit);
    h.units.duringStart = () => closeFinding(h);
    must(await h.dispatch());
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    expect(await taskText(h)).toContain("Nothing left to fix");
    await h.dispose();
  });

  test("Finding that waits for a decision", async () => {
    const h = await reopened({
      subject: { kind: "unit", unitId: UNIT },
      findings: [loopFinding()],
    });
    must(await h.dispatch());
    expect(await taskText(h)).not.toContain("Nothing left to fix");
    await h.dispose();
  });

  test("Halted build of a closed finding", async () => {
    const h = await reopened(routedToUnit);
    must(await h.dispatch());
    await h.endTurn();
    await h.endTurn();
    expect(await h.stateOf()).toBe("halted:no-report@2");
    closeFinding(h);
    must(await h.dispatch());
    await h.finishRound();
    expect(h.units.started).toHaveLength(1);
    expect(await h.stateOf()).toBe("green@2");
    await h.dispose();
  });
});

describe("Finishing a round", () => {
  test("Red round continues by itself", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    expect(await h.stateOf()).toBe("building@2");
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(2);
    expect(await h.mainInputs()).toEqual([]);
    await h.dispose();
  });

  test("Green ends the loop with an open finding", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.reviews.add(CHANGE, loopRound({ findings: [loopFinding({ unitId: UNIT })] }));
    await h.finishRound();
    expect(await h.stateOf()).toBe("green@1");
    expect(implementers(h)).toHaveLength(1);
    expect(h.sessions.rested).toEqual([implementers(h)[0]!.id]);
    const [message] = await h.mainInputs();
    expect(message?.class).toBe("signal");
    expect(message?.text).toContain("Open findings still to be closed: f-1");
    await h.dispose();
  });

  test("Green last round with an open finding", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.reviews.add(CHANGE, loopRound({ findings: [loopFinding({ unitId: UNIT })] }));
    h.units.afterFinish = () => h.units.patch(UNIT, { status: "stuck" });
    await h.finishRound();
    expect(await h.stateOf()).toBe("green@1");
    const text = (await h.mainInputs())[0]?.text ?? "";
    expect(text).toContain("still to be closed: f-1");
    expect(text).not.toContain("Stuck request");
    expect([...h.units.stuckRaised]).toEqual([]);
    await h.dispose();
  });

  test("After the last round", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    for (let round = 1; round <= 5; round++) await h.redRound();
    expect([...h.units.stuckRaised]).toEqual([UNIT]);
    expect(await h.stateOf()).toBe("stuck@5");
    const session = await h.sessionOf();
    expect(await h.taskInputs(session)).toHaveLength(2);
    expect(h.sessions.stateOf(session)).toBe("resting");
    expect(codeOf(await h.dispatch())).toBe("unit-stuck");
    expect(await h.mainInputs()).toMatchObject([{ class: "signal" }]);
    await h.dispose();
  });

  test("Missing trailer costs no round", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, { error: "missing-trailer", details: { sha: "9f3e2a1" } });
    await h.finishRound();
    const session = await h.sessionOf();
    expect(h.sessions.inputsOf(session).at(-1)?.text).toContain("9f3e2a1");
    expect(await h.stateOf()).toBe("building@1");
    await h.finishRound();
    expect((await h.units.ofChange(CHANGE))[0]!.receipts.at(-1)?.round).toBe(1);
    expect(await h.stateOf()).toBe("green@1");
    await h.dispose();
  });

  test("the fourth refusal of a round halts with finish-refused", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    for (let i = 0; i < 4; i++) {
      h.units.scriptFinish(UNIT, { error: "no-commits" });
      await h.finishRound();
    }
    expect(await h.stateOf()).toBe("halted:finish-refused@1");
    const sent = h.sessions
      .inputsOf(await h.sessionOf())
      .filter((x) => x.key.includes("sent-back"));
    expect(sent).toHaveLength(3);
    await h.dispose();
  });

  test("Dirty change worktree halts", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, { error: "dirty-worktree" });
    await h.finishRound();
    expect(await h.stateOf()).toBe("halted:dirty-worktree@1");
    expect(h.sessions.inputsOf(await h.sessionOf())).toHaveLength(1);
    const inputs = await h.mainInputs();
    expect(inputs).toMatchObject([{ class: "signal" }]);
    expect(inputs[0]?.text).toContain(`/work/${CHANGE} has uncommitted changes`);
    await h.dispose();
  });

  test("Verify cannot run after the merge", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, {
      receipt: {
        outcome: "red",
        run: { outcome: "green", outputTail: "" },
        merge: { sha: "m1" },
        changeRun: { outcome: "cannot-run", outputTail: "" },
      },
    });
    await h.finishRound();
    expect(await h.stateOf()).toBe("halted:verify-cannot-run@1");
    expect((await h.units.ofChange(CHANGE))[0]!.roundsUsed).toBe(1);
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    await h.dispose();
  });

  test("Two units finish together", async () => {
    const h = await setupLoop([loopUnit(), apiUnit()]);
    const held = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    h.units.duringFinish = (unitId) => {
      if (unitId !== UNIT) return undefined;
      entered.resolve();
      return held.promise;
    };
    must(await h.dispatch(UNIT));
    must(await h.dispatch(API));
    must(await h.service.submitReport(await h.taskOf(UNIT), REPORT));
    must(await h.service.submitReport(await h.taskOf(API), REPORT));
    h.sessions.endTurn(await h.sessionOf(UNIT));
    await entered.promise;
    h.sessions.endTurn(await h.sessionOf(API));
    await h.turns();
    expect(h.units.finished.map((f) => f.unitId)).toEqual([UNIT]);
    held.resolve();
    await h.idle();
    expect(h.units.finished.map((f) => f.unitId)).toEqual([UNIT, API]);
    await h.dispose();
  });

  test("a change-paused refusal waits for the resume", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, { error: "change-paused" });
    await h.finishRound();
    expect(await h.stateOf()).toBe("finishing@1");
    await h.publish("change.resumed", { changeId: CHANGE });
    expect(await h.stateOf()).toBe("green@1");
    await h.dispose();
  });

  test("Merge conflict is named in the next task", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, { receipt: conflictRun });
    await h.finishRound();
    const task = (await h.taskInputs(await h.sessionOf())).at(-1)?.text;
    expect(task).toContain("x.ts");
    expect(task).toContain("Merge the change branch into the unit worktree");
    await h.dispose();
  });

  test("both units report before either finishes and each is finished once", async () => {
    const h = await setupLoop([loopUnit(), apiUnit()]);
    await reportBoth(h);
    await h.endTurn(UNIT);
    await h.endTurn(API);
    expect(h.units.finished.map((f) => f.unitId)).toEqual([UNIT, API]);
    await h.dispose();
  });
});
