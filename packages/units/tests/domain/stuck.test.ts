import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { planOf, unitOf } from "../testing/builders.ts";
import { decision } from "../../src/domain/decision.ts";
import { decideContinue, decideMissingStuck, stuckKey } from "../../src/domain/stuck.ts";
import type { UnitStatusView } from "../../src/domain/unit.ts";

const form = unitOf("form", { budgetFrom: 5 });
const requestId = idOf("request", "r1");

describe("Stuck request", () => {
  test("the key is per unit and budget", () => {
    expect(stuckKey(form)).toBe(`stuck:${form.id}:5`);
    expect(stuckKey({ ...form, budgetFrom: 0 })).not.toBe(stuckKey(form));
  });
});

describe("missing Stuck request", () => {
  const status: UnitStatusView = { status: "stuck", reasons: ["budget-used"], round: 3, budget: 3 };

  test("a stuck unit without an id bumps the plan and asks for one with the budget", () => {
    const r = decideMissingStuck(planOf(), form, status);
    if (!r.ok) throw new Error("refused");
    expect(r.value.plan?.version).toBe(2);
    expect(r.value.stuck).toEqual({ unitId: form.id, rounds: 3 });
    expect(r.value.units).toEqual([]);
  });

  test("changes nothing without a plan, unit or status, or for a unit that needs no request", () => {
    const none = { ok: true as const, value: decision() };
    expect(decideMissingStuck(undefined, form, status)).toEqual(none);
    expect(decideMissingStuck(planOf(), undefined, status)).toEqual(none);
    expect(decideMissingStuck(planOf(), { ...form, dropped: true }, status)).toEqual(none);
    expect(decideMissingStuck(planOf(), { ...form, stuckRequestId: requestId }, status)).toEqual(
      none,
    );
    expect(decideMissingStuck(planOf(), form, undefined)).toEqual(none);
    expect(decideMissingStuck(planOf(), form, { ...status, status: "ready" })).toEqual(none);
  });
});

describe("Stuck answered continue", () => {
  const stuck = { ...form, stuckRequestId: requestId };
  const answer = { requestId, stuck: true, latestFinish: 9 };

  test("restarts the budget from the latest finish and clears the request id", () => {
    const r = decideContinue(planOf(), stuck, answer);
    if (!r.ok) throw new Error("refused");
    expect(r.value.plan?.version).toBe(2);
    expect(r.value.units).toEqual([{ ...form, budgetFrom: 9 }]);
  });

  test("changes nothing for a unit not stuck or another request", () => {
    const none = { ok: true as const, value: decision() };
    expect(decideContinue(planOf(), stuck, { ...answer, stuck: false })).toEqual(none);
    const other = { ...answer, requestId: idOf("request", "r2") };
    expect(decideContinue(planOf(), stuck, other)).toEqual(none);
    expect(decideContinue(undefined, stuck, answer)).toEqual(none);
  });
});
