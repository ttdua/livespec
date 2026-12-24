import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { planOf, unitOf } from "../testing/builders.ts";
import { decision } from "../../src/domain/decision.ts";
import {
  decideContinue,
  decideEpisodeEnd,
  decideMissingStuck,
  detachedRequests,
  stuckKey,
} from "../../src/domain/stuck.ts";
import type { UnitStatusView } from "../../src/domain/unit.ts";

const form = unitOf("form", { budgetFrom: 5 });
const requestId = idOf("request", "r1");

describe("Stuck request", () => {
  test("the key is per unit and plan version", () => {
    expect(stuckKey(form.id, 7)).toBe("stuck:u-form:v7");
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

describe("end of a stuck episode", () => {
  const held = { ...form, stuckRequestId: requestId };
  const view = (status: UnitStatusView["status"]): UnitStatusView => ({
    status,
    reasons: [],
    round: 3,
    budget: 3,
  });

  test.each([
    ["a done unit", held, view("done")],
    ["a dropped unit whose status is stuck", { ...held, dropped: true }, view("stuck")],
  ])("%s gives up its request id", (_name, unit, status) => {
    const r = decideEpisodeEnd(planOf(), unit, status);
    if (!r.ok) throw new Error("refused");
    expect(r.value.plan?.version).toBe(2);
    const { stuckRequestId: _id, ...rest } = unit;
    expect(r.value.units).toEqual([rest]);
  });

  test("changes nothing for a stuck unit, a unit without an id, or without a plan", () => {
    const none = { ok: true as const, value: decision() };
    expect(decideEpisodeEnd(planOf(), held, view("stuck"))).toEqual(none);
    expect(decideEpisodeEnd(planOf(), form, view("done"))).toEqual(none);
    expect(decideEpisodeEnd(undefined, held, view("done"))).toEqual(none);
  });

  test("detached requests carry why the unit gave them up", () => {
    expect(detachedRequests([held], [form])).toEqual([
      { requestId, reason: "the unit is no longer stuck" },
    ]);
    expect(detachedRequests([held], [{ ...form, dropped: true }])).toEqual([
      { requestId, reason: "the unit was dropped" },
    ]);
    expect(detachedRequests([held], [held])).toEqual([]);
    expect(detachedRequests([held], [])).toEqual([]);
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

  test("a unit not stuck gives up the request id and keeps its budget", () => {
    const r = decideContinue(planOf(), stuck, { ...answer, stuck: false });
    if (!r.ok) throw new Error("refused");
    expect(r.value.plan?.version).toBe(2);
    expect(r.value.units).toEqual([form]);
  });

  test("changes nothing for another request or without a plan", () => {
    const none = { ok: true as const, value: decision() };
    const other = { ...answer, requestId: idOf("request", "r2") };
    expect(decideContinue(planOf(), stuck, other)).toEqual(none);
    expect(decideContinue(undefined, stuck, answer)).toEqual(none);
  });
});
