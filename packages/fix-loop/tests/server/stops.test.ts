import { describe, expect, test } from "bun:test";
import { CHANGE, UNIT, loopUnit } from "../testing/builders.ts";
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

const toDefine = { id: "define", kind: "specify", iteration: 2 } as const;
const red = { receipt: { outcome: "red" } } as const;

/** Runs `during` inside the finish of `form`, then lets the finish end. */
async function duringFinishOfForm(h: Loop, during: () => Promise<void>) {
  h.units.duringFinish = async (unitId) => {
    if (unitId === UNIT) await during();
  };
  await h.finishRound();
}

async function returnToDefine(h: Loop) {
  h.clock.advance(1000);
  h.setChange({ phase: toDefine });
  await h.emit("change.phase-entered", {
    changeId: CHANGE,
    phaseId: "define",
    phaseKind: "specify",
  });
}

const both = async () => {
  const h = await setupLoop([loopUnit(), apiUnit()]);
  must(await h.dispatch(UNIT));
  must(await h.dispatch(API));
  return h;
};

const receiptKinds = async (h: Loop, at = 0) =>
  (await h.units.ofChange(CHANGE))[at]!.receipts.map((r) => r.kind);

describe("Stopping builds", () => {
  test("Return to define", async () => {
    const h = await both();
    await returnToDefine(h);
    await h.idle();
    expect(await h.stateOf(UNIT)).toBe("halted:phase-left@1");
    expect(await h.stateOf(API)).toBe("halted:phase-left@1");
    expect(h.sessions.closed).toEqual(implementers(h).map((r) => r.id));
    expect(await receiptKinds(h)).toEqual(["start"]);
    expect((await h.mainInputs()).map((i) => i.class)).toEqual(["notice", "notice"]);
    await h.dispose();
  });

  test("Only the amended unit stops", async () => {
    const h = await both();
    h.units.patch(UNIT, { digest: "d2", status: "ready" });
    await h.publish("units.changed", { changeId: CHANGE, version: 2 });
    expect(await h.stateOf(UNIT)).toBe("halted:unit-changed@1");
    expect(await h.stateOf(API)).toBe("building@1");
    expect(h.sessions.closed).toEqual([implementers(h)[0]!.id]);
    await h.dispose();
  });

  test("Uncommitted work of a stopped implementer", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.dirty.add("form");
    h.units.patch(UNIT, { digest: "d2", status: "ready" });
    await h.publish("units.changed", { changeId: CHANGE, version: 2 });
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("halted:dirty-worktree@1");
    const message = (await h.mainInputs()).at(-1);
    expect(message?.class).toBe("signal");
    expect(message?.text).toContain("/work/form has uncommitted changes");
    expect(message?.text).toContain("committed or discarded before the next dispatch");
    expect(JSON.stringify([h.logger.logs, h.tracer.spans])).not.toContain("/work/form");
    h.units.dirty.delete("form");
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("building@1");
    await h.dispose();
  });

  test("Amendment during a finish", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, { error: "unit-changed" });
    await duringFinishOfForm(h, async () => {
      h.units.patch(UNIT, { digest: "d2" });
      await h.emit("units.changed", { changeId: CHANGE, version: 2 });
    });
    expect(await receiptKinds(h)).toEqual(["start"]);
    expect(await h.stateOf()).toBe("halted:unit-changed@1");
    expect(h.sessions.stateOf(await h.sessionOf())).toBe("closed");
    expect(h.sessions.rested).toEqual([]);
    await h.dispose();
  });

  test("a unit-changed refusal closes the session even before the units show it", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, { error: "unit-changed" });
    await h.finishRound();
    expect(await h.stateOf()).toBe("halted:unit-changed@1");
    expect(h.sessions.stateOf(await h.sessionOf())).toBe("closed");
    await h.dispose();
  });

  test("Changed unit loses its resting session", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.finishRound();
    const session = await h.sessionOf();
    expect(h.sessions.stateOf(session)).toBe("resting");
    expect((await h.build())?.settled).toBe(false);
    h.units.patch(UNIT, { digest: "d2", status: "ready" });
    await h.publish("units.changed", { changeId: CHANGE, version: 2 });
    expect(h.sessions.stateOf(session)).toBe("closed");
    expect((await h.build())?.settled).toBe(true);
    expect(await h.stateOf()).toBe("green@1");
    await h.dispose();
  });

  test("closing a change closes resting implementers too", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.finishRound();
    h.setChange({ stage: "closed" });
    await h.publish("change.merged", { changeId: CHANGE, sha: "abc" });
    expect(h.sessions.stateOf(await h.sessionOf())).toBe("closed");
    await h.dispose();
  });

  test("Interrupt halts the loop", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, red);
    await duringFinishOfForm(h, async () => {
      h.clock.advance(1000);
      h.setChange({ lastInterruptAt: h.clock.now() });
      await h.emit("change.interrupted", { changeId: CHANGE });
    });
    expect(await receiptKinds(h)).toEqual(["start", "finish"]);
    expect(await h.stateOf()).toBe("halted:interrupted@1");
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    expect((await h.mainInputs()).map((i) => i.class)).toEqual(["notice"]);
    await h.dispose();
  });

  test("a finish that turns out green ends green although it was stopped", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await duringFinishOfForm(h, () => returnToDefine(h));
    expect(await h.stateOf()).toBe("green@1");
    expect(h.sessions.stateOf(await h.sessionOf())).toBe("closed");
    await h.dispose();
  });

  test("Stopped while its finish waits", async () => {
    const h = await both();
    const held = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    h.units.duringFinish = (unitId) => {
      if (unitId !== UNIT) return undefined;
      entered.resolve();
      return held.promise;
    };
    must(await h.service.submitReport(await h.taskOf(UNIT), REPORT));
    must(await h.service.submitReport(await h.taskOf(API), REPORT));
    h.sessions.endTurn(await h.sessionOf(UNIT));
    await entered.promise;
    h.sessions.endTurn(await h.sessionOf(API));
    await h.turns();
    h.clock.advance(1000);
    h.setChange({ lastInterruptAt: h.clock.now() });
    await h.emit("change.interrupted", { changeId: CHANGE });
    held.resolve();
    await h.idle();
    expect(h.units.finished.map((f) => f.unitId)).toEqual([UNIT]);
    expect(await h.stateOf(API)).toBe("halted:interrupted@1");
    await h.dispose();
  });

  test("One session closed", async () => {
    const h = await both();
    await h.sessions.close(await h.sessionOf(UNIT));
    await h.idle();
    expect(await h.stateOf(UNIT)).toBe("halted:session-closed@1");
    expect(await h.stateOf(API)).toBe("building@1");
    expect((await h.mainInputs()).map((i) => i.class)).toEqual(["signal"]);
    await h.dispose();
  });

  test("a session closed by an interrupt halts with interrupted", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    h.sessions.set(session, { state: "closed", endReason: "interrupted" });
    await h.publish("session.ended", { sessionId: session, reason: "closed" });
    expect(await h.stateOf()).toBe("halted:interrupted@1");
    await h.dispose();
  });

  test("a session closed for a closed change halts with change-closed", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.setChange({ stage: "closed" });
    await h.sessions.close(await h.sessionOf());
    await h.idle();
    expect(await h.stateOf()).toBe("halted:change-closed@1");
    await h.dispose();
  });

  test("a missed session.ended changes nothing", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    h.sessions.set(session, { state: "closed", endReason: "closed" });
    h.sessions.endTurnSignal(session);
    await h.idle();
    expect(await h.stateOf()).toBe("halted:session-closed@1");
    await h.dispose();
  });

  test("Left and re-entered during a finish", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.scriptFinish(UNIT, red);
    await duringFinishOfForm(h, async () => {
      await returnToDefine(h);
      h.setChange({});
      await h.emit("change.phase-entered", {
        changeId: CHANGE,
        phaseId: "build",
        phaseKind: "build",
      });
    });
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    await h.dispose();
  });

  test("a phase left is kept even when the change is back in build as the event is read", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.clock.advance(1000);
    await h.publish("change.phase-entered", {
      changeId: CHANGE,
      phaseId: "define",
      phaseKind: "specify",
    });
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    await h.dispose();
  });

  test("a stop recorded while a step is writing wins over that write", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    const release = h.sessions.holdChain("enqueue");
    h.sessions.endTurn(session);
    await h.turns();
    h.clock.advance(1000);
    await h.emit("change.phase-entered", {
      changeId: CHANGE,
      phaseId: "define",
      phaseKind: "specify",
    });
    release();
    await h.idle();
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    await h.dispose();
  });

  test("a halted build closes a session that was never launched", async () => {
    const h = await setupLoop();
    h.sessions.decided = undefined;
    h.sessions.faults.fail("enqueue", 4);
    must(await h.dispatch());
    const session = await h.sessionOf();
    for (let retry = 0; retry < 3; retry++) {
      h.timers.runPending();
      await h.idle();
    }
    expect(await h.stateOf()).toBe("halted:internal-error@1");
    expect(h.sessions.stateOf(session)).toBe("closed");
    expect(h.sessions.rested).toEqual([]);
    await h.dispose();
  });

  test("Dispatch after a stop", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    const stopped = await h.sessionOf();
    await h.interrupt();
    must(await h.dispatch());
    const next = await h.sessionOf();
    expect(next).not.toBe(stopped);
    expect(await h.stateOf()).toBe("building@2");
    expect(implementers(h)[1]?.pin).toEqual({
      model: h.sessions.sessionOf(stopped).model!,
      effort: "high",
    });
    expect((await h.taskInputs(next))[0]?.text).toContain("Round 1, outcome: red");
    await h.dispose();
  });

  test("a handler of session.ended returns while the pool is held", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    const release = h.sessions.holdChain();
    h.sessions.set(session, { state: "closed", endReason: "closed" });
    await h.emit("session.ended", { sessionId: session, reason: "closed" });
    expect((await h.build())?.state).toMatchObject({ stop: "session-closed" });
    release();
    await h.idle();
    expect(await h.stateOf()).toBe("halted:session-closed@1");
    await h.dispose();
  });

  test("a dispatch before a pending rest ran does not rest the session", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.sessions.faults.fail("rest");
    h.units.scriptFinish(UNIT, red);
    h.units.patch(UNIT, { budget: 1 });
    await h.finishRound();
    expect((await h.build())?.release?.how).toBe("rest");
    const session = await h.sessionOf();
    h.units.patch(UNIT, { status: "ready" });
    must(await h.dispatch());
    h.timers.runPending();
    await h.idle();
    expect(h.sessions.rested).toEqual([]);
    expect(await h.sessionOf()).toBe(session);
    await h.dispose();
  });

  test("a rest of a busy session waits for its turn end", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    h.units.duringFinish = () => h.sessions.set(session, { state: "running" });
    await h.finishRound();
    expect((await h.build())?.release?.how).toBe("rest");
    h.sessions.endTurn(session);
    await h.idle();
    expect(h.sessions.rested).toEqual([session]);
    expect((await h.build())?.release).toBeUndefined();
    await h.dispose();
  });
});

describe("No model for a subagent", () => {
  test("No implementer model", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    h.sessions.block(session, "no-model");
    await h.idle();
    expect(await h.stateOf()).toBe("halted:no-model@1");
    expect(h.sessions.stateOf(session)).toBe("closed");
    expect((await h.build())?.release).toBeUndefined();
    expect((await h.mainInputs())[0]).toMatchObject({ class: "signal" });
    await h.dispose();
  });
});

describe("Stopping builds at the edges", () => {
  test("closing a change closes a session whose rest is still pending", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    h.units.duringFinish = () => h.sessions.set(session, { state: "running" });
    await h.finishRound();
    h.setChange({ stage: "closed" });
    await h.publish("change.abandoned", { changeId: CHANGE });
    expect(h.sessions.stateOf(session)).toBe("closed");
    expect(await h.build()).toMatchObject({ settled: true });
    expect((await h.build())?.release).toBeUndefined();
    await h.dispose();
  });

  test("a build stopped before its round opened a session closes the one it kept", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.endTurn();
    await h.endTurn();
    const session = await h.sessionOf();
    h.units.scriptStart(UNIT, { error: "cancelled" });
    h.units.patch(UNIT, { status: "ready" });
    must(await h.dispatch());
    await returnToDefine(h);
    await h.idle();
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    expect(h.sessions.stateOf(session)).toBe("closed");
    await h.dispose();
  });

  test("a halt before the fresh session of round four opens rests the earlier one", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    await h.redRound();
    const session = await h.sessionOf();
    h.units.duringFinish = () => h.units.faults.refuse("worktree", "workspace-failed");
    await h.redRound();
    expect(await h.stateOf()).toBe("halted:workspace-failed@4");
    expect(h.sessions.stateOf(session)).toBe("resting");
    await h.dispose();
  });
});

describe("a pending close", () => {
  test("is not downgraded to a rest by a later halt", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    const session = await h.sessionOf();
    h.sessions.faults.fail("close", 8);
    await h.interrupt();
    expect((await h.build())?.release?.how).toBe("close");
    must(await h.dispatch());
    for (let retry = 0; retry < 3; retry++) {
      h.timers.runPending();
      await h.idle();
    }
    expect(await h.stateOf()).toBe("halted:internal-error@2");
    expect((await h.build())?.release?.how).toBe("close");
    expect(h.sessions.rested).not.toContain(session);
    await h.dispose();
  });
});

describe("stops found on the way", () => {
  test("a dispatch after an amendment the loop has not handled opens a new session", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.finishRound();
    const old = await h.sessionOf();
    h.units.patch(UNIT, { digest: "d2", status: "ready" });
    must(await h.dispatch());
    expect(h.sessions.stateOf(old)).toBe("closed");
    expect(await h.sessionOf()).not.toBe(old);
    expect(await h.stateOf()).toBe("building@2");
    await h.dispose();
  });

  test("a closed session of a closed change stops the sibling builds too", async () => {
    const h = await both();
    h.setChange({ stage: "closed" });
    await h.sessions.close(await h.sessionOf(UNIT));
    await h.idle();
    expect(await h.stateOf(UNIT)).toBe("halted:change-closed@1");
    expect(await h.stateOf(API)).toBe("halted:change-closed@1");
    await h.dispose();
  });
});

describe("waiting and blocked launches", () => {
  test("a launch blocked for lack of a sandbox halts with no-sandbox", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.sessions.block(await h.sessionOf(), "no-sandbox");
    await h.idle();
    expect(await h.stateOf()).toBe("halted:no-sandbox@1");
    await h.dispose();
  });

  test("a turn that ends while the change is paused is answered after the resume", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.setChange({ paused: true });
    await h.endTurn();
    const session = await h.sessionOf();
    expect(h.sessions.inputsOf(session)).toHaveLength(1);
    h.setChange({});
    await h.publish("change.resumed", { changeId: CHANGE });
    expect(h.sessions.inputsOf(session).at(-1)?.key).toContain("remind");
    await h.dispose();
  });
});

describe("a stop that arrives during a dispatch", () => {
  test("an interrupt while the dispatch reads its facts halts the new build", async () => {
    const h = await setupLoop();
    const ofChange = h.units.ofChange.bind(h.units);
    h.units.ofChange = async (id) => {
      h.units.ofChange = ofChange;
      h.clock.advance(1000);
      h.setChange({ lastInterruptAt: h.clock.now() });
      h.clock.advance(1000);
      await h.emit("change.interrupted", { changeId: CHANGE });
      return ofChange(id);
    };
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("halted:interrupted@1");
    expect(implementers(h)).toEqual([]);
    await h.dispose();
  });
});

/** A building unit with a stop recorded that no step has carried out yet. */
async function stopRecorded() {
  const h = await setupLoop();
  must(await h.dispatch());
  const task = await h.taskOf();
  const session = await h.sessionOf();
  const build = await h.build();
  if (build === undefined || build.state.kind !== "building") throw new Error("not building");
  await h.repo.putBuild({ ...build, state: { ...build.state, stop: "interrupted" } });
  return { h, task, session };
}

describe("agent and main agent after a recorded stop", () => {
  test("a report is refused and stores nothing", async () => {
    const { h, task } = await stopRecorded();
    expect(codeOf(await h.service.submitReport(task, REPORT))).toBe("round-not-open");
    expect((await h.service.attempts(CHANGE))[0]?.report).toBeUndefined();
    await h.dispose();
  });

  test("a question is refused and does not wake the main session", async () => {
    const { h, task } = await stopRecorded();
    expect(codeOf(await h.service.askParent(task, "which field?"))).toBe("round-not-open");
    expect(await h.rawEffects()).toEqual([]);
    await h.dispose();
  });

  test("a note is refused and does not reach the implementer", async () => {
    const { h, session } = await stopRecorded();
    expect(codeOf(await h.service.sendNote(UNIT, "go on"))).toBe("round-not-open");
    expect(h.sessions.inputsOf(session)).toHaveLength(1);
    await h.dispose();
  });
});

/** A building unit whose turn-end step has thrown, so that a retry is armed. */
async function retryArmed() {
  const h = await setupLoop();
  must(await h.dispatch());
  h.sessions.faults.fail("isQuiet");
  await h.endTurn();
  expect(h.timers.pending()).toBe(1);
  return h;
}

describe("an armed retry", () => {
  test("does not delay an interrupt", async () => {
    const h = await retryArmed();
    await h.interrupt();
    expect(await h.stateOf()).toBe("halted:interrupted@1");
    await h.dispose();
  });

  test("does not delay a closed session", async () => {
    const h = await retryArmed();
    await h.sessions.close(await h.sessionOf());
    await h.idle();
    expect(await h.stateOf()).toBe("halted:session-closed@1");
    await h.dispose();
  });

  test("does not delay a blocked launch", async () => {
    const h = await retryArmed();
    h.sessions.block(await h.sessionOf(), "no-model");
    await h.idle();
    expect(await h.stateOf()).toBe("halted:no-model@1");
    await h.dispose();
  });

  test("does not delay a new dispatch, which counts its failures afresh", async () => {
    const h = await setupLoop();
    h.sessions.faults.fail("open", 3);
    must(await h.dispatch());
    h.timers.runPending();
    await h.idle();
    h.timers.runPending();
    await h.idle();
    expect(h.timers.delays).toEqual([1000, 5000, 30_000]);
    const build = await h.build();
    if (build === undefined) throw new Error("no build");
    const halted = { kind: "halted", round: 1, reason: "no-report", at: h.clock.now() } as const;
    await h.repo.putBuild({ ...build, state: halted });
    h.sessions.faults.fail("open");
    must(await h.dispatch());
    expect(h.timers.delays).toEqual([1000, 5000, 30_000, 1000]);
    await h.dispose();
  });
});
