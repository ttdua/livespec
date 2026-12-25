import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { createChangeQueue } from "../../src/server/change-queue.ts";

const A = idOf("change", "a");
const B = idOf("change", "b");

test("work of one change runs first in first out, one at a time", async () => {
  const queue = createChangeQueue();
  const log: string[] = [];
  const gate = Promise.withResolvers<void>();
  const first = queue.run(A, async () => {
    log.push("first starts");
    await gate.promise;
    log.push("first ends");
    return 1;
  });
  const second = queue.run(A, async () => log.push("second"));
  const third = queue.run(A, async () => log.push("third"));
  gate.resolve();
  expect(await first).toBe(1);
  await Promise.all([second, third]);
  expect(log).toEqual(["first starts", "first ends", "second", "third"]);
});

test("another change does not wait", async () => {
  const queue = createChangeQueue();
  const gate = Promise.withResolvers<void>();
  const blocked = queue.run(A, () => gate.promise);
  expect(await queue.run(B, async () => "b")).toBe("b");
  gate.resolve();
  await blocked;
});

test("a throw reaches its caller and frees the change", async () => {
  const queue = createChangeQueue();
  const failing = queue.run(A, async () => {
    throw new Error("boom");
  });
  const next = queue.run(A, async () => "next");
  await expect(failing).rejects.toThrow("boom");
  expect(await next).toBe("next");
});
