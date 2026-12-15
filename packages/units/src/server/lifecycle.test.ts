import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf, type ChangeId, type DomainEvent, type PhaseKind } from "@livespec/contracts";
import { CHANGE, PROJECT, rawUnit } from "../testing/builders.ts";
import { merged } from "../testing/evidence.ts";
import { attachUnitsLifecycle } from "./lifecycle.ts";
import { must, rawPlan, setupUnits, type Harness } from "./test-support.ts";

let h: Harness;
let stop: () => void;
beforeEach(async () => {
  h = await setupUnits();
  stop = attachUnitsLifecycle(h.bus, h.service);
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
