import { describe, expect, test } from "bun:test";
import type { SpecFacts } from "../../src/domain/facts.ts";
import { planReasons } from "../../src/domain/review.ts";
import type { Unit } from "../../src/domain/unit.ts";
import { unitOf } from "../testing/builders.ts";

const tagged = (name: string, tags: Unit["classification"]["tags"], patch: Partial<Unit> = {}) =>
  unitOf(name, {
    classification: { difficulty: "low", tags, buildMode: "inline", buildModeBy: "rules" },
    ...patch,
  });

const many = (n: number) => Array.from({ length: n }, (_, i) => tagged(`u${i}`, []));

const spec = (patch: Partial<SpecFacts> = {}): SpecFacts => ({
  hasDelta: true,
  known: new Map(),
  delta: [],
  capabilities: 1,
  ...patch,
});

const reasons = (facts: Partial<Parameters<typeof planReasons>[0]>) =>
  planReasons({
    checks: ["size-limits"],
    units: [],
    spec: spec(),
    limits: { fixRounds: 5, maxUnits: 8, maxCapabilities: 3 },
    gateApproved: false,
    ...facts,
  });

describe("planReasons", () => {
  test("Security and migration units", () => {
    const units = [tagged("auth", ["security-review"]), tagged("store", ["data"])];
    expect(reasons({ units })).toEqual([
      { code: "security", units: ["auth"], message: "auth concerns security" },
      { code: "data", units: ["store"], message: "store changes data" },
    ]);
  });

  test("Plain plan", () => {
    expect(reasons({ units: many(2) })).toEqual([]);
  });

  test("Nine units without a delta", () => {
    expect(reasons({ units: many(9), spec: spec({ hasDelta: false }) })).toEqual([]);
  });

  test("Dropped unit", () => {
    const units = [tagged("store", ["data"], { dropped: true }), ...many(1)];
    expect(reasons({ units })).toEqual([]);
  });

  test("exceeded size limits are reasons, until the gate is approved", () => {
    const over = { units: many(9), spec: spec({ capabilities: 4 }) };
    expect(reasons(over)).toEqual([
      { code: "too-many-units", units: [], message: "9 units exceed the limit of 8" },
      { code: "too-many-capabilities", units: [], message: "4 capabilities exceed the limit of 3" },
    ]);
    expect(reasons({ ...over, gateApproved: true })).toEqual([]);
  });

  test("a phase that does not name size-limits gives no size reason", () => {
    expect(reasons({ units: many(9), checks: ["coverage"] })).toEqual([]);
  });
});
