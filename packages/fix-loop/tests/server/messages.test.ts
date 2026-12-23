import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CHANGE, MAIN, UNIT } from "../testing/builders.ts";
import { codeOf, must, setupLoop } from "./test-support.ts";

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
