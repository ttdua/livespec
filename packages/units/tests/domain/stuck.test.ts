import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { planOf, unitOf } from "../testing/builders.ts";
import { decision } from "../../src/domain/decision.ts";
import { decideContinue, decideStuckStored, stuckKey } from "../../src/domain/stuck.ts";

const form = unitOf("form", { budgetFrom: 5 });
const requestId = idOf("request", "r1");
const raised = { unitId: form.id, budgetFrom: 5, requestId };

describe("Stuck request", () => {
  test("the key is per unit and budget", () => {
    expect(stuckKey(form)).toBe(`stuck:${form.id}:5`);
    expect(stuckKey({ ...form, budgetFrom: 0 })).not.toBe(stuckKey(form));
  });

  test("stores the id and bumps the plan", () => {
    const r = decideStuckStored(planOf(), [form], raised);
    if (!r.ok) throw new Error("refused");
    expect(r.value.plan?.version).toBe(2);
    expect(r.value.units).toEqual([{ ...form, stuckRequestId: requestId }]);
  });

  test("changes nothing when stored already, the budget moved, or the unit is unknown", () => {
    const none = { ok: true as const, value: decision() };
    const stored = { ...form, stuckRequestId: requestId };
    expect(decideStuckStored(planOf(), [stored], raised)).toEqual(none);
    expect(decideStuckStored(planOf(), [{ ...form, budgetFrom: 6 }], raised)).toEqual(none);
    expect(decideStuckStored(planOf(), [], raised)).toEqual(none);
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
