import { expect, test } from "bun:test";
import {
  createOriginGuard,
  UNASKED,
} from "../../../apps/web/src/lib/features/settings/hooks/origin-guard.ts";

const B = "https://b.example.com";
const C = "https://c.example.com";

function asked() {
  const stored = { baseUrl: "https://a.example.com/v1", hasKey: true };
  const seen = { submits: 0 };
  const guard = createOriginGuard({
    stored: () => stored,
    submit: () => void seen.submits++,
    state: { current: UNASKED },
  });
  expect(guard.mayLeave(`${B}/v1`)).toBe(false);
  expect(guard.question).toBe(B);
  return { guard, stored, seen };
}

test("keeping the key submits, and that save may leave", () => {
  const { guard, seen } = asked();
  guard.keep();
  expect(seen.submits).toBe(1);
  expect(guard.question).toBeNull();
  expect(guard.mayLeave(`${B}/v1`)).toBe(true);
});

test("clearing submits only after the clear was accepted", () => {
  const { guard, stored, seen } = asked();
  expect(guard.clearStarts()).toBe(true);
  expect(seen.submits).toBe(0);
  stored.hasKey = false;
  guard.clearAccepted();
  expect(seen.submits).toBe(1);
  expect(guard.question).toBeNull();
  expect(guard.keyCleared).toBe(true);
  expect(guard.mayLeave(`${B}/v1`)).toBe(true);
});

test("a key set again ends the cleared state", () => {
  const { guard, stored } = asked();
  guard.clearStarts();
  guard.clearAccepted();
  stored.hasKey = true;
  expect(guard.keyCleared).toBe(false);
});

test("a refused clear saves nothing and keeps asking", () => {
  const { guard, seen } = asked();
  guard.clearStarts();
  expect(guard.mayLeave(`${B}/v1`)).toBe(false);
  expect(guard.question).toBe(B);
  expect(guard.keyCleared).toBe(false);
  expect(seen.submits).toBe(0);
});

test("a URL edited while the clear runs stops the save but tells of the clear", () => {
  const { guard, stored, seen } = asked();
  guard.clearStarts();
  guard.withdraw();
  stored.hasKey = false;
  guard.clearAccepted();
  expect(seen.submits).toBe(0);
  expect(guard.keyCleared).toBe(true);
});

test("a URL edited after an answer is asked about again", () => {
  const { guard } = asked();
  guard.keep();
  guard.withdraw();
  expect(guard.mayLeave(`${C}/v1`)).toBe(false);
  expect(guard.question).toBe(C);
  guard.withdraw();
  expect(guard.mayLeave(`${B}/v1`)).toBe(false);
});

test("a clear does not start without a question", () => {
  const { guard } = asked();
  guard.withdraw();
  expect(guard.clearStarts()).toBe(false);
});
