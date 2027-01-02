import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  ChangesToken,
  RequestsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { GATE } from "./gate-support.ts";
import { answerOf, planHarness, runsEnded, unitArg, type Planning } from "./plan-support.ts";
import { call, userAnswers } from "./support.ts";

const harness = planHarness();
afterEach(() => harness.cleanUp());

async function approvedPlan(w: Planning) {
  await answerOf(w, "write_plan", { units: [unitArg("form", w.requirementId)] });
  await runsEnded(w);
  const gate = await answerOf(w, "request_gate", GATE);
  await userAnswers(w.app).approve(String(gate.requestId));
}

const back = { phase: "define", reason: "The spec misses a case" };

describe("Phase move tools", () => {
  test("Move forward", async () => {
    const w = await harness.planning();
    await approvedPlan(w);

    expect(await answerOf(w, "next_phase", {})).toEqual({
      result: "moved",
      phase: "build",
      kind: "build",
      iteration: 1,
    });
  });

  test("Every failing condition is returned", async () => {
    const w = await harness.planning();
    await answerOf(w, "write_plan", { units: [unitArg("form", w.requirementId)] });
    await runsEnded(w);
    const changes = w.app.resolve(ChangesToken);
    const other = await changes.create(
      { projectId: w.projectId, base: "other", context: { summary: "Other" } },
      "user",
    );
    if (!other.ok) throw new Error(other.error.code);
    const depends = await changes.setDependencies(w.changeId, [other.value.id], "user");
    expect(depends.ok).toBe(true);

    const result = await call(w, "next_phase", {});

    expect(result).toMatchObject({
      outcome: "failed",
      code: "phase-incomplete",
      details: {
        issues: [
          { source: "gate", code: "gate-not-approved", subject: "plan" },
          { source: "dependency", code: "dependency-not-merged", subject: other.value.id },
        ],
      },
    });
  });

  test("Return with a reason", async () => {
    const w = await harness.planning();

    expect(await answerOf(w, "return_to_phase", back)).toEqual({
      result: "moved",
      phase: "define",
      kind: "specify",
      iteration: 2,
    });
  });

  test("Return held by the cap", async () => {
    const w = await harness.planning();
    const changes = w.app.resolve(ChangesToken);
    // The pack allows five change iterations; a return counts once the plan phase was left.
    for (let iteration = 0; iteration <= 5; iteration++) {
      if (iteration > 0) {
        const gate = await answerOf(w, "request_gate", GATE);
        await userAnswers(w.app).approve(String(gate.requestId));
        await answerOf(w, "next_phase", {});
      }
      await approvedPlan(w);
      await answerOf(w, "next_phase", {});
      if (iteration < 5) await answerOf(w, "return_to_phase", back);
    }

    const held = await answerOf(w, "return_to_phase", back);

    expect(held).toMatchObject({ result: "stuck-raised", requestId: expect.any(String) });
    const request = await w.app.resolve(RequestsToken).get(idOf("request", String(held.requestId)));
    expect(request).toMatchObject({ ok: true, value: { state: { stage: "open" } } });
    const change = await changes.get(w.changeId);
    expect(change.ok && change.value.state).toMatchObject({ phase: { phaseId: "build" } });
  });
});
