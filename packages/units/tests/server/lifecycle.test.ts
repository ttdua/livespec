import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  idOf,
  type ChangeId,
  type DomainEvent,
  type PhaseKind,
  type UnitId,
} from "@livespec/contracts";
import { CHANGE, PROJECT, changeInfo, rawUnit } from "../testing/builders.ts";
import { merged } from "../testing/evidence.ts";
import { attachUnitsLifecycle } from "../../src/server/lifecycle.ts";
import {
  answered,
  must,
  planInBuild,
  rawPlan,
  round,
  SESSION,
  setupUnits,
  withdrawn,
  type Harness,
} from "./test-support.ts";

let h: Harness;
let stop: () => void;
beforeEach(async () => {
  h = await setupUnits();
  stop = attachUnitsLifecycle(h.bus, h.service, h.deps);
});
afterEach(async () => {
  stop();
  await h.dispose();
});

let seq = 0;
const entered = (kind: PhaseKind, changeId: ChangeId = CHANGE): DomainEvent => ({
  id: idOf("event", `t-${(seq += 1)}`),
  type: "change.phase-entered",
  occurredAt: new Date(0),
  projectId: PROJECT,
  payload: { changeId, phaseId: kind, phaseKind: kind },
});
const returned = (kind: PhaseKind): DomainEvent => ({
  id: idOf("event", `t-${(seq += 1)}`),
  type: "change.phase-returned",
  occurredAt: new Date(0),
  projectId: PROJECT,
  payload: { changeId: CHANGE, phaseId: kind, phaseKind: kind, iteration: 2, reason: "redo" },
});

async function publish(event: DomainEvent): Promise<void> {
  const report = await h.bus.publish([event]);
  expect(report.failures).toEqual([]);
}

describe("attachUnitsLifecycle", () => {
  test("Leaving plan locks it", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form", "api"), { actor: "agent" }));
    h.setPhase("build");
    await publish(entered("build"));
    const units = await h.repo().units(CHANGE);
    expect(units.every((u) => u.lockedDigest === u.digest)).toBe(true);
    expect((await h.repo().plan(CHANGE))?.lock).toMatchObject({ phaseId: "build", iteration: 1 });
    expect(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" })).toMatchObject({
      ok: false,
      error: { code: "wrong-phase" },
    });
    expect(h.unitsChanged()).toEqual([1, 2]);
  });

  test("a lock event for a change without a plan does nothing", async () => {
    h.setPhase("build");
    await publish(entered("build"));
    expect(await h.repo().plan(CHANGE)).toBeUndefined();
    expect(h.unitsChanged()).toEqual([]);
  });

  test("entering a plan-side phase does not lock", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    await publish(entered("plan"));
    expect((await h.repo().plan(CHANGE))?.lock).toBeUndefined();
  });

  test("a change that moved on records its fresh phase and iteration", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.setPhase("review"); // the change moved on before the build event was handled
    await publish(entered("build"));
    expect((await h.repo().plan(CHANGE))?.lock).toMatchObject({ phaseId: "review", iteration: 1 });
  });

  test("the same phase records the fresh iteration", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.setChange(
      changeInfo({ phase: { id: "build", kind: "build", iteration: 2 }, pastPlan: true }),
    );
    await publish(entered("build"));
    expect((await h.repo().plan(CHANGE))?.lock).toMatchObject({ phaseId: "build", iteration: 2 });
  });

  test("plan and specify entries never call lock", async () => {
    const locks: ChangeId[] = [];
    const spy = { lock: async (id: ChangeId) => void locks.push(id), unlock: async () => {} };
    const bus = h.bus;
    const stopSpy = attachUnitsLifecycle(bus, spy, h.deps);
    h.setPhase("build");
    await publish(entered("plan"));
    await publish(entered("specify"));
    stopSpy();
    expect(await h.repo().plan(CHANGE)).toBeUndefined();
    expect(locks).toEqual([]);
  });

  test("Return unlocks: the rewrite gets a new digest and receipts stay", async () => {
    const first = must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.setPhase("build");
    await publish(entered("build"));
    const form = (await h.repo().units(CHANGE))[0]!;
    await h.repo().appendReceipt(merged(form, 1));
    expect((await h.service.listUnits(CHANGE)).units[0]?.status).toBe("done");
    h.setPhase("plan");
    await publish(returned("plan"));
    expect((await h.repo().plan(CHANGE))?.lock).toBeUndefined();
    expect(await h.repo().receipts(CHANGE)).toHaveLength(1);
    const again = must(
      await h.service.writePlan(CHANGE, [rawUnit("form", { verify: "bun test new.test.ts" })], {
        actor: "agent",
      }),
    );
    expect(again.units[0]?.id).toBe(first.units[0]!.id);
    expect(again.units[0]?.digest).not.toBe(first.units[0]!.digest);
    expect(again.units[0]?.receipts).toHaveLength(1);
    expect(again.units[0]?.status).not.toBe("done");
    expect(h.unitsChanged()).toEqual([1, 2, 3, 4]);
  });

  test("writePlan on a locked plan whose change is back in plan unlocks first", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.setPhase("build");
    await publish(entered("build"));
    h.setPhase("plan"); // the phase-returned event was missed
    const view = must(
      await h.service.writePlan(CHANGE, rawPlan("form", "api"), { actor: "agent" }),
    );
    expect(view.plan?.lock).toBeUndefined();
    expect(h.unitsChanged()).toEqual([1, 2, 3, 4]);
  });

  test("a locked plan of a change still past plan stays locked on writePlan", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    h.setPhase("build");
    await publish(entered("build"));
    h.setChange({
      ...(await h.deps.changes.get(CHANGE))!,
      phase: { id: "p2", kind: "plan", iteration: 1 },
    });
    expect(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" })).toMatchObject({
      ok: false,
      error: { code: "plan-locked" },
    });
  });

  test("unsubscribe stops handling", async () => {
    must(await h.service.writePlan(CHANGE, rawPlan("form"), { actor: "agent" }));
    stop();
    h.setPhase("build");
    await publish(entered("build"));
    expect((await h.repo().plan(CHANGE))?.lock).toBeUndefined();
  });
});

describe("request answers", () => {
  const {
    name: _n,
    difficulty: _d,
    ...contract
  } = rawUnit("form", {
    verify: "bun test form-v2.test.ts",
  });
  const ask = (raw: unknown) => h.service.requestAmendment(CHANGE, raw, { sessionId: SESSION });
  const unitNamed = async (name: string) =>
    (await h.service.listUnits(CHANGE)).units.find((u) => u.name === name);

  test("Approved edit changes the lock", async () => {
    const [form] = await planInBuild(h, "form", "api");
    await h.repo().appendReceipt(merged((await h.repo().unitById(form!))!, 1));
    const amendment = must(
      await ask({ op: "edit", unitName: "form", contract, reason: "new test" }),
    );
    await publish(answered(amendment.requestId, "approve"));
    const view = await unitNamed("form");
    expect(view?.contract.verify).toBe("bun test form-v2.test.ts");
    expect(view?.lockedDigest).toBe(view!.digest);
    expect(view?.status).not.toBe("done");
    expect(view?.amendment).toBeUndefined();
    expect((await h.repo().amendments(CHANGE))[0]?.state).toBe("applied");
  });

  test("approved add creates a locked unit classified by the advisor", async () => {
    await planInBuild(h, "form");
    h.advisor.set({ buildMode: "subagent", source: "decider" });
    const amendment = must(
      await ask({ op: "add", unitName: "extra", contract, difficulty: "high", reason: "more" }),
    );
    await publish(answered(amendment.requestId, "approve"));
    const extra = await unitNamed("extra");
    expect(extra).toMatchObject({
      position: 1,
      dropped: false,
      classification: { difficulty: "high", buildMode: "subagent", buildModeBy: "decider" },
    });
    expect(extra?.lockedDigest).toBe(extra!.digest);
    expect(h.advisor.calls.at(-1)).toMatchObject({ unitId: extra!.id, unitCount: 2 });
  });

  test("Unapproved amendment changes nothing: withdrawn and reject", async () => {
    await planInBuild(h, "form", "api");
    const drop = must(await ask({ op: "drop", unitName: "api", reason: "not needed" }));
    await publish(withdrawn(drop.requestId));
    expect((await unitNamed("api"))?.dropped).toBe(false);
    expect((await h.repo().amendments(CHANGE))[0]?.state).toBe("rejected");
    const again = must(await ask({ op: "drop", unitName: "api", reason: "not needed" }));
    await publish(answered(again.requestId, "reject"));
    expect((await unitNamed("api"))?.dropped).toBe(false);
    expect((await h.repo().amendments(CHANGE)).map((a) => a.state)).toEqual([
      "rejected",
      "rejected",
    ]);
  });

  test("an answer for another request changes nothing", async () => {
    await planInBuild(h, "form");
    const versions = h.unitsChanged().length;
    await publish(answered(idOf("request", "other"), "approve"));
    await publish(withdrawn(idOf("request", "other")));
    expect(h.unitsChanged()).toHaveLength(versions);
  });

  test("a second answer of an applied amendment changes nothing", async () => {
    await planInBuild(h, "form", "api");
    const drop = must(await ask({ op: "drop", unitName: "api", reason: "r" }));
    await publish(answered(drop.requestId, "approve"));
    const versions = h.unitsChanged().length;
    await publish(withdrawn(drop.requestId));
    expect(h.unitsChanged()).toHaveLength(versions);
    expect((await unitNamed("api"))?.dropped).toBe(true);
  });

  async function stuckForm(): Promise<UnitId> {
    const [form] = await planInBuild(h, "form");
    for (let n = 0; n < 5; n++) await round(h, form!, "form", "red");
    expect((await unitNamed("form"))?.status).toBe("stuck");
    return form!;
  }

  test("Continue restarts the budget", async () => {
    const form = await stuckForm();
    const stuckId = h.requests.stuck[0]!.id;
    await publish(answered(stuckId, "continue"));
    const restarted = await unitNamed("form");
    expect(restarted?.status).not.toBe("stuck");
    expect(restarted?.round).toBe(0);
    expect(restarted?.stuckRequestId).toBeUndefined();
    await round(h, form, "form", "red");
    const finishes = (await h.repo().receipts(CHANGE)).filter((r) => r.kind === "finish");
    expect(finishes.at(-1)?.round).toBe(1);
    expect((await unitNamed("form"))?.status).not.toBe("stuck");
  });

  test("a continue answer for a unit no longer stuck does not restart the budget", async () => {
    await stuckForm();
    const stuckId = h.requests.stuck[0]!.id;
    // An edit amendment restarts the unit between the gather and the decision.
    const of = h.limits.of.bind(h.limits);
    h.limits.of = async (changeId) => {
      const [unit] = await h.repo().units(CHANGE);
      await h.repo().putUnits([{ ...unit!, budgetFrom: 77 }]);
      return of(changeId);
    };
    const versions = h.unitsChanged().length;
    await publish(answered(stuckId, "continue"));
    const form = await h.repo().units(CHANGE);
    expect(form[0]?.budgetFrom).toBe(77);
    expect(h.unitsChanged()).toHaveLength(versions);
  });

  test("stop and a withdrawal keep the unit stuck", async () => {
    await stuckForm();
    const stuckId = h.requests.stuck[0]!.id;
    const versions = h.unitsChanged().length;
    await publish(answered(stuckId, "stop"));
    await publish(withdrawn(stuckId));
    expect((await unitNamed("form"))?.status).toBe("stuck");
    expect(h.unitsChanged()).toHaveLength(versions);
  });

  test("a refused start after stop raises nothing more", async () => {
    const form = await stuckForm();
    await publish(answered(h.requests.stuck[0]!.id, "stop"));
    expect(await h.service.start(form, {})).toMatchObject({
      ok: false,
      error: { code: "unit-stuck" },
    });
    expect(h.requests.stuck).toHaveLength(1);
  });

  test("a unit stuck again after continue gets a new request", async () => {
    const form = await stuckForm();
    await publish(answered(h.requests.stuck[0]!.id, "continue"));
    for (let n = 0; n < 5; n++) await round(h, form, "form", "red");
    const ids = h.requests.stuck.map((s) => s.id);
    expect(ids).toHaveLength(2);
    expect(ids[1]).not.toBe(ids[0]);
    expect((await unitNamed("form"))?.stuckRequestId).toBe(ids[1]);
  });

  test("an applied edit of a stuck unit restarts its budget", async () => {
    await stuckForm();
    const amendment = must(
      await ask({ op: "edit", unitName: "form", contract, reason: "split the test" }),
    );
    await publish(answered(amendment.requestId, "approve"));
    const view = await unitNamed("form");
    expect(view?.status).not.toBe("stuck");
    expect(view?.round).toBe(0);
    expect(view?.stuckRequestId).toBeUndefined();
  });

  test("an approved drop of a stuck unit drops it", async () => {
    await stuckForm();
    const amendment = must(await ask({ op: "drop", unitName: "form", reason: "out of scope" }));
    await publish(answered(amendment.requestId, "approve"));
    expect((await unitNamed("form"))?.dropped).toBe(true);
  });
});
