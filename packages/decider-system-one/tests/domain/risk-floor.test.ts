import { expect, test } from "bun:test";
import type { Effort } from "@livespec/contracts";
import { riskFloor, type RiskFloorInput } from "../../src/domain/risk-floor.ts";

const ALL: readonly Effort[] = ["low", "medium", "high", "xhigh"];
const run = (level: Effort, over: Partial<RiskFloorInput> = {}) =>
  riskFloor({
    level,
    offered: ALL,
    signals: [],
    probabilities: undefined,
    threshold: 0.7,
    ...over,
  });

test("Signal floors a low answer", () => {
  const r = run("low", { signals: ["migration"] });
  expect(r.level).toBe("high");
  expect(r.block.floor).toEqual({ from: "low", cause: "signal" });
});

test("Confident risk answer floors", () => {
  const r = run("medium", { probabilities: { irreversible: 0.85 } });
  expect(r.level).toBe("high");
  expect(r.block.floor).toEqual({ from: "medium", cause: "answer" });
});

test("Answer at the threshold does not floor", () => {
  const r = run("medium", { probabilities: { security: 0.7 } });
  expect(r.level).toBe("medium");
  expect(r.block.floor).toBeUndefined();
});

test("Floor cause from both", () => {
  const r = run("low", { signals: ["migration"], probabilities: { security: 0.9 } });
  expect(r.block.floor).toEqual({ from: "low", cause: "signal-and-answer" });
});

test("Higher level is kept", () => {
  const r = run("xhigh", { signals: ["migration"] });
  expect(r.level).toBe("xhigh");
  expect(r.block.floor).toBeUndefined();
});

test("High not offered", () => {
  const r = run("low", { signals: ["migration"], offered: ["low", "medium", "xhigh"] });
  expect(r.level).toBe("xhigh");
  expect(r.block.floor?.from).toBe("low");
});

test("no floor when not raised", () => {
  const capped = { signals: ["migration"] as const, offered: ["low", "medium"] as const };
  const a = run("medium", capped);
  expect(a.level).toBe("medium");
  expect(a.block.floor).toBeUndefined();
  const b = run("high", { signals: ["migration"] });
  expect(b.level).toBe("high");
  expect(b.block.floor).toBeUndefined();
});

test("Block without a floor", () => {
  const r = run("medium", { probabilities: { irreversible: 0.2, security: 0.2 } });
  expect(r.level).toBe("medium");
  expect(r.block).toEqual({
    signals: [],
    probabilities: { irreversible: 0.2, security: 0.2 },
    threshold: 0.7,
  });
});
