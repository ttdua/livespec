import { expect, test } from "bun:test";
import { chatInputKey, chatRequestId, routingAttempt } from "./attempt.ts";

test("Attempt numbers", () => {
  expect(routingAttempt(undefined)).toBe(1);
  expect(routingAttempt({ redirects: [] })).toBe(2);
  expect(routingAttempt({ redirects: [{}] })).toBe(3);
});

test("keys name project, message and attempt", () => {
  expect(chatInputKey("p1", "msg-2", 3)).toBe("chat:p1:msg-2:3");
  expect(chatRequestId("p1", "msg-2", 3)).toBe("chat:p1:msg-2:3");
});
