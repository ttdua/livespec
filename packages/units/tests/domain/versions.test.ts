import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { decision, type NextPlan } from "../../src/domain/decision.ts";
import type { Unit } from "../../src/domain/unit.ts";
import { numberChanges } from "../../src/domain/versions.ts";
import { contractOf, planOf, receiptOf, unitOf } from "../testing/builders.ts";

const AT = new Date(1000);
const form = unitOf("form", { version: 3 });
const api = unitOf("api", { version: 2, position: 1 });
const stored = planOf({ version: 9, revision: 4, revisedAt: new Date(10) });
const next: NextPlan = { ...stored, version: 10 };

const number = (units: readonly Unit[], plan: NextPlan = next) =>
  numberChanges({ plan: stored, units: [form, api] }, { ...decision({ units }), plan }, AT);

const classification = (patch: Partial<Unit["classification"]>): Partial<Unit> => ({
  classification: { ...form.classification, ...patch },
});

describe("numberChanges: unit versions", () => {
  test.each<[string, Partial<Unit>]>([
    ["contract", { contract: contractOf({ verify: "bun test x" }) }],
    ["difficulty", classification({ difficulty: "high" })],
    ["tags", classification({ tags: ["data"] })],
    ["build mode", classification({ buildMode: "subagent" })],
    ["proposer", classification({ buildModeBy: "user" })],
    ["dropped state", { dropped: true }],
  ])("a changed %s raises the unit's version and the revision", (_label, patch) => {
    const out = number([{ ...form, ...patch }]);
    expect(out.units[0]?.version).toBe(4);
    expect(out.plan).toMatchObject({ version: 10, revision: 5, revisedAt: AT });
  });

  test.each<[string, Partial<Unit>]>([
    ["locked digest", { lockedDigest: "d-form" }],
    ["budget", { budgetFrom: 2 }],
    ["Stuck request", { stuckRequestId: idOf("request", "r1") }],
  ])("a changed %s keeps the version and the revision", (_label, patch) => {
    const out = number([{ ...form, ...patch }]);
    expect(out.units[0]?.version).toBe(3);
    expect(out.plan).toMatchObject({ revision: 4, revisedAt: new Date(10) });
  });

  test("a new unit is at version 1 and raises the revision", () => {
    const out = number([unitOf("db", { version: 7, position: 2 })]);
    expect(out.units[0]?.version).toBe(1);
    expect(out.plan).toMatchObject({ revision: 5, revisedAt: AT });
  });

  test("another order raises the revision and no version", () => {
    const out = number([
      { ...form, position: 1 },
      { ...api, position: 0 },
    ]);
    expect(out.units.map((u) => u.version)).toEqual([3, 2]);
    expect(out.plan).toMatchObject({ revision: 5, revisedAt: AT });
  });

  test("another base raises the revision", () => {
    expect(number([], { ...next, baseSha: "base2" }).plan).toMatchObject({
      revision: 5,
      revisedAt: AT,
    });
  });

  test("a lock, a receipt and a pending amendment leave the revision", () => {
    const out = numberChanges(
      { plan: stored, units: [form, api] },
      {
        ...decision({
          receipts: [receiptOf(form)],
          amendments: [
            {
              id: "a1",
              changeId: form.changeId,
              unitName: "form",
              op: "drop",
              reason: "r",
              requestId: idOf("request", "r1"),
              state: "pending",
            },
          ],
        }),
        plan: { ...next, lock: { at: AT, phaseId: "build", iteration: 1 } },
      },
      AT,
    );
    expect(out.plan).toMatchObject({ revision: 4, revisedAt: new Date(10) });
  });

  test("a first plan is at revision 1, revised at the time of the write", () => {
    const { revision: _r, revisedAt: _a, ...fresh } = stored;
    const out = numberChanges(
      { units: [] },
      { ...decision({ units: [unitOf("form")] }), plan: { ...fresh, version: 1 } },
      AT,
    );
    expect(out.plan).toMatchObject({ revision: 1, revisedAt: AT });
    expect(out.units[0]?.version).toBe(1);
  });
});
