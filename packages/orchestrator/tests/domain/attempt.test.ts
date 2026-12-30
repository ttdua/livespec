import { expect, test } from "bun:test";
import {
  CHAT_KEY_PREFIX,
  chatInputKey,
  chatMessageIdOf,
  chatRequestId,
  routedAttempts,
  routingAttempt,
} from "../../src/domain/attempt.ts";

test("Attempt numbers", () => {
  expect(routingAttempt(undefined)).toBe(1);
  expect(routingAttempt({ redirects: [] })).toBe(2);
  expect(routingAttempt({ redirects: [{}] })).toBe(3);
});

test("routed attempts pair ids that have a record, in order", () => {
  const records = [undefined, { redirects: [{}] }, { redirects: [] }];
  expect(routedAttempts(["a", "b", "c"], records)).toEqual([
    { id: "b", attempt: 3 },
    { id: "c", attempt: 2 },
  ]);
  expect(routedAttempts(["a"], [undefined])).toEqual([]);
  expect(routedAttempts([], [])).toEqual([]);
});

test("keys name project, message and attempt, and an Input key its change", () => {
  expect(chatInputKey("p1", "msg-2", 3, "c1")).toBe("chat:p1:msg-2:3:c1");
  expect(chatRequestId("p1", "msg-2", 3)).toBe("chat:p1:msg-2:3");
});

test("Message id of an Input key", () => {
  expect(chatMessageIdOf("chat:p1:msg-4:2:c1", "p1", "c1")).toBe("msg-4");
  expect(chatMessageIdOf("change:c1:context", "p1", "c1")).toBeUndefined();
});

test("Message id that holds a colon", () => {
  const key = chatInputKey("p1", "a:1:b", 12, "c1");
  expect(key.startsWith(CHAT_KEY_PREFIX)).toBe(true);
  expect(chatMessageIdOf(key, "p1", "c1")).toBe("a:1:b");
});

test.each([
  "chat:p2:msg-4:2:c1",
  "chat:p1:msg-4:2:c2",
  "chat:p1:msg-4:c1",
  "chat:p1:msg-4:2",
  "chat:p1::2:c1",
])("has no message id for %j", (key) => {
  expect(chatMessageIdOf(key, "p1", "c1")).toBeUndefined();
});
