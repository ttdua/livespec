import { describe, expect, test } from "bun:test";
import type { SessionId } from "@livespec/contracts";
import { unitDone, unitsOf } from "./scenarios.ts";
import { CHANGE, MAIN, PROJECT, UNIT, loopReceipt, loopUnit } from "../testing/builders.ts";
import {
  API,
  apiUnit,
  codeOf,
  implementers,
  modelOf,
  must,
  setupLoop,
  type Loop,
} from "./test-support.ts";

const noteOf = (key: string) =>
  ({ projectId: PROJECT, class: "instruction", text: key, key }) as const;

/** Runs rounds 1 to 4 red; `before` changes the session of round 4 before round 5 takes it. */
async function roundFive(before: (h: Loop, session: SessionId) => unknown) {
  const h = await setupLoop();
  must(await h.dispatch());
  for (let round = 1; round <= 3; round++) await h.redRound();
  const session = await h.sessionOf();
  h.units.duringFinish = async () => {
    h.units.duringFinish = undefined;
    await before(h, session);
  };
  await h.redRound();
  return { h, session };
}

/** Round 5 waits: its session runs a turn on a note. */
const waitingRoundFive = () => roundFive((h, s) => h.sessions.enqueue(s, noteOf("queued-note")));

describe("Dispatching a unit", () => {
  test("Unit dispatched", async () => {
    const h = await setupLoop();
    const released = Promise.withResolvers<void>();
    h.units.duringStart = () => released.promise;
    h.clock.advance(1000);
    const result = await h.service.dispatchUnit(CHANGE, UNIT);
    expect(must(result)).toEqual({ unitId: UNIT, round: 1 });
    expect((await h.units.ofChange(CHANGE))[0]!.receipts).toEqual([]);
    released.resolve();
    await h.idle();
    expect((await h.units.ofChange(CHANGE))[0]!.receipts).toMatchObject([{ kind: "start" }]);
    expect(implementers(h)).toHaveLength(1);
    expect(implementers(h)[0]).toMatchObject({ role: "implementer", cwd: "/work/form" });
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    await h.dispose();
  });

  test("Refusals store nothing", async () => {
    const h = await setupLoop(
      unitsOf(
        { buildMode: "inline" },
        { status: "done" },
        { depsDone: false, status: "blocked" },
        {},
      ),
    );
    const [inline, done, blocked, active] = h.unitIds;
    must(await h.dispatch(active));
    expect(codeOf(await h.dispatch(inline))).toBe("inline-unit");
    expect(codeOf(await h.dispatch(active))).toBe("build-active");
    expect(codeOf(await h.dispatch(done))).toBe("unit-done");
    expect(codeOf(await h.dispatch(blocked))).toBe("unit-blocked");
    expect(implementers(h)).toHaveLength(1);
    expect(await h.build(inline)).toBeUndefined();
    await h.dispose();
  });

  test("the refusals of the change and the unit are checked in order", async () => {
    const h = await setupLoop([loopUnit({ dropped: true, buildMode: "inline" })]);
    h.setChange({ stage: "closed", paused: true });
    expect(codeOf(await h.dispatch())).toBe("change-not-active");
    h.setChange({ paused: true, phase: { id: "plan", kind: "plan", iteration: 1 } });
    expect(codeOf(await h.dispatch())).toBe("change-paused");
    h.setChange({ phase: { id: "plan", kind: "plan", iteration: 1 } });
    expect(codeOf(await h.dispatch())).toBe("wrong-phase");
    h.setChange({});
    expect(codeOf(await h.dispatch(API))).toBe("unit-not-found");
    expect(codeOf(await h.dispatch())).toBe("unit-dropped");
    await h.dispose();
  });

  test("Stuck unit raises its request", async () => {
    const h = await setupLoop([loopUnit({ status: "stuck", roundsUsed: 5 })]);
    expect(codeOf(await h.dispatch())).toBe("unit-stuck");
    expect([...h.units.stuckRaised]).toEqual([UNIT]);
    await h.dispose();
  });

  test("Reopened unit", async () => {
    const h = await setupLoop([unitDone({ status: "reopened" })]);
    expect(must(await h.dispatch()).round).toBe(2);
    await h.dispose();
  });

  test("two dispatches of one unit at once give one build", async () => {
    const h = await setupLoop();
    h.clock.advance(1000);
    const results = await Promise.all([
      h.service.dispatchUnit(CHANGE, UNIT),
      h.service.dispatchUnit(CHANGE, UNIT),
    ]);
    await h.idle();
    expect(results.map(codeOf).toSorted()).toEqual(["build-active", "ok"]);
    expect((await h.build())?.run).toBe(1);
    expect(implementers(h)).toHaveLength(1);
    await h.dispose();
  });
});

describe("Round number", () => {
  test("Round follows the receipts", async () => {
    const h = await setupLoop([
      loopUnit({
        roundsUsed: 2,
        receipts: [loopReceipt({ seq: 2, round: 1 }), loopReceipt({ seq: 4, round: 2 })],
      }),
    ]);
    expect(must(await h.dispatch()).round).toBe(3);
    await h.finishRound();
    expect((await h.units.ofChange(CHANGE))[0]!.receipts.at(-1)?.round).toBe(3);
    await h.dispose();
  });

  test("Budget restart", async () => {
    const h = await setupLoop([
      loopUnit({ budgetFrom: 10, roundsUsed: 0, receipts: [loopReceipt({ seq: 10, round: 5 })] }),
    ]);
    expect(must(await h.dispatch()).round).toBe(1);
    await h.dispose();
  });
});

describe("Starting a round", () => {
  test("Green before any work", async () => {
    const h = await setupLoop();
    h.units.scriptStart(UNIT, { error: "green-at-start" });
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("halted:green-at-start@1");
    expect(implementers(h)).toHaveLength(0);
    expect(await h.mainInputs()).toMatchObject([{ class: "signal" }]);
    expect((await h.mainInputs())[0]?.text).toContain("green-at-start");
    await h.dispose();
  });

  test("Environment repaired", async () => {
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
    const taskCount = async () => (await h.taskInputs(await h.sessionOf())).length;
    const before = await taskCount();
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("green@2");
    expect(await taskCount()).toBe(before);
    expect(implementers(h)).toHaveLength(1);
    await h.dispose();
  });

  test("Contract changed after the start receipt", async () => {
    const h = await setupLoop([
      loopUnit({
        digest: "d2",
        receipts: [loopReceipt({ seq: 1, kind: "start", digest: "d1" })],
      }),
    ]);
    const receiptsAtTask: number[] = [];
    h.units.duringStart = () => void receiptsAtTask.push(implementers(h).length);
    must(await h.dispatch());
    expect(receiptsAtTask).toEqual([0]);
    expect((await h.units.ofChange(CHANGE))[0]!.receipts).toMatchObject([
      { seq: 1 },
      { seq: 2, kind: "start", digest: "d2" },
    ]);
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    await h.dispose();
  });

  test("Stopped during the start receipt", async () => {
    const h = await setupLoop();
    h.units.duringStart = async () => {
      h.clock.advance(1000);
      h.setChange({ lastInterruptAt: h.clock.now() });
      await h.emit("change.interrupted", { changeId: CHANGE });
    };
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("halted:interrupted@1");
    expect(implementers(h)).toHaveLength(0);
    await h.dispose();
  });

  test("a start refused because of a stop halts with the stop reason", async () => {
    const h = await setupLoop();
    h.units.duringStart = () =>
      h.setChange({ phase: { id: "define", kind: "specify", iteration: 2 } });
    h.units.scriptStart(UNIT, { error: "wrong-phase" });
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    await h.dispose();
  });

  test("a cancelled start leaves the build starting", async () => {
    const h = await setupLoop();
    h.units.scriptStart(UNIT, { error: "cancelled" });
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("starting@1");
    await h.dispose();
  });

  test("Paused between rounds", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    h.units.duringFinish = () => h.setChange({ paused: true });
    await h.redRound();
    expect(await h.stateOf()).toBe("starting@3");
    const session = await h.sessionOf();
    expect(await h.taskInputs(session)).toHaveLength(2);
    h.units.duringFinish = undefined;
    h.setChange({});
    await h.publish("change.resumed", { changeId: CHANGE });
    expect(await h.stateOf()).toBe("building@3");
    expect(await h.taskInputs(session)).toHaveLength(3);
    await h.dispose();
  });
});

describe("Session, model and effort per round", () => {
  test("Five red rounds", async () => {
    const h = await setupLoop();
    const effortAtTask: (string | undefined)[] = [];
    h.sessions.onInput = (s) => {
      if (s !== MAIN) effortAtTask.push(h.sessions.sessionOf(s).effort);
    };
    must(await h.dispatch());
    for (let round = 1; round <= 3; round++) {
      if (round === 3) h.decide(modelOf("m2"), "deep");
      await h.redRound();
    }
    expect(await h.stateOf()).toBe("building@4");
    await h.redRound();
    expect(await h.stateOf()).toBe("building@5");
    const fifth = await h.sessionOf();
    expect(h.sessions.efforts).toEqual([{ sessionId: fifth, fixRound: 5 }]);
    expect((await h.taskInputs(fifth)).length).toBe(2);
    expect(effortAtTask).toEqual(["high", "high", "high", "high", "max"]);
    await h.redRound();
    expect(await h.stateOf()).toBe("stuck@5");
    expect(implementers(h)).toHaveLength(2);
    const attempts = await h.service.attempts(CHANGE);
    const [first] = implementers(h);
    expect(attempts.map((a) => a.sessionId)).toEqual([
      first!.id,
      first!.id,
      first!.id,
      fifth,
      fifth,
    ]);
    expect(await h.modelsOf(attempts.map((a) => a.taskId))).toEqual(["m1", "m1", "m1", "m2", "m2"]);
    expect(h.sessions.stateOf(first!.id)).toBe("closed");
    await h.dispose();
  });

  test("Model without max", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    for (let round = 1; round <= 3; round++) await h.redRound();
    h.sessions.highest = "xhigh";
    await h.redRound();
    expect(h.sessions.sessionOf(await h.sessionOf()).effort).toBe("xhigh");
    await h.dispose();
  });

  test("a refused effort leaves the round going at the current one, and is logged", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    for (let round = 1; round <= 3; round++) await h.redRound();
    h.sessions.faults.refuse("setFixRoundEffort", "unavailable");
    await h.redRound();
    const session = await h.sessionOf();
    expect(await h.stateOf()).toBe("building@5");
    expect((await h.taskInputs(session)).length).toBe(2);
    expect(h.sessions.sessionOf(session).effort).toBe("high");
    expect(h.logger.logs.some((l) => l.msg === "fix round effort not set")).toBe(true);
    await h.dispose();
  });

  test("Round five on a busy session", async () => {
    const { h, session } = await waitingRoundFive();
    expect(await h.stateOf()).toBe("building@5");
    expect(h.sessions.efforts).toEqual([]);
    expect(await h.taskInputs(session)).toHaveLength(1);
    const effortAtTask: (string | undefined)[] = [];
    h.sessions.onInput = (s) => effortAtTask.push(h.sessions.sessionOf(s).effort);
    await h.endTurn();
    expect(h.sessions.efforts).toEqual([{ sessionId: session, fixRound: 5 }]);
    expect(effortAtTask).toEqual(["max"]);
    expect(await h.taskInputs(session)).toHaveLength(2);
    expect(h.logger.logs.some((l) => l.msg === "fix round effort not set")).toBe(false);
    await h.dispose();
  });

  test("Round five on a session that is launching", async () => {
    const { h, session: lost } = await waitingRoundFive();
    await h.stop();
    const session = await h.succeed(lost);
    h.sessions.set(session, { state: "pending" });
    await h.boot();
    expect(await h.taskInputs(session)).toEqual([]);
    h.sessions.set(session, { state: "idle" });
    const created = { sessionId: session, role: "implementer", model: modelOf("m1") };
    await h.publish("session.created", { ...created, effort: "high" });
    expect(h.sessions.efforts).toEqual([{ sessionId: session, fixRound: 5 }]);
    expect(await h.taskInputs(session)).toHaveLength(1);
    await h.dispose();
  });

  test("a stop wins over the wait for a busy session", async () => {
    const { h, session } = await waitingRoundFive();
    await h.interrupt();
    expect(await h.stateOf()).toBe("halted:interrupted@5");
    expect(await h.taskInputs(session)).toHaveLength(1);
    await h.dispose();
  });

  test("a pause outlasts the turn a busy session was waited for", async () => {
    const { h, session } = await waitingRoundFive();
    h.setChange({ paused: true });
    await h.endTurn();
    expect(h.sessions.efforts).toEqual([]);
    expect(await h.taskInputs(session)).toHaveLength(1);
    h.setChange({});
    await h.publish("change.resumed", { changeId: CHANGE });
    expect(h.sessions.efforts).toHaveLength(1);
    expect(await h.taskInputs(session)).toHaveLength(2);
    await h.dispose();
  });

  test("a busy session that dies is replaced at the highest level", async () => {
    const { h, session } = await waitingRoundFive();
    h.sessions.die(session);
    await h.idle();
    expect(implementers(h).at(-1)).toMatchObject({ follows: session, pin: { effort: "max" } });
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    await h.dispose();
  });

  test("Larger budget of a pack", async () => {
    const h = await setupLoop([loopUnit({ budget: 7 })]);
    must(await h.dispatch());
    for (let round = 1; round <= 6; round++) await h.redRound();
    expect(await h.stateOf()).toBe("building@7");
    expect(implementers(h)).toHaveLength(2);
    expect(h.sessions.efforts.map((e) => e.sessionId)).toEqual(
      Array.from({ length: 3 }, () => implementers(h)[1]!.id),
    );
    expect(await h.stateOf()).toBe("building@7");
    await h.dispose();
  });

  test("Round four without a session", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    await h.redRound();
    h.units.scriptFinish(UNIT, {
      receipt: {
        outcome: "red",
        run: { outcome: "green", outputTail: "" },
        merge: { sha: "m1" },
        changeRun: { outcome: "cannot-run", outputTail: "" },
      },
    });
    await h.finishRound();
    h.units.scriptFinish(UNIT, { receipt: { outcome: "red" } });
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("building@5");
    expect(implementers(h)[1]).toMatchObject({
      attempt: 5,
      work: { fixRound: 4, previousTier: "broad" },
      pin: { effort: "max" },
    });
    expect(implementers(h)[1]?.pin?.model).toBeUndefined();
    await h.dispose();
  });

  test("Round four dispatched again", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    await h.redRound();
    h.decide(modelOf("m2"), "deep");
    await h.redRound();
    await h.interrupt();
    expect(await h.stateOf()).toBe("halted:interrupted@4");
    h.decide(modelOf("m3"), "frontier");
    must(await h.dispatch());
    expect(implementers(h)).toHaveLength(3);
    expect(implementers(h)[2]).toMatchObject({
      attempt: 4,
      work: { fixRound: 4 },
      pin: { model: modelOf("m2"), effort: "high" },
    });
    await h.dispose();
  });

  test("Round four knows the history", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    for (let round = 1; round <= 3; round++) await h.redRound();
    expect(implementers(h)[1]).toMatchObject({
      attempt: 4,
      follows: implementers(h)[0]!.id,
      triedModels: [modelOf("m1")],
      work: { fixRound: 4, previousTier: "broad" },
    });
    await h.dispose();
  });

  test("a budget restart opens a new session and closes the earlier one", async () => {
    const h = await setupLoop([loopUnit({ budget: 1 })]);
    must(await h.dispatch());
    await h.redRound();
    const first = implementers(h)[0]!.id;
    h.units.patch(UNIT, { status: "ready", budgetFrom: 2, roundsUsed: 0 });
    must(await h.dispatch());
    expect(implementers(h)).toHaveLength(2);
    expect(implementers(h)[1]?.pin).toBeUndefined();
    expect(h.sessions.stateOf(first)).toBe("closed");
    await h.dispose();
  });
});

describe("Lost implementer session", () => {
  test("Implementer dies in round 2", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    const dead = await h.sessionOf();
    h.sessions.die(dead);
    await h.idle();
    const next = await h.sessionOf();
    expect(next).not.toBe(dead);
    expect(implementers(h)[1]).toMatchObject({
      follows: dead,
      pin: { model: modelOf("m1"), effort: "high" },
    });
    const task = (await h.taskInputs(next))[0]?.text;
    expect(task).toContain("2 of 5");
    expect(task).toContain("Round 1, outcome: red");
    await h.redRound();
    expect(await h.stateOf()).toBe("building@3");
    await h.dispose();
  });

  test("Round four session dies in round five", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    await h.redRound();
    h.decide(modelOf("m2"), "deep");
    await h.redRound();
    await h.redRound();
    h.sessions.die(await h.sessionOf());
    await h.idle();
    expect(implementers(h)[2]).toMatchObject({
      attempt: 5,
      pin: { model: modelOf("m2"), effort: "max" },
    });
    expect(h.sessions.sessionOf(implementers(h)[2]!.id).effort).toBe("max");
    await h.dispose();
  });

  test("Repeated deaths halt", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    for (let death = 0; death < 4; death++) {
      h.sessions.die(await h.sessionOf());
      await h.idle();
    }
    expect(implementers(h)).toHaveLength(4);
    expect(await h.stateOf()).toBe("halted:session-lost@1");
    expect((await h.mainInputs())[0]?.text).toContain("session-lost");
    await h.dispose();
  });

  test("Unread note reaches the replacement", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const dead = await h.sessionOf();
    must(await h.service.sendNote(UNIT, "use the shared cap"));
    h.sessions.die(dead);
    await h.idle();
    const next = await h.sessionOf();
    expect(next).not.toBe(dead);
    expect(h.sessions.inputsOf(next).map((i) => i.key)).toEqual([
      expect.stringContaining("fix-loop:note:"),
      expect.stringContaining("fix-loop:task:"),
    ]);
    await h.dispose();
  });

  test("the end of a session with a successor for its task stops no build", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const first = await h.sessionOf();
    const successor = await h.succeed(first);
    h.sessions.set(first, { state: "closed", endReason: "closed" });
    await h.publish("session.ended", { sessionId: first, reason: "closed" });
    expect(await h.stateOf()).toBe("building@1");
    await h.restart();
    expect(await h.stateOf()).toBe("building@1");
    expect(await h.taskInputs(successor)).toHaveLength(1);
    await h.sessions.close(successor);
    await h.idle();
    expect(await h.stateOf()).toBe("halted:session-closed@1");
    await h.dispose();
  });

  test("New dispatch starts clean", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    must(await h.service.sendNote(UNIT, "use the shared cap"));
    await h.interrupt();
    must(await h.dispatch());
    const [first, second] = implementers(h);
    expect(first).not.toHaveProperty("follows");
    expect(second).not.toHaveProperty("follows");
    expect(h.sessions.inputsOf(second!.id).map((i) => i.key)).toEqual([
      expect.stringContaining("fix-loop:task:"),
    ]);
    await h.dispose();
  });

  test("a change that closes while the session is opened stops the build", async () => {
    const h = await setupLoop();
    h.sessions.faults.refuse("open", "work-closed");
    const release = h.sessions.holdChain("open");
    const dispatching = h.dispatch();
    await h.turns();
    h.setChange({ stage: "closed" });
    release();
    must(await dispatching);
    expect(await h.stateOf()).toBe("halted:change-closed@1");
    expect(h.timers.delays).toEqual([]);
    await h.dispose();
  });

  test("Successor of a starting session is kept", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const first = await h.sessionOf();
    await h.stop();
    const successor = await h.succeed(first);
    expect(await h.taskInputs(successor)).toHaveLength(1);
    await h.boot();
    expect(implementers(h)).toHaveLength(2);
    expect(await h.sessionOf()).toBe(successor);
    expect(await h.taskInputs(successor)).toHaveLength(1);
    await h.dispose();
  });

  test("a session that never got a model is replaced by one decided normally", async () => {
    const h = await setupLoop();
    h.sessions.decided = undefined;
    must(await h.dispatch());
    h.sessions.block(await h.sessionOf(), "no-model");
    await h.idle();
    h.decide(modelOf("m2"), "broad");
    must(await h.dispatch());
    expect(implementers(h)).toHaveLength(2);
    expect(implementers(h)[1]?.pin).toBeUndefined();
    expect(h.sessions.sessionOf(await h.sessionOf()).model).toEqual(modelOf("m2"));
    await h.dispose();
  });

  test("a session that cannot be reattached is replaced on the same model and effort", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const first = await h.sessionOf();
    h.sessions.faults.refuse("reattach", "unavailable");
    h.units.duringFinish = () => h.sessions.set(first, { state: "resting" });
    await h.redRound();
    const second = await h.sessionOf();
    expect(second).not.toBe(first);
    expect(implementers(h)[1]).toMatchObject({ pin: { model: modelOf("m1"), effort: "high" } });
    expect(h.sessions.stateOf(first)).toBe("closed");
    expect(await h.stateOf()).toBe("building@2");
    await h.dispose();
  });
});

describe("Implementer launch facts", () => {
  test("Brief of a retry", async () => {
    const h = await setupLoop([loopUnit({ difficulty: "high" })]);
    must(await h.dispatch());
    for (let round = 1; round <= 3; round++) await h.redRound();
    expect(implementers(h)[1]).toMatchObject({
      work: { fixRound: 4, difficulty: "high", files: ["src/form.ts"] },
      brief: {
        kind: "implementer",
        title: "form",
        files: ["src/form.ts"],
        lastFailure: "1 failing",
      },
      unitId: UNIT,
    });
    await h.dispose();
  });

  test("two units of one change each get their own session", async () => {
    const h = await setupLoop([loopUnit(), apiUnit()]);
    must(await h.dispatch(UNIT));
    must(await h.dispatch(API));
    expect(implementers(h).map((r) => r.unitId)).toEqual([UNIT, API]);
    await h.dispose();
  });
});
