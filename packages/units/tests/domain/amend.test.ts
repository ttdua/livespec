import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { changeInfo, CHANGE, contractOf, knownSpec, planOf, unitOf } from "../testing/builders.ts";
import {
  decideApplyAmendment,
  decideRequestAmendment,
  type AmendmentFacts,
} from "../../src/domain/amend.ts";
import type { Amendment, Unit } from "../../src/domain/unit.ts";

const lock = { at: new Date(0), phaseId: "plan", iteration: 1 };
const build = changeInfo({
  phase: { id: "build", kind: "build", iteration: 1, checks: [] },
  pastPlan: true,
});
const form = unitOf("form", { lockedDigest: "d-form" });
const api = unitOf("api", { position: 1, lockedDigest: "d-api" });
const req = idOf("request", "r1");
const facts = (patch: Partial<AmendmentFacts> = {}): AmendmentFacts => ({
  change: build,
  plan: planOf({ lock }),
  units: [form, api],
  doneNames: new Set(),
  amendments: [],
  spec: { hasDelta: false, known: knownSpec(), delta: [], capabilities: 0 },
  ...patch,
});
const ids = { amendmentId: "a1", requestId: req };
const ask = (r: Parameters<typeof decideRequestAmendment>[1], f = facts()) =>
  decideRequestAmendment(f, r, ids);
const code = (r: { ok: boolean; error?: { code: string } }) => r.error?.code;
const edit = {
  op: "edit",
  unitName: "form",
  contract: contractOf({ verify: "bun test x" }),
  reason: "r",
} as const;

describe("requesting an amendment", () => {
  test("stores a pending amendment and bumps the version", () => {
    const r = ask(edit);
    if (!r.ok) throw new Error("refused");
    expect(r.value.amendments[0]).toMatchObject({
      state: "pending",
      requestId: req,
      unitName: "form",
    });
    expect(r.value.plan?.version).toBe(2);
  });
  test("refusals: unlocked plan, plan phase, no change", () => {
    expect(code(ask(edit, facts({ plan: planOf() })))).toBe("plan-not-locked");
    expect(code(ask(edit, facts({ change: changeInfo() })))).toBe("wrong-phase");
    expect(code(ask(edit, facts({ change: undefined })))).toBe("change-not-found");
  });
  test("Dropping a dependency is refused", () => {
    const dep = unitOf("form", { contract: contractOf({ depends: ["api"] }) });
    const r = ask({ op: "drop", unitName: "api", reason: "r" }, facts({ units: [dep, api] }));
    expect(code(r)).toBe("invalid-amendment");
  });
  test("drop of a done unit refused; drop of a stuck unit allowed", () => {
    const drop = { op: "drop", unitName: "api", reason: "r" } as const;
    expect(code(ask(drop, facts({ doneNames: new Set(["api"]) })))).toBe("invalid-amendment");
    expect(ask(drop).ok).toBe(true);
  });
  test("second pending amendment for the same name refused", () => {
    const pending: Amendment = {
      id: "a0",
      changeId: CHANGE,
      unitName: "form",
      op: "edit",
      reason: "r",
      requestId: req,
      state: "pending",
    };
    expect(code(ask(edit, facts({ amendments: [pending] })))).toBe("invalid-amendment");
  });
  test("add with an existing name refused; edit of an unknown unit refused", () => {
    expect(code(ask({ ...edit, op: "add" }))).toBe("invalid-amendment");
    expect(code(ask({ ...edit, unitName: "nope" }))).toBe("invalid-amendment");
  });
  test("the resulting plan must pass the contract rules", () => {
    const bad = { ...edit, contract: contractOf({ verify: "a\nb" }) };
    expect(ask(bad)).toMatchObject({
      error: { code: "invalid-amendment", details: { issues: [{}] } },
    });
  });
});

const pending = (patch: Partial<Amendment> = {}): Amendment => ({
  id: "a1",
  changeId: CHANGE,
  unitName: "form",
  op: "edit",
  contract: contractOf({ verify: "bun test x" }),
  reason: "r",
  requestId: req,
  state: "pending",
  ...patch,
});
const apply = (
  a: Amendment,
  answer: "approve" | "reject",
  f: Partial<Parameters<typeof decideApplyAmendment>[2]> = {},
) => {
  const r = decideApplyAmendment(a, answer, {
    plan: planOf({ lock }),
    units: [form, api],
    doneNames: new Set<string>(),
    known: knownSpec(),
    digest: "d-new",
    ...f,
  });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};

describe("applying an amendment", () => {
  test("Approved edit changes the lock", () => {
    const d = apply(pending(), "approve");
    expect(d.units[0]).toMatchObject({ id: form.id, digest: "d-new", lockedDigest: "d-new" });
    expect(d.amendments[0]?.state).toBe("applied");
  });
  test("an applied edit of a stuck unit restarts the budget", () => {
    const stuck = { ...form, stuckRequestId: idOf("request", "stuck-1") };
    const d = apply(pending(), "approve", { restartFrom: 5, units: [stuck, api] });
    expect(d.units[0]?.budgetFrom).toBe(5);
    expect(d.units[0]).not.toHaveProperty("stuckRequestId");
  });
  test("an applied edit of a unit no longer stuck gives up its request id", () => {
    const asked = { ...form, stuckRequestId: idOf("request", "stuck-1") };
    const d = apply(pending(), "approve", { units: [asked, api] });
    expect(d.units[0]).not.toHaveProperty("stuckRequestId");
    expect(d.units[0]?.budgetFrom).toBe(asked.budgetFrom);
  });
  test("Unapproved amendment changes nothing (reject)", () => {
    const d = apply(pending({ op: "drop" }), "reject");
    expect(d.units).toEqual([]);
    expect(d.amendments[0]?.state).toBe("rejected");
  });
  test("approved drop of a stuck unit gives up its request id", () => {
    const stuck = { ...api, stuckRequestId: req };
    const d = apply(pending({ unitName: "api", op: "drop" }), "approve", { units: [form, stuck] });
    expect(d.units[0]).toMatchObject({ id: api.id, dropped: true });
    expect(d.units[0]?.stuckRequestId).toBeUndefined();
  });
  test("approved drop marks the unit dropped", () => {
    const d = apply(pending({ unitName: "api", op: "drop" }), "approve");
    expect(d.units[0]).toMatchObject({ id: api.id, dropped: true });
  });
  test("applied add is a locked unit with a classification", () => {
    const newId = idOf("unit", "n1");
    const d = apply(pending({ unitName: "new", op: "add", difficulty: "high" }), "approve", {
      newId,
      advised: { buildMode: "subagent", source: "rules" },
    });
    const u: Unit | undefined = d.units[0];
    expect(u).toMatchObject({
      id: newId,
      name: "new",
      position: 2,
      lockedDigest: "d-new",
      dropped: false,
      classification: { difficulty: "high", buildMode: "subagent", buildModeBy: "rules" },
    });
  });
  test("approved drop of a unit that became done is rejected", () => {
    const d = apply(pending({ unitName: "api", op: "drop" }), "approve", {
      doneNames: new Set(["api"]),
    });
    expect(d.units).toEqual([]);
    expect(d.amendments[0]?.state).toBe("rejected");
  });
  test("approved drop of a unit that gained a dependent is rejected", () => {
    const dep = unitOf("form", { contract: contractOf({ depends: ["api"] }) });
    const d = apply(pending({ unitName: "api", op: "drop" }), "approve", { units: [dep, api] });
    expect(d.units).toEqual([]);
    expect(d.amendments[0]?.state).toBe("rejected");
  });
  test("approved add whose name now exists is rejected", () => {
    const d = apply(pending({ unitName: "api", op: "add" }), "approve", {
      newId: idOf("unit", "n9"),
    });
    expect(d.units).toEqual([]);
    expect(d.amendments[0]?.state).toBe("rejected");
  });
  test("an amendment that is not pending changes nothing", () => {
    const d = apply(pending({ state: "applied" }), "approve");
    expect(d.plan).toBeUndefined();
  });
});
