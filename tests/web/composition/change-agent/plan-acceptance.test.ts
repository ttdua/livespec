import { afterEach, describe, expect, test } from "bun:test";
import { idOf, isRecord, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { requirement } from "../../../../apps/web/src/lib/features/dev-fixture/server/specs-seed.ts";
import {
  ChangesToken,
  InputQueueToken,
  UnitsToken,
  UserAnswersToken,
  VerifyRunnerToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import {
  startBaseReports,
  startUnits,
} from "../../../../apps/web/src/lib/server/composition/wire-units.ts";
import { startEffects } from "../../../../apps/web/src/lib/server/composition/wire.ts";
import { until } from "../../support/sessions.ts";
import { holderOf } from "../support/restarts.ts";
import { GATE } from "./gate-support.ts";
import { HeldVerify, openPlanGatesOf, REQUIREMENT, unitArg } from "./plan-support.ts";
import {
  agentHarness,
  agentOf,
  closeAgents,
  settled,
  userAnswers,
  type Agent,
  type Running,
} from "./support.ts";

const harness = agentHarness();
afterEach(async () => {
  await closeAgents();
  await harness.cleanUp();
});

const ENDED = "The base runs of the plan have ended.";

const appliedItem = (data: Record<string, unknown>): string => {
  const [first]: unknown[] = Array.isArray(data.applied) ? data.applied : [];
  if (!isRecord(first)) throw new Error(JSON.stringify(data));
  return String(first.item);
};

/** From a briefed `define` to `plan` through the agent's tools, the Define gate approved. */
async function toPlan(app: Scope, agent: Agent): Promise<string> {
  await agent.ok("write_change_document", { problem: "Burst traffic", scope: "The API" });
  const add = async (kind: string, content: unknown) =>
    appliedItem(await agent.ok("edit_spec_delta", { operations: [{ op: "add", kind, content }] }));
  const capability = await add("capability", {
    name: "rate-limit",
    purpose: "Caps requests.",
    paths: ["src/limits/**"],
  });
  const requirementId = await add(
    "requirement",
    requirement(idOf("doc", capability), REQUIREMENT, "Requests SHALL be capped."),
  );
  const gate = await agent.ok("request_gate", GATE);
  await userAnswers(app).approve(String(gate.requestId));
  expect(await agent.ok("next_phase")).toMatchObject({ result: "moved", phase: "plan" });
  return requirementId;
}

/** A briefed app whose base runs the test ends, with its agent in `plan`. */
async function planning() {
  const verify = new HeldVerify();
  const w = await harness.briefed({ verify });
  await startUnits(w.app);
  await startEffects(w.app);
  const agent = await agentOf(w, w.s1);
  const requirementId = await toPlan(w.app, agent);
  return { ...w, verify, agent, requirementId };
}

const plan = (requirementId: string, names: readonly string[]) => ({
  units: names.map((name) => unitArg(name, requirementId)),
});

const reportsTo = async ({ app }: Running, sessionId: SessionId) =>
  (await app.resolve(InputQueueToken).list({ sessionId })).filter((input) =>
    input.idempotencyKey.startsWith("units:base-runs:"),
  );

/**
 * Ends the runs that are going, one for each unit of `started`, then lets the main session read
 * the one message, which names every unit of `names`.
 */
async function runsEnd(
  w: Awaited<ReturnType<typeof planning>>,
  names: readonly string[],
  started: readonly string[] = names,
): Promise<void> {
  const before = (await reportsTo(w, w.s1)).length;
  for (const _ of started) await w.verify.endNext();
  await until(async () => (await reportsTo(w, w.s1)).length > before, "the message");
  await settled(w, w.changeId, w.s1);
  const told = w.port.delivered(w.s1).filter((input) => input.text.includes(ENDED));
  expect(told.at(-1)?.text).toBe([ENDED, ...names.map((name) => `- ${name}: red`)].join("\n"));
}

const unitsOf = async ({ app, changeId }: Running) =>
  (await app.resolve(UnitsToken).listUnits(changeId)).units;

async function approveWithSubagent(w: Awaited<ReturnType<typeof planning>>, requestId: string) {
  const { contentVersion } = await userAnswers(w.app).view(requestId);
  const edits = (await unitsOf(w)).map(({ id, classification: { difficulty, tags } }) => ({
    unit: id,
    difficulty,
    tags,
    buildMode: "subagent",
  }));
  const answered = await w.app
    .resolve(UserAnswersToken)
    .answer(idOf("request", requestId), { optionId: "approve", contentVersion, proposal: edits });
  expect(answered.ok).toBe(true);
}

describe("From an approved spec to build in the app", () => {
  test("From define to build", async () => {
    const w = await planning();
    const { agent, requirementId } = w;
    const written = await agent.ok("write_plan", plan(requirementId, ["form"]));
    expect(written.messageFollows).toBe(true);
    await runsEnd(w, ["form"]);

    const asked = await agent.ok("request_gate", GATE);
    await userAnswers(w.app).requestChanges(String(asked.requestId), "Add the API unit");
    await settled(w, w.changeId, w.s1);
    const again = await agent.ok("write_plan", plan(requirementId, ["form", "api"]));
    expect(again.messageFollows).toBe(true);
    await runsEnd(w, ["form", "api"], ["api"]);
    expect(await agent.ok("request_gate", GATE)).toEqual({ requestId: asked.requestId, round: 2 });
    await approveWithSubagent(w, String(asked.requestId));

    expect(await agent.ok("next_phase")).toMatchObject({ result: "moved", phase: "build" });

    await until(async () => {
      const view = await w.app.resolve(UnitsToken).listUnits(w.changeId);
      return view.plan?.lock !== undefined;
    }, "the plan locked");
    expect((await unitsOf(w)).map((unit) => unit.classification)).toMatchObject([
      { buildMode: "subagent", buildModeBy: "user" },
      { buildMode: "subagent", buildModeBy: "user" },
    ]);
  });

  test("Restart while the runs are going", async () => {
    const w = await planning();
    const written = await w.agent.ok("write_plan", plan(w.requirementId, ["form"]));
    expect(written.messageFollows).toBe(true);
    await settled(w, w.changeId, w.s1);
    await closeAgents();
    await harness.stop(w.app);

    const verify = new HeldVerify();
    const restarted = await harness.restart(true, { verify });
    await startUnits(restarted.app);
    await restarted.app.resolve(VerifyRunnerToken).recover();
    await startBaseReports(restarted.app);
    const after = { ...restarted, projectId: w.projectId, changeId: w.changeId };
    const current = await holderOf(after.app, w.changeId);

    await until(async () => (await reportsTo(after, current)).length > 0, "the message");
    await settled(after, w.changeId, current);
    expect((await reportsTo(after, current)).map((input) => input.text)).toEqual([
      `${ENDED}\n- form: could not run (cancelled)`,
    ]);
    const agent = await agentOf(after, current);
    const refused = (await agent.answerOf("request_gate", GATE)).text;
    expect(refused).toContain('"code":"base-run-pending"');
    expect(refused).toContain('"messageFollows":true');
    await verify.endNext();
    await until(async () => (await reportsTo(after, current)).length > 1, "the second message");
    await settled(after, w.changeId, current);
    expect((await reportsTo(after, current)).map((input) => input.text)).toEqual([
      `${ENDED}\n- form: could not run (cancelled)`,
      `${ENDED}\n- form: red`,
    ]);
    expect((await agent.ok("request_gate", GATE)).round).toBe(1);
    expect(await openPlanGatesOf({ ...w, ...after })).toHaveLength(1);
  });

  test("Plan written after the approval", async () => {
    const w = await planning();
    await w.agent.ok("write_plan", plan(w.requirementId, ["form"]));
    await runsEnd(w, ["form"]);
    const gate = await w.agent.ok("request_gate", GATE);
    await userAnswers(w.app).approve(String(gate.requestId));

    const late = await w.agent.answerOf("write_plan", plan(w.requirementId, ["form", "api"]));

    expect(late).toMatchObject({
      failed: true,
      text: "refused: the gate of this iteration is approved",
    });
    expect(await unitsOf(w)).toHaveLength(1);
    const change = await w.app.resolve(ChangesToken).get(w.changeId);
    expect(change.ok && change.value.state).toMatchObject({ phase: { phaseId: "plan" } });
  });
});
