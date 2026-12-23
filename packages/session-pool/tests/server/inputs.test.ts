import { afterEach, describe, expect, test } from "bun:test";
import { createBed, type Bed } from "../testing/index.ts";
import { enqueueOk, mainRequest, openIdle, stateOf, until } from "../testing/support.ts";

let bed: Bed;
afterEach(async () => {
  await bed.pool.dispose();
  await bed.dispose();
});

describe("input delivery", () => {
  test("Input reaches a running session at its next step", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openIdle(bed, mainRequest());
    const first = await enqueueOk(bed, id, "instruction", "start");
    await until(async () => (await stateOf(bed, id)) === "running");
    const signal = await enqueueOk(bed, id, "signal", "also this");
    await until(() => bed.port.delivered(id).length === 2);
    expect(bed.port.delivered(id).map((d) => d.text)).toEqual(["start", "also this"]);
    bed.port.finishTurn(id);
    await until(async () => {
      const got = await bed.queue.get(signal.id);
      return got.ok && got.value.state === "read";
    });
    const head = await bed.queue.get(first.id);
    expect(head.ok && head.value.state).toBe("read");
  });

  test("Trigger is recorded with the Input", async () => {
    bed = await createBed({ tier: "deep" });
    const id = await openIdle(bed, mainRequest());
    const input = await enqueueOk(bed, id, "instruction", "chat", { kind: "chat", id: "chat:m-1" });
    const stored = await bed.repo.triggerOf(input.id);
    expect(stored?.trigger).toEqual({ kind: "chat", id: "chat:m-1" });
    expect(stored?.outcome).toBeNull();
  });

  test("An Input for an unknown session is refused", async () => {
    bed = await createBed();
    const r = await bed.pool.enqueue("session-nope" as never, {
      projectId: "project-1" as never,
      class: "signal",
      text: "x",
      idempotencyKey: "k",
    });
    expect(!r.ok && r.error.code).toBe("session-not-found");
  });
});
