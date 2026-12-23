import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  ChangesToken,
  EventBusToken,
  ReferenceSearchToken,
  UnitsToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { until } from "../support/sessions.ts";
import { changeInPlan, setup, writeForm } from "./support/units-world.ts";

describe("units composition", () => {
  test("Unit item source feeds the index", async () => {
    const w = await setup();
    try {
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const found = await w.app.resolve(ReferenceSearchToken).search(w.projectId, "unit:form");
      expect(found.map((r) => [r.kind, r.title])).toEqual([["unit", "form"]]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Change item source feeds the index", async () => {
    const w = await setup();
    try {
      const created = await w.app
        .resolve(ChangesToken)
        .create(
          { projectId: w.projectId, base: "per-ip-cap", context: { summary: "Cap per IP" } },
          "user",
        );
      if (!created.ok) throw new Error(created.error.code);
      const found = await w.app.resolve(ReferenceSearchToken).search(w.projectId, "per-ip");
      expect(found.map((r) => [r.kind, r.title])).toEqual([["change", "per-ip-cap"]]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Green on base fails the plan check", async () => {
    const w = await setup();
    try {
      w.verify.outcome = "green";
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const refused = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
      expect(!refused.ok && refused.error.code).toBe("phase-incomplete");
      expect(!refused.ok && refused.error.details?.["issues"]).toMatchObject([
        { source: "units", code: "green-on-base" },
      ]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Leaving plan locks the plan, then the unit exit check is bound", async () => {
    const w = await setup();
    try {
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const changes = w.app.resolve(ChangesToken);
      const moved = await changes.nextPhase(changeId, "user");
      if (!moved.ok) throw new Error(moved.error.code);
      const units = w.app.resolve(UnitsToken);
      await until(async () => (await units.listUnits(changeId)).plan?.lock !== undefined, "lock");
      expect((await units.listUnits(changeId)).plan?.lock).toMatchObject({ phaseId: "build" });
      const unit = (await units.listUnits(changeId)).units[0];
      const refused = await changes.nextPhase(changeId, "user");
      expect(!refused.ok && refused.error.code).toBe("phase-incomplete");
      expect(!refused.ok && refused.error.details?.["issues"]).toEqual([
        {
          source: "units",
          code: "unit-not-done",
          message: "unit form is ready",
          subject: unit?.id,
        },
      ]);
    } finally {
      await w.dispose();
    }
  }, 10_000);

  test("Units exit check can be replaced", async () => {
    const passing = await setup({ unitsExitCheck: { issues: async () => [] } });
    const real = await setup();
    try {
      for (const [w, expected] of [
        [passing, true],
        [real, false],
      ] as const) {
        w.verify.outcome = "green";
        const { changeId, requirementId } = await changeInPlan(w);
        await writeForm(w, changeId, requirementId);
        const moved = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
        expect(moved.ok).toBe(expected);
        if (!moved.ok) expect(moved.error.code).toBe("phase-incomplete");
      }
    } finally {
      await passing.dispose();
      await real.dispose();
    }
  }, 10_000);

  test("Disposing the app removes the lifecycle subscriptions", async () => {
    const w = await setup();
    const bus = w.app.resolve(EventBusToken);
    const units = w.app.resolve(UnitsToken);
    try {
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const before = (await units.listUnits(changeId)).plan;
      await w.app.dispose();
      const report = await bus.publish([
        {
          id: idOf("event", "after-dispose"),
          type: "change.phase-entered",
          occurredAt: new Date(0),
          projectId: w.projectId,
          payload: { changeId, phaseId: "build", phaseKind: "build" },
        },
      ]);
      expect(report.failures).toEqual([]);
      // A live subscription would try to lock on the closed store and be reported as a failure.
      expect(before?.lock).toBeUndefined();
    } finally {
      await w.dispose();
    }
  }, 10_000);
});
