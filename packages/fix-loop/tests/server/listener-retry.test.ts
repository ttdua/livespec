import { describe, expect, test } from "bun:test";
import { modelOf, must, setupLoop } from "./test-support.ts";

async function building() {
  const h = await setupLoop();
  must(await h.dispatch());
  return { h, session: await h.sessionOf() };
}

describe("a turn or launch listener that throws", () => {
  test("the end of a turn is looked up again", async () => {
    const { h, session } = await building();
    h.sessions.faults.fail("taskOf");
    await h.endTurn();
    expect(h.timers.delays).toEqual([1000]);
    h.timers.runPending();
    await h.idle();
    expect(h.sessions.inputsOf(session).at(-1)?.key).toContain("remind");
    await h.dispose();
  });

  test("a blocked launch is looked up again", async () => {
    const { h, session } = await building();
    h.sessions.faults.fail("taskOf");
    h.sessions.block(session, "no-model");
    await h.idle();
    expect(await h.stateOf()).toBe("building@1");
    h.timers.runPending();
    await h.idle();
    expect(await h.stateOf()).toBe("halted:no-model@1");
    await h.dispose();
  });

  test("a launched session is looked up again", async () => {
    const { h, session } = await building();
    h.sessions.faults.fail("taskOf");
    await h.publish("session.created", {
      sessionId: session,
      role: "implementer",
      model: modelOf("m1"),
      effort: "high",
    });
    expect(h.timers.delays).toEqual([1000]);
    h.timers.runPending();
    await h.idle();
    expect(h.timers.pending()).toBe(0);
    await h.dispose();
  });

  test("is retried at the longest delay until it succeeds", async () => {
    const { h, session } = await building();
    h.sessions.faults.fail("taskOf", 5);
    h.sessions.block(session, "no-model");
    await h.idle();
    for (let retry = 0; retry < 4; retry++) {
      h.timers.runPending();
      await h.idle();
    }
    expect(await h.stateOf()).toBe("building@1");
    h.timers.runPending();
    await h.idle();
    expect(h.timers.delays).toEqual([1000, 5000, 30_000, 30_000, 30_000]);
    expect(await h.stateOf()).toBe("halted:no-model@1");
    await h.dispose();
  });

  test("is not tried again after dispose", async () => {
    const { h, session } = await building();
    h.sessions.faults.fail("taskOf");
    h.sessions.block(session, "no-model");
    await h.idle();
    expect(h.timers.pending()).toBe(1);
    await h.stop();
    expect(h.timers.pending()).toBe(0);
    await h.store.dispose();
  });
});
