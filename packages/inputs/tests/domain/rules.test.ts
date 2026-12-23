import { idOf } from "@livespec/contracts";
import { describe, expect, test } from "bun:test";
import { acknowledgeDecision, wakes } from "../../src/domain/rules.ts";
import type { Input, InputClass, InputState } from "../../src/domain/values.ts";

const input = (cls: InputClass, state: InputState): Input => ({
  id: idOf("input", "i1"),
  projectId: idOf("project", "p"),
  sessionId: idOf("session", "s"),
  class: cls,
  text: "t",
  idempotencyKey: "k",
  state,
  position: 1,
  enqueuedAt: new Date(0),
});

function decide(i: Input | undefined) {
  const r = acknowledgeDecision(i);
  return r.ok ? r.value : r.error.code;
}

describe("wakes", () => {
  test("only notice does not wake", () => {
    expect(wakes("answer")).toBe(true);
    expect(wakes("instruction")).toBe(true);
    expect(wakes("signal")).toBe(true);
    expect(wakes("notice")).toBe(false);
  });
});

describe("acknowledgeDecision", () => {
  test("unknown input", () => expect(decide(undefined)).toBe("input-not-found"));
  test("class is checked before state", () =>
    expect(decide(input("answer", "queued"))).toBe("not-an-instruction"));
  test("queued instruction", () =>
    expect(decide(input("instruction", "queued"))).toBe("not-delivered"));
  test("delivered and read acknowledge", () => {
    expect(decide(input("instruction", "delivered"))).toBe("acknowledge");
    expect(decide(input("instruction", "read"))).toBe("acknowledge");
  });
  test("acknowledged is already", () =>
    expect(decide(input("instruction", "acknowledged"))).toBe("already"));
});
