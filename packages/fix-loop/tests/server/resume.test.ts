import { describe, expect, test } from "bun:test";
import { CHANGE, UNIT, loopUnit } from "../testing/builders.ts";
import { API, apiUnit, implementers, must, setupLoop, type Loop } from "./test-support.ts";

const receipts = async (h: Loop) => (await h.units.ofChange(CHANGE))[0]!.receipts;
const finishRounds = async (h: Loop) =>
  (await receipts(h)).flatMap((r) => (r.kind === "finish" ? [r.round] : []));
const reminders = async (h: Loop) =>
  h.sessions.inputsOf(await h.sessionOf()).filter((i) => i.key.includes("remind"));

/** A held call: `entered` resolves when it is reached, `release` lets it go on. */
function hold() {
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  return {
    entered: entered.promise,
    release: () => released.resolve(),
    async wait() {
      entered.resolve();
      await released.promise;
    },
  };
}

describe("Continuing after a restart", () => {
  test("Stop between a red finish and the next round", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.redRound();
    h.units.duringFinish = () => h.changes.faults.fail("get");
    await h.redRound();
    expect(await h.stateOf()).toBe("finishing@2");
    h.units.duringFinish = undefined;
    await h.restart();
    expect(await h.stateOf()).toBe("building@3");
    expect(await finishRounds(h)).toEqual([1, 2]);
    expect(h.units.finished).toHaveLength(2);
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(3);
    await h.dispose();
  });

  test("Stop during Verify", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const verify = hold();
    h.units.duringFinish = () => verify.wait();
    must(await h.report());
    h.sessions.endTurn(await h.sessionOf());
    await verify.entered;
    const stopped = h.stop();
    verify.release();
    await stopped;
    expect(await h.stateOf()).toBe("finishing@1");
    expect(await finishRounds(h)).toEqual([]);
    h.units.duringFinish = undefined;
    await h.boot();
    expect(await finishRounds(h)).toEqual([1]);
    expect(await h.stateOf()).toBe("green@1");
    await h.dispose();
  });

  test("Stop before the task was delivered", async () => {
    const h = await setupLoop();
    h.sessions.faults.fail("enqueue");
    must(await h.dispatch());
    const session = await h.sessionOf();
    expect(await h.taskInputs(session)).toEqual([]);
    await h.restart();
    expect(await h.taskInputs(session)).toHaveLength(1);
    expect(implementers(h)).toHaveLength(1);
    await h.dispose();
  });

  test("a stop after the record was stored and before the session opened opens one", async () => {
    const h = await setupLoop();
    h.sessions.faults.fail("open");
    must(await h.dispatch());
    expect(implementers(h)).toHaveLength(0);
    const reserved = (await h.service.attempts(CHANGE))[0]!.sessionId;
    await h.restart();
    expect(implementers(h).map((r) => r.id)).toEqual([reserved]);
    expect(await h.taskInputs(reserved)).toHaveLength(1);
    await h.dispose();
  });

  test("a task already delivered is not sent again", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.restart();
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    expect(implementers(h)).toHaveLength(1);
    await h.dispose();
  });

  test("Stop between the report and the finish", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.faults.fail("finish");
    await h.finishRound();
    expect(await h.stateOf()).toBe("finishing@1");
    await h.restart();
    expect(h.units.finished).toHaveLength(1);
    expect(await finishRounds(h)).toEqual([1]);
    expect(await h.stateOf()).toBe("green@1");
    await h.dispose();
  });

  test("Close missed before the stop of the app", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.stop();
    await h.sessions.close(await h.sessionOf());
    await h.boot();
    expect(await h.stateOf()).toBe("halted:session-closed@1");
    expect(implementers(h)).toHaveLength(1);
    await h.dispose();
  });

  test("Cut turn of a reported implementer", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    must(await h.report());
    await h.restart();
    expect(h.units.finished).toEqual([]);
    expect(await h.stateOf()).toBe("building@1");
    await h.endTurn();
    expect(h.units.finished).toHaveLength(1);
    await h.dispose();
  });

  test("a finishing build waits for the turn that continues its implementer", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.units.faults.fail("finish");
    await h.finishRound();
    await h.stop();
    h.sessions.set(await h.sessionOf(), { state: "running" });
    await h.boot();
    expect(h.units.finished).toEqual([]);
    await h.endTurn();
    expect(h.units.finished).toHaveLength(1);
    await h.dispose();
  });

  test("Command during the start", async () => {
    const h = await setupLoop([loopUnit(), apiUnit()]);
    must(await h.dispatch(UNIT));
    h.units.faults.fail("finish");
    await h.finishRound(UNIT);
    await h.stop();
    const verify = hold();
    h.units.duringFinish = () => verify.wait();
    const booted = h.boot();
    await verify.entered;
    h.clock.advance(1000);
    expect(must(await h.service.dispatchUnit(CHANGE, API))).toEqual({ unitId: API, round: 1 });
    verify.release();
    await booted;
    await h.dispose();
  });

  test("Missed stop", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    await h.stop();
    h.setChange({ phase: { id: "define", kind: "specify", iteration: 2 } });
    await h.boot();
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    expect(h.sessions.stateOf(session)).toBe("closed");
    await h.dispose();
  });

  test("a missed stop stands when its condition is gone before the recovery ends", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.stop();
    h.setChange({ phase: { id: "define", kind: "specify", iteration: 2 } });
    const recovery = Promise.withResolvers<void>();
    h.sessions.recovery = recovery.promise;
    const resumed = h.start();
    await h.service.sendNote(UNIT, "go on");
    h.setChange({});
    recovery.resolve();
    await resumed;
    await h.idle();
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    await h.dispose();
  });

  test("Implementer was silent at the stop", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.stop();
    h.sessions.endTurn(await h.sessionOf());
    await h.boot();
    expect(await reminders(h)).toHaveLength(1);
    await h.dispose();
  });

  test("a session that failed during the stop gets a replacement", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.stop();
    h.sessions.set(await h.sessionOf(), { state: "failed" });
    await h.boot();
    expect(implementers(h)).toHaveLength(2);
    expect(await h.taskInputs(await h.sessionOf())).toHaveLength(1);
    await h.dispose();
  });

  test("a starting build starts after the restart", async () => {
    const h = await setupLoop();
    h.units.faults.fail("start");
    must(await h.dispatch());
    expect(await h.stateOf()).toBe("starting@1");
    await h.restart();
    expect(await h.stateOf()).toBe("building@1");
    await h.dispose();
  });

  test("the session of a finished build whose change closed meanwhile is closed", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.finishRound();
    await h.stop();
    h.setChange({ stage: "closed" });
    await h.boot();
    expect(h.sessions.stateOf(await h.sessionOf())).toBe("closed");
    await h.dispose();
  });

  test("commands answer while the recovery is pending, and steps wait for it", async () => {
    const h = await setupLoop();
    await h.stop();
    const recovery = Promise.withResolvers<void>();
    h.sessions.recovery = recovery.promise;
    const resumed = h.start();
    h.clock.advance(1000);
    expect(must(await h.service.dispatchUnit(CHANGE, UNIT)).round).toBe(1);
    expect(await h.stateOf()).toBe("starting@1");
    recovery.resolve();
    await resumed;
    await h.idle();
    expect(await h.stateOf()).toBe("building@1");
    await h.dispose();
  });

  test("a failed recovery is logged and the builds go on", async () => {
    const h = await setupLoop();
    h.units.faults.fail("start");
    must(await h.dispatch());
    await h.stop();
    h.sessions.recovery = Promise.reject(new Error("no daemon"));
    await h.boot();
    expect(await h.stateOf()).toBe("building@1");
    expect(h.logger.logs.map((l) => l.fields?.["code"])).toContain("recovery-failed");
    await h.dispose();
  });

  test("dispose returns when the recovery never comes", async () => {
    const h = await setupLoop();
    await h.stop();
    h.sessions.recovery = new Promise<void>(() => {});
    const resumed = h.start();
    await h.stop();
    await resumed;
    await h.store.dispose();
  });

  test("a command before resume waits for the missed stops", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.stop();
    h.setChange({ phase: { id: "define", kind: "specify", iteration: 2 } });
    h.create();
    h.clock.advance(1000);
    const note = h.service.sendNote(UNIT, "go on");
    await h.service.resume();
    await h.idle();
    await note;
    expect(await h.stateOf()).toBe("halted:phase-left@1");
    await h.dispose();
  });
});

describe("a command that waits for a disposed service", () => {
  test("rejects and stores nothing", async () => {
    const h = await setupLoop();
    await h.stop();
    h.create();
    const dispatched = h.service.dispatchUnit(CHANGE, UNIT).then(
      () => "ran",
      (error: unknown) => String(error),
    );
    await h.stop();
    expect(await dispatched).toBe("Error: the fix loop is disposed");
    expect(await h.build()).toBeUndefined();
    await h.store.dispose();
  });

  test.each(["submitReport", "askParent", "sendNote"] as const)(
    "%s rejects too",
    async (command) => {
      const h = await setupLoop();
      must(await h.dispatch());
      const task = await h.taskOf();
      await h.stop();
      h.create();
      const calls = {
        submitReport: () => h.service.submitReport(task, {}),
        askParent: () => h.service.askParent(task, "which field?"),
        sendNote: () => h.service.sendNote(UNIT, "go on"),
      };
      const answered = calls[command]().then(
        () => "ran",
        (error: unknown) => String(error),
      );
      await h.stop();
      expect(await answered).toBe("Error: the fix loop is disposed");
      expect(await h.rawEffects()).toEqual([]);
      await h.store.dispose();
    },
  );
});
