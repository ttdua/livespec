import { describe, expect, test } from "bun:test";
import { idOf, type ChangeId, type UnitId } from "@livespec/contracts";
import { openStore } from "@livespec/store";
import {
  ChangesToken,
  EventBusToken,
  ReferenceSearchToken,
  RequestsToken,
  UserAnswersToken,
  UnitsToken,
  type AppDatabase,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { until } from "../support/sessions.ts";
import { changeInPlan, setup, VERIFY, writeForm, type World } from "./support/units-world.ts";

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

  test("Approved plan is not checked again", async () => {
    const w = await setup();
    try {
      const { changeId, requirementId } = await changeInPlan(w);
      await writeForm(w, changeId, requirementId);
      const [form] = (await w.app.resolve(UnitsToken).listUnits(changeId)).units;
      if (!form) throw new Error("no unit");
      const requests = w.app.resolve(RequestsToken);
      const gate = await requests.open({
        projectId: w.projectId,
        kind: "plan-gate",
        subject: { kind: "change", changeId },
        origin: { phaseId: "plan", phaseKind: "plan", iteration: 1 },
        content: {
          ask: "Approve the plan?",
          whyNow: "It is written",
          evidence: [{ kind: "unit", id: form.id, version: 1 }],
          ifNotAnswered: { blocking: true, onLater: "the change waits" },
        },
      });
      if (!gate.ok) throw new Error(gate.error.code);
      const read = await requests.get(gate.value.id);
      if (!read.ok) throw new Error(read.error.code);
      const approved = await w.app.resolve(UserAnswersToken).answer(gate.value.id, {
        optionId: "approve",
        contentVersion: read.value.contentVersion,
      });
      expect(approved.ok).toBe(true);
      const store = openStore<AppDatabase>(w.storePath);
      try {
        await store.deleteFrom("verify_runs").execute();
      } finally {
        await store.destroy();
      }
      expect(
        await w.app.resolve(UnitsToken).exitIssues({
          changeId,
          phase: { id: "plan", kind: "plan", checks: ["verify-red-on-base"] },
          iteration: 1,
        }),
      ).toEqual([]);
      const moved = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
      expect(moved.ok && moved.value.state).toMatchObject({ phase: { phaseId: "build" } });
    } finally {
      await w.dispose();
    }
  });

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

/** A change in `build` with the locked units `form` and `api`. */
async function twoUnitsInBuild(w: World) {
  const { changeId, requirementId } = await changeInPlan(w);
  const units = w.app.resolve(UnitsToken);
  const planned = ["form", "api"].map((name) => ({
    name,
    difficulty: "low",
    covers: [requirementId],
    scenarios: [{ requirementId, name: "Over cap" }],
    files: [`src/${name}.ts`],
    depends: [],
    verify: VERIFY,
  }));
  const written = await units.writePlan(changeId, planned, { actor: "agent" });
  if (!written.ok) throw new Error(written.error.code);
  const moved = await w.app.resolve(ChangesToken).nextPhase(changeId, "user");
  if (!moved.ok) throw new Error(moved.error.code);
  await until(async () => (await units.listUnits(changeId)).plan?.lock !== undefined, "lock");
  const [form, api] = (await units.listUnits(changeId)).units;
  if (!form || !api) throw new Error("no units");
  return { changeId, requirementId, form, api };
}

/** Opens a request citing the unit at `version` and returns it as the user read it. */
async function questionAbout(w: World, changeId: ChangeId, unitId: UnitId, version = 1) {
  const requests = w.app.resolve(RequestsToken);
  const opened = await requests.open({
    projectId: w.projectId,
    kind: "question",
    subject: { kind: "change", changeId, unitId },
    origin: { phaseId: "build", phaseKind: "build", iteration: 1 },
    content: {
      ask: "Keep it?",
      whyNow: "It is planned",
      evidence: [{ kind: "unit", id: unitId, version }],
      options: [
        { id: "yes", label: "Yes", consequence: "kept", recommended: false },
        { id: "no", label: "No", consequence: "dropped", recommended: false },
      ],
      ifNotAnswered: { blocking: false, onLater: "nothing" },
    },
  });
  if (!opened.ok) throw new Error(opened.error.code);
  const view = await requests.get(opened.value.id);
  if (!view.ok) throw new Error(view.error.code);
  return view.value;
}

const answerYes = async (w: World, read: Awaited<ReturnType<typeof questionAbout>>) =>
  w.app
    .resolve(UserAnswersToken)
    .answer(read.id, { optionId: "yes", contentVersion: read.contentVersion });

const unitVersionOf = async (w: World, unitId: UnitId) =>
  (await w.app.resolve(ReferenceSearchToken).search(w.projectId, "unit:")).find(
    (r) => r.id === unitId,
  )?.version;

describe("unit versions behind a request", () => {
  test("Receipt of another unit", async () => {
    const w = await setup();
    try {
      const { changeId, form, api } = await twoUnitsInBuild(w);
      const read = await questionAbout(w, changeId, api.id);
      const started = await w.app.resolve(UnitsToken).start(form.id, {});
      if (!started.ok) throw new Error(started.error.code);
      expect(await unitVersionOf(w, api.id)).toBe(1);
      expect((await answerYes(w, read)).ok).toBe(true);
    } finally {
      await w.dispose();
    }
  });

  test("Amendment of the cited unit", async () => {
    const w = await setup();
    try {
      const { changeId, requirementId, form } = await twoUnitsInBuild(w);
      const read = await questionAbout(w, changeId, form.id);
      const units = w.app.resolve(UnitsToken);
      const amendment = await units.requestAmendment(
        changeId,
        {
          op: "edit",
          unitName: "form",
          reason: "the file moved",
          contract: {
            covers: [requirementId],
            scenarios: [{ requirementId, name: "Over cap" }],
            files: ["src/moved.ts"],
            depends: [],
            verify: VERIFY,
          },
        },
        {},
      );
      if (!amendment.ok) throw new Error(amendment.error.code);
      const requests = w.app.resolve(RequestsToken);
      const asked = await requests.get(amendment.value.requestId);
      if (!asked.ok) throw new Error(asked.error.code);
      const approved = await w.app.resolve(UserAnswersToken).answer(amendment.value.requestId, {
        optionId: "approve",
        contentVersion: asked.value.contentVersion,
      });
      expect(approved.ok).toBe(true);
      await until(async () => (await unitVersionOf(w, form.id)) === 2, "version of form");
      const refused = await answerYes(w, read);
      expect(!refused.ok && refused.error.code).toBe("stale");
    } finally {
      await w.dispose();
    }
  });

  test("Stored before the versions", async () => {
    const w = await setup();
    try {
      const { changeId, form } = await twoUnitsInBuild(w);
      const cited = await questionAbout(w, changeId, form.id, 5);
      const store = openStore<AppDatabase>(w.storePath);
      try {
        await store.updateTable("unit").set({ version: 7 }).where("id", "=", form.id).execute();
      } finally {
        await store.destroy();
      }
      const started = await w.app.resolve(UnitsToken).start(form.id, {});
      if (!started.ok) throw new Error(started.error.code);
      await until(async () => (await unitVersionOf(w, form.id)) === 7, "version of form");
      const read = await w.app.resolve(RequestsToken).get(cited.id);
      if (!read.ok) throw new Error(read.error.code);
      expect((await answerYes(w, read.value)).ok).toBe(true);
    } finally {
      await w.dispose();
    }
  });
});
