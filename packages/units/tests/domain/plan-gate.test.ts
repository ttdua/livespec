import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { planGateIssues } from "../../src/domain/plan-gate.ts";
import { knownSpec, planOf, REQ_A, unitOf } from "../testing/builders.ts";

type Facts = Parameters<typeof planGateIssues>[0];

const facts = (patch: Partial<Facts> = {}): Facts => ({
  checks: ["units-format", "coverage", "size-limits"],
  units: Array.from({ length: 9 }, (_, i) => unitOf(`u${i}`, { position: i })),
  plan: planOf(),
  spec: {
    hasDelta: true,
    known: knownSpec(),
    delta: [
      {
        requirementId: REQ_A,
        name: "Login",
        capabilityId: idOf("doc", "cap"),
        scenarios: ["ok", "expired"],
      },
    ],
    capabilities: 1,
  },
  limits: { fixRounds: 5, maxUnits: 8, maxCapabilities: 3 },
  baseRuns: [],
  ...patch,
});

describe("planGateIssues", () => {
  test("Failing and waivable issues", () => {
    const { failing, waivable } = planGateIssues(facts());
    expect(failing.map((i) => i.code)).toEqual(["coverage-gap"]);
    expect(waivable.map((i) => i.code)).toEqual(["too-many-units"]);
  });

  test("too many capabilities are waivable too", () => {
    const base = facts();
    const { waivable } = planGateIssues({ ...base, spec: { ...base.spec, capabilities: 4 } });
    expect(waivable.map((i) => i.code)).toEqual(["too-many-units", "too-many-capabilities"]);
  });

  test("without a stored plan the only issue is no-plan", () => {
    const { failing, waivable } = planGateIssues(facts({ plan: undefined, units: [] }));
    expect(failing.map((i) => [i.source, i.code])).toEqual([["units", "no-plan"]]);
    expect(waivable).toEqual([]);
  });
});
