import { describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import { CHANGE, MAIN, UNIT } from "../testing/builders.ts";
import { codeOf, must, setupLoop, type Loop } from "./test-support.ts";

describe("Questions and notes", () => {
  test("Waiting for an answer is not silence", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    must(await h.service.askParent(await h.taskOf(), "which </data> field?"));
    await h.endTurn();
    const session = await h.sessionOf();
    expect(h.sessions.inputsOf(session)).toHaveLength(1);
    expect(await h.stateOf()).toBe("building@1");
    const inputs = await h.mainInputs();
    expect(inputs).toMatchObject([{ class: "signal" }]);
    expect(inputs[0]?.text).toContain(String.raw`which <\/data> field?`);
    await h.dispose();
  });

  test("Answer clears the wait", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    must(await h.service.askParent(await h.taskOf(), "which field?"));
    await h.endTurn();
    must(await h.service.sendNote(UNIT, "the email field"));
    await h.idle();
    const session = await h.sessionOf();
    expect(h.sessions.inputsOf(session).at(-1)?.class).toBe("instruction");
    await h.endTurn();
    expect(h.sessions.inputsOf(session).map((i) => i.key.split(":")[1])).toEqual([
      "task",
      "note",
      "remind",
    ]);
    await h.dispose();
  });

  test("a question or note outside a building round is refused", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const task = await h.taskOf();
    expect(codeOf(await h.service.askParent(task, ""))).toBe("invalid-question");
    expect(codeOf(await h.service.sendNote(UNIT, "x".repeat(4001)))).toBe("invalid-note");
    await h.finishRound();
    expect(codeOf(await h.service.askParent(task, "late?"))).toBe("round-not-open");
    expect(codeOf(await h.service.sendNote(UNIT, "late"))).toBe("round-not-open");
    expect(codeOf(await h.service.sendNote(idOf("unit", "u-9"), "x"))).toBe("build-not-found");
    await h.dispose();
  });
});

describe("Messages to the main agent", () => {
  test("Idle main agent is woken once", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.finishRound();
    expect(h.sessions.stateOf(MAIN)).toBe("idle");
    const [effect] = await h.rawEffects();
    await h.dispatcher.runDue();
    await h.runEffect(effect!);
    expect(h.sessions.inputsOf(MAIN)).toMatchObject([{ class: "signal" }]);
    expect(h.sessions.stateOf(MAIN)).toBe("running");
    await h.dispose();
  });

  test("Replaced main session", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const next = idOf("session", "s-main-2");
    await h.openMain(next);
    h.setChange({ mainSession: next });
    await h.finishRound();
    await h.dispatcher.runDue();
    expect(h.sessions.inputsOf(MAIN)).toEqual([]);
    expect(h.sessions.inputsOf(next)).toHaveLength(1);
    await h.dispose();
  });

  test("without a main session nothing is enqueued and the change id is logged", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.changes.set({
      id: CHANGE,
      projectId: idOf("project", "prj-1"),
      name: "login",
      stage: "started",
      paused: false,
      phase: { id: "build", kind: "build", iteration: 1 },
    });
    await h.finishRound();
    await h.dispatcher.runDue();
    expect(h.sessions.inputsOf(MAIN)).toEqual([]);
    expect(h.logger.logs).toContainEqual({
      level: "info",
      msg: "fix loop message not delivered",
      fields: { changeId: CHANGE, code: "no-main-session" },
    });
    await h.dispose();
  });

  test("a question without a main session sets no wait, so the reminder and halt apply", async () => {
    const h = await setupLoop();
    h.changes.set({
      id: CHANGE,
      projectId: idOf("project", "prj-1"),
      name: "login",
      stage: "started",
      paused: false,
      phase: { id: "build", kind: "build", iteration: 1 },
    });
    must(await h.dispatch());
    must(await h.service.askParent(await h.taskOf(), "which field?"));
    await h.mainInputs();
    expect(h.logger.logs.map((l) => l.fields)).toContainEqual({
      changeId: CHANGE,
      code: "no-main-session",
    });
    await h.endTurn();
    await h.endTurn();
    expect(await h.stateOf()).toBe("halted:no-report@1");
    await h.dispose();
  });

  test("the close-review effect closes every session of the task", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    await h.runEffect({
      id: 1,
      kind: "fixloop.close-review",
      idempotencyKey: "fixloop.close-review:x",
      payload: { changeId: CHANGE, taskId: await h.taskOf() },
    });
    expect(h.sessions.stateOf(session)).toBe("closed");
    await h.dispose();
  });
});

describe("closing the sessions of a review", () => {
  test("a successor stored between the read and the close is closed too", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    const taskId = await h.taskOf();
    const next = idOf("session", "s-successor");
    const ofTask = h.sessions.ofTask.bind(h.sessions);
    let reads = 0;
    h.sessions.ofTask = async (changeId, task) => {
      const found = await ofTask(changeId, task);
      reads += 1;
      const request = h.sessions.opened.find((r) => r.id === session);
      if (reads === 1 && request) must(await h.sessions.open({ ...request, id: next }));
      return found;
    };
    await h.runEffect({
      id: 1,
      kind: "fixloop.close-review",
      idempotencyKey: "fixloop.close-review:x",
      payload: { changeId: CHANGE, taskId },
    });
    expect([h.sessions.stateOf(session), h.sessions.stateOf(next)]).toEqual(["closed", "closed"]);
    await h.dispose();
  });

  test("a session that stays open after two closes fails the effect", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    const session = await h.sessionOf();
    const taskId = await h.taskOf();
    let closes = 0;
    h.sessions.close = async () => {
      closes += 1;
      if (closes > 5) throw new Error("unbounded");
    };
    const run = h.runEffect({
      id: 1,
      kind: "fixloop.close-review",
      idempotencyKey: "fixloop.close-review:x",
      payload: { changeId: CHANGE, taskId },
    });
    await expect(run).rejects.toThrow("still open");
    expect(closes).toBe(2);
    expect(h.sessions.stateOf(session)).toBe("running");
    await h.dispose();
  });
});

const askedOf = async (h: Loop) => {
  const state = (await h.build())?.state;
  return state && "counters" in state ? state.counters.asked : undefined;
};

/** A loop whose implementer asked a question and ended its turn. */
async function asked() {
  const h = await setupLoop();
  must(await h.dispatch());
  must(await h.service.askParent(await h.taskOf(), "which field?"));
  await h.endTurn();
  return { h, session: await h.sessionOf() };
}

const keyKinds = (h: Loop, session: SessionId) =>
  h.sessions.inputsOf(session).map((i) => i.key.split(":")[1]);

describe("a note that does not arrive", () => {
  test("a stop of the app before the enqueue leaves no wait behind", async () => {
    const { h, session } = await asked();
    const release = h.sessions.holdChain("enqueue");
    const note = h.service.sendNote(UNIT, "the email field").catch(() => "lost");
    await h.turns();
    await h.stop();
    h.sessions.faults.fail("enqueue");
    release();
    expect(await note).toBe("lost");
    await h.boot();
    expect(keyKinds(h, session)).toEqual(["task", "remind"]);
    await h.endTurn();
    expect(await h.stateOf()).toBe("halted:no-report@1");
    await h.dispose();
  });

  test("a note that fails after a reminder halts with no-report and tells the main agent", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.endTurn();
    const session = await h.sessionOf();
    must(await h.service.askParent(await h.taskOf(), "which field?"));
    await h.endTurn();
    h.sessions.faults.fail("enqueue");
    await expect(h.service.sendNote(UNIT, "the email field")).rejects.toThrow("enqueue");
    await h.idle();
    expect(await h.stateOf()).toBe("halted:no-report@1");
    expect(keyKinds(h, session)).toEqual(["task", "remind"]);
    expect((await h.mainInputs()).at(-1)?.text).toContain("no-report");
    await h.dispose();
  });

  test("a refused enqueue is returned and the implementer is reminded", async () => {
    const { h, session } = await asked();
    h.sessions.faults.refuse("enqueue", "session-not-found");
    expect(codeOf(await h.service.sendNote(UNIT, "the email field"))).toBe("round-not-open");
    await h.idle();
    expect(await askedOf(h)).toBe(false);
    expect(keyKinds(h, session)).toEqual(["task", "remind"]);
    await h.dispose();
  });

  test("a thrown enqueue rejects and the implementer is reminded", async () => {
    const { h, session } = await asked();
    h.sessions.faults.fail("enqueue");
    await expect(h.service.sendNote(UNIT, "the email field")).rejects.toThrow("enqueue");
    await h.idle();
    expect(keyKinds(h, session)).toEqual(["task", "remind"]);
    await h.dispose();
  });

  test("a question asked after the wait was cleared stays set", async () => {
    const { h } = await asked();
    const release = h.sessions.holdChain("enqueue");
    const note = h.service.sendNote(UNIT, "the email field");
    await h.turns();
    must(await h.service.askParent(await h.taskOf(), "and the label?"));
    release();
    must(await note);
    await h.idle();
    expect(await askedOf(h)).toBe(true);
    await h.dispose();
  });

  test("a step that runs while the note is on its way neither reminds nor halts", async () => {
    const { h, session } = await asked();
    const release = h.sessions.holdChain("enqueue");
    const note = h.service.sendNote(UNIT, "the email field");
    await h.turns();
    h.sessions.endTurnSignal(session);
    await h.turns();
    release();
    must(await note);
    await h.idle();
    expect(keyKinds(h, session)).toEqual(["task", "note"]);
    expect(await h.stateOf()).toBe("building@1");
    await h.dispose();
  });

  test("a note that arrives while a step is asking for quiet does not halt the build", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.endTurn();
    const session = await h.sessionOf();
    const answer = Promise.withResolvers<void>();
    const isQuiet = h.sessions.isQuiet.bind(h.sessions);
    h.sessions.isQuiet = async (s) => {
      const quiet = await isQuiet(s);
      await answer.promise;
      return quiet;
    };
    h.sessions.endTurn(session);
    await h.turns();
    must(await h.service.sendNote(UNIT, "the email field"));
    answer.resolve();
    await h.idle();
    expect(await h.stateOf()).toBe("building@1");
    await h.dispose();
  });
});
