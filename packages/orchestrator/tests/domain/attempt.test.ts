import { expect, test } from "bun:test";
import {
  chatInputKey,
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
