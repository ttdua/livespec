import { expect, test } from "bun:test";
import {
  backoffDelayMs,
  DEFAULT_BACKOFF,
  MAX_CONSECUTIVE_FAILURES,
} from "../../src/outbox/backoff";

const policy = { baseMs: 1000, maxMs: 60000 };

test("backoff delay doubles with each failure", () => {
  expect(backoffDelayMs(1, policy)).toBe(1000);
  expect(backoffDelayMs(2, policy)).toBe(2000);
  expect(backoffDelayMs(3, policy)).toBe(4000);
});

test("backoff delay is capped", () => {
  expect(backoffDelayMs(8, policy)).toBe(60000);
  expect(backoffDelayMs(3, { baseMs: 100, maxMs: 250 })).toBe(250);
});

test("defaults match the specification", () => {
  expect(DEFAULT_BACKOFF).toEqual(policy);
  expect(MAX_CONSECUTIVE_FAILURES).toBe(3);
});
