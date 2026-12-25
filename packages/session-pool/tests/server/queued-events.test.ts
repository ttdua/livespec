import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type SessionId } from "@livespec/contracts";
import { createBed, PROJECT, type Bed } from "../testing/index.ts";
import {
  enqueueOk,
  mainRequest,
  openIdle,
  schedulerPass,
  stateOf,
  texts,
  until,
} from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

/** Stores an Input the way other modules do, without the pool. */
const queueOnly = (
  sessionId: SessionId,
  text: string,
  cls: "instruction" | "notice" = "instruction",
) =>
  bed.queue.enqueue({
    projectId: PROJECT,
    sessionId,
    class: cls,
    text,
    idempotencyKey: text,
  });

async function idleMain(): Promise<SessionId> {
  bed = await createBed({ tier: "deep" });
  return openIdle(bed, mainRequest());
}

describe("Inputs stored through the queue", () => {
  test("Queue-only instruction wakes an idle session", async () => {
    const id = await idleMain();
    expect((await queueOnly(id, "go")).ok).toBe(true);
    await until(async () => (await stateOf(bed, id)) === "running");
    expect(texts(bed, id)).toEqual(["go"]);
  });

  test("Queue-only instruction reaches a running session", async () => {
    const id = await idleMain();
    await enqueueOk(bed, id, "instruction", "go");
    await until(async () => (await stateOf(bed, id)) === "running");
    await queueOnly(id, "also");
    await until(() => texts(bed, id).length === 2);
    // Its delivery comes after every one scheduled before it.
    await enqueueOk(bed, id, "notice", "last");
    expect(texts(bed, id)).toEqual(["go", "also", "last"]);
    expect(await stateOf(bed, id)).toBe("running");
  });

  test("Milestone still waits for its decision", async () => {
    const id = await idleMain();
    const release = bed.holdEffort();
    const asked = bed.decider.requests.length;
    bed.decider.answerNext("effort", { effort: "high", reason: "milestone" });
    const pending = enqueueOk(bed, id, "instruction", "phase", { kind: "phase", id: "m-1" });
    await until(() => bed.deps.pools.slots.held().length === 1);
    expect(texts(bed, id)).toEqual([]);
    release();
    const input = await pending;
    await until(async () => (await stateOf(bed, id)) === "running");
    await schedulerPass(bed);
    expect(texts(bed, id)).toEqual(["phase"]);
    expect(bed.decider.requests).toHaveLength(asked + 1);
    expect((await bed.repo.triggerOf(input.id))?.decisionId).not.toBeNull();
  });

  test("the trigger is stored before the Input's event is published", async () => {
    const id = await idleMain();
    const seen: (string | undefined)[] = [];
    bed.bus.subscribe("input.queued", async (e) => {
      seen.push((await bed.repo.triggerOf(e.payload.inputId))?.trigger.id);
    });
    await enqueueOk(bed, id, "instruction", "phase", { kind: "phase", id: "m-1" });
    expect(seen).toEqual(["m-1"]);
  });

  test("Input of an unknown session", async () => {
    await idleMain();
    const unknown = idOf("session", "session-nope");
    expect((await queueOnly(unknown, "lost")).ok).toBe(true);
    await schedulerPass(bed);
    expect(texts(bed, unknown)).toEqual([]);
    expect(bed.logger.logs.filter((l) => l.level === "warn")).toEqual([]);
  });

  test("a failing store does not fail the producer", async () => {
    const id = await idleMain();
    bed.repo.find = async () => {
      throw new Error("store down");
    };
    expect((await queueOnly(id, "go")).ok).toBe(true);
    await until(() => bed.logger.logs.some((l) => l.msg === "delivery scheduling failed"));
  });

  test("a disposed pool no longer listens", async () => {
    const id = await idleMain();
    await bed.pool.dispose();
    await queueOnly(id, "late");
    expect(texts(bed, id)).toEqual([]);
  });
});
