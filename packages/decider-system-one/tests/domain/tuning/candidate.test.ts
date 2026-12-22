import { expect, test } from "bun:test";
import {
  HIGH_HEAVY,
  LOW_HEAVY,
  effortRecords,
  instantOf,
  modeInput,
  ramp,
  stepInput,
} from "../../testing/tuning-windows.ts";
import { planCutSet } from "../../../src/domain/tuning/candidate.ts";

const standard = (scores: readonly number[]) =>
  modeInput("standard", effortRecords("standard", scores));
const OLD = instantOf(-1);

test("Too few decisions", () => {
  const plan = planCutSet(standard(LOW_HEAVY.slice(0, 99)), "effort", stepInput([]));
  expect(plan.kind).toBe("held");
});

test("Raise at once", () => {
  const plan = planCutSet(standard(LOW_HEAVY), "effort", stepInput([]));
  expect(plan.kind).toBe("raise");
  if (plan.kind === "raise") {
    expect(plan.distance).toBe(12);
    expect(plan.to).toEqual({ lowMax: 0.1, mediumMax: 0.58, highMax: 1.56 });
  }
});

test("Lowering waits", () => {
  const plan = planCutSet(standard(HIGH_HEAVY), "effort", stepInput([]));
  expect(plan.kind).toBe("lower-pending");
});

test("a pending lowering is due after the cooldown samples", () => {
  const state = { parameter: "effort-cuts", mode: "standard", pending: { at: OLD } } as const;
  const plan = planCutSet(standard(HIGH_HEAVY), "effort", stepInput([], { states: [state] }));
  expect(plan.kind).toBe("lower-due");
  const young = { ...state, pending: { at: instantOf(50) } };
  const early = planCutSet(standard(HIGH_HEAVY), "effort", stepInput([], { states: [young] }));
  expect(early.kind).toBe("held");
});

test("Back in band clears the pending lowering", () => {
  const inBand = [
    ...ramp(0, 0.001, 10),
    ...ramp(0.4, 0.01, 30),
    ...ramp(1, 0.02, 40),
    ...ramp(1.9, 0.03, 20),
  ];
  const state = { parameter: "effort-cuts", mode: "standard", pending: { at: OLD } } as const;
  const plan = planCutSet(standard(inBand), "effort", stepInput([], { states: [state] }));
  expect(plan).toEqual({ kind: "in-band", clearPending: true });
});

test("Cooldown holds", () => {
  const last = instantOf(60);
  const state = { parameter: "effort-cuts", mode: "standard", lastChangeAt: last } as const;
  const plan = planCutSet(standard(LOW_HEAVY), "effort", stepInput([], { states: [state] }));
  expect(plan.kind).toBe("held");
});

test("Drift blocks later steps", () => {
  const state = { parameter: "effort-cuts", mode: "standard", drift: { reason: "x" } } as const;
  const plan = planCutSet(standard(LOW_HEAVY), "effort", stepInput([], { states: [state] }));
  expect(plan.kind).toBe("held");
});

test("Value outside the anchor", () => {
  const far = [
    ...ramp(0, 0.01, 22),
    ...ramp(0.4, 0.01, 30),
    ...ramp(1, 0.02, 12),
    ...ramp(3.5, 0.001, 36),
  ];
  const plan = planCutSet(standard(far.map((s) => Math.min(s, 2.99))), "effort", stepInput([]));
  expect(plan.kind).toBe("drift");
});

test("equal cuts are refused with a stable key", () => {
  const tied = standard(Array.from({ length: 120 }, () => 1.1));
  const a = planCutSet(tied, "effort", stepInput([]));
  const b = planCutSet(tied, "effort", stepInput([]));
  expect(a.kind).toBe("refused");
  expect(a).toEqual(b);
});
