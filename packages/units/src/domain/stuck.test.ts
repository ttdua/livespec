import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { planOf, unitOf } from "../testing/builders.ts";
import { decision } from "./decision.ts";
import { decideStuckStored, stuckKey } from "./stuck.ts";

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
