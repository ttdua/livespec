import { expect, test } from "bun:test";
import { TARGET_SEED, validateTargets } from "../../../src/domain/tuning/targets.ts";
import type { TargetDraft } from "../../../src/domain/tuning/types.ts";

const seed = (mode: string, kind: string): TargetDraft | undefined =>
  TARGET_SEED.find((t) => t.mode === mode && t.kind === kind);

test("Seed targets", () => {
  expect(TARGET_SEED).toHaveLength(6);
  for (const mode of ["budget", "standard", "premium"]) {
    expect(seed(mode, "effort")?.shares).toEqual({ low: 10, medium: 30, high: 40, xhigh: 20 });
  }
  expect(seed("budget", "tier")?.shares).toEqual({ basic: 50, broad: 40, deep: 10, frontier: 0 });
  expect(seed("standard", "tier")?.shares).toEqual({ basic: 20, broad: 53, deep: 26, frontier: 1 });
  expect(seed("premium", "tier")?.shares).toEqual({ basic: 0, broad: 50, deep: 47, frontier: 3 });
  expect(TARGET_SEED.every((t) => validateTargets(t).ok)).toBe(true);
});

test("Mix not summing to 100", () => {
  const r = validateTargets({
    mode: "budget",
    kind: "effort",
    shares: { low: 10, medium: 30, high: 40, xhigh: 30 },
  });
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(r.error.code).toBe("invalid-targets");
  expect(r.error.details).toEqual({
    issues: [{ path: "shares", message: "must sum to 100, got 110" }],
  });
});

test("a tier mix with broad 0 is refused at shares.broad", () => {
  const r = validateTargets({
    mode: "premium",
    kind: "tier",
    shares: { basic: 0, broad: 0, deep: 97, frontier: 3 },
  });
  expect(r.ok).toBe(false);
  if (r.ok) return;
  expect(JSON.stringify(r.error.details)).toContain("shares.broad");
});

test("an effort share of 0 or a fractional share is refused", () => {
  const zero = validateTargets({
    mode: "budget",
    kind: "effort",
    shares: { low: 0, medium: 30, high: 50, xhigh: 20 },
  });
  const fraction = validateTargets({
    mode: "budget",
    kind: "effort",
    shares: { low: 10.5, medium: 29.5, high: 40, xhigh: 20 },
  });
  expect(zero.ok).toBe(false);
  expect(fraction.ok).toBe(false);
});
