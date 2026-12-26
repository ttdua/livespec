import { expect, test } from "bun:test";
import { createMessageLock } from "../../src/server/message-lock.ts";
import { P1, P2 } from "../testing/testbed.ts";

test("calls for one message run one after the other, others do not wait", async () => {
  const lock = createMessageLock();
  const release = Promise.withResolvers<void>();
  const order: string[] = [];
  const first = lock(P1, "msg-1", async () => {
    await release.promise;
    order.push("first");
    throw new Error("failed");
  });
  const second = lock(P1, "msg-1", async () => {
    order.push("second");
  });
  await lock(P1, "msg-2", async () => void order.push("other message"));
  await lock(P2, "msg-1", async () => void order.push("other project"));
  release.resolve();
  await expect(first).rejects.toThrow("failed");
  await second;
  expect(order).toEqual(["other message", "other project", "first", "second"]);
});
