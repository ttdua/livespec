import { expect, test } from "bun:test";
import { createTuningQueue } from "../../src/server/tuning-queue.ts";

test("runs one at a time and coalesces waiting runs", async () => {
  const queue = createTuningQueue();
  const gate = Promise.withResolvers<void>();
  const runs: number[] = [];
  queue.enqueue(async () => {
    runs.push(1);
    await gate.promise;
  });
  await Promise.resolve();
  for (let i = 2; i <= 5; i++) queue.enqueue(async () => void runs.push(i));
  gate.resolve();
  await queue.idle();
  expect(runs).toEqual([1, 2]);
});

test("idle waits for runs queued while draining, and a failure does not stop the queue", async () => {
  const queue = createTuningQueue();
  const runs: string[] = [];
  queue.enqueue(async () => {
    runs.push("a");
    queue.enqueue(async () => void runs.push("b"));
    throw new Error("boom");
  });
  await queue.idle();
  expect(runs).toEqual(["a", "b"]);
});

test("run is exclusive with queued steps and returns its result", async () => {
  const queue = createTuningQueue();
  const order: string[] = [];
  const gate = Promise.withResolvers<void>();
  queue.enqueue(async () => {
    await gate.promise;
    order.push("step");
  });
  const edit = queue.run(async () => {
    order.push("edit");
    return 7;
  });
  gate.resolve();
  expect(await edit).toBe(7);
  expect(order).toEqual(["step", "edit"]);
});
