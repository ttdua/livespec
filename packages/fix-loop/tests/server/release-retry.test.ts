import { describe, expect, test } from "bun:test";
import { CHANGE } from "../testing/builders.ts";
import { must, setupLoop, type Loop } from "./test-support.ts";

async function runRetries(h: Loop, times: number) {
  for (let retry = 0; retry < times; retry++) {
    h.timers.runPending();
    await h.idle();
  }
}

describe("a release or settle that keeps failing", () => {
  test("a rest is tried again at the longest delay until it succeeds", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    h.sessions.faults.fail("rest", 5);
    await h.finishRound();
    await runRetries(h, 4);
    expect(h.timers.delays).toEqual([1000, 5000, 30_000, 30_000, 30_000]);
    await runRetries(h, 1);
    expect(h.sessions.rested).toEqual([await h.sessionOf()]);
    expect((await h.build())?.release).toBeUndefined();
    expect(h.timers.pending()).toBe(0);
    await h.dispose();
  });

  test("the close of a resting session of a closed change is not given up", async () => {
    const h = await setupLoop();
    must(await h.dispatch());
    await h.finishRound();
    h.sessions.faults.fail("close", 5);
    h.setChange({ stage: "closed" });
    await h.publish("change.merged", { changeId: CHANGE, sha: "abc" });
    await runRetries(h, 5);
    expect(h.sessions.stateOf(await h.sessionOf())).toBe("closed");
    expect((await h.build())?.settled).toBe(true);
    await h.dispose();
  });
});
