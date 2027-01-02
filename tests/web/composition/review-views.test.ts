import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type DocId } from "@livespec/contracts";
import { itemVersion } from "../../../apps/web/src/lib/features/dialogs/domain.ts";
import {
  ChangesToken,
  DefineGateToken,
  DurableDocsToken,
  PlanGateToken,
  RequestViewsToken,
  ShapingReviewToken,
  ShapingsToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { changeDraftsOf } from "../../../apps/web/src/lib/server/composition/change-agent/delta.ts";
import { GATE, requestedGate, writeDrafts } from "./change-agent/gate-support.ts";
import {
  answerOf,
  HeldVerify,
  planHarness,
  REQUIREMENT,
  runsEnded,
  SCENARIO,
  unitArg,
} from "./change-agent/plan-support.ts";
import {
  agentHarness,
  call,
  callerOf,
  livingItem,
  type AgentWorld,
} from "./change-agent/support.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

const cap = (capabilityId: DocId) => ({
  capabilityId,
  name: "Per-IP cap",
  text: "Each IP SHALL be capped.",
  // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
  scenarios: [{ name: "Over cap", when: ["a client floods"], then: ["it is refused"] }],
});

/**
 * A gate whose delta adds a term, a capability and a requirement with a scenario, and removes a
 * living capability.
 */
async function gated() {
  const w = await harness.started();
  const old = await livingItem(w, "capability", { name: "legacy", purpose: "Old.", paths: [] });
  const host = await livingItem(w, "capability", { name: "api", purpose: "Serves.", paths: [] });
  await writeDrafts(w);
  const edited = await changeDraftsOf(w.app).editDelta(callerOf(w), [
    { op: "remove", item: old },
    { op: "add", kind: "capability", content: { name: "limits", purpose: "Caps.", paths: [] } },
    { op: "add", kind: "requirement", content: cap(host) },
  ]);
  if (!edited.ok || edited.value.refused.length > 0) throw new Error("delta not edited");
  const gate = await requestedGate(w);
  return { w, requestId: idOf("request", gate.requestId) };
}

const viewOf = (w: AgentWorld, id: ReturnType<typeof idOf<"request">>) =>
  w.app.resolve(DefineGateToken).view(id);

describe("review views through the composition", () => {
  test("Whole spec is read in the gate", async () => {
    const { w, requestId } = await gated();
    const view = await viewOf(w, requestId);
    expect(view?.document).toEqual({ problem: "Bursts", scope: "api" });
    if (view?.delta.kind !== "shown") throw new Error("no delta");
    const operations = await w.app.resolve(DurableDocsToken).delta(w.changeId);
    const entries = [
      ...view.delta.capabilities.flatMap((group) => [group.entry, ...group.requirements]),
      ...view.delta.others,
    ].filter((entry) => entry !== undefined);
    expect(entries.map((entry) => entry.key).toSorted()).toEqual(
      operations.map((operation) => operation.itemId).toSorted(),
    );
    const added = view.delta.capabilities.find((group) => group.name === "api")?.requirements;
    expect(added).toMatchObject([
      {
        mark: "new",
        label: "Per-IP cap",
        scenarios: [
          {
            name: "Over cap",
            state: "new",
            whenLines: [[{ kind: "same", text: "a client floods" }]],
            thenLines: [[{ kind: "same", text: "it is refused" }]],
          },
        ],
      },
    ]);
    expect([view.editedSinceAsked, view.newerThanAnswer]).toEqual([false, false]);
    const answered = await w.app.resolve(UserAnswersToken).answer(requestId, {
      optionId: "approve",
      contentVersion: view.contentVersion,
    });
    expect(answered.ok).toBe(true);
  });

  test("Edited after the question", async () => {
    const { w, requestId } = await gated();
    const before = await viewOf(w, requestId);
    await changeDraftsOf(w.app).editDelta(callerOf(w), [
      { op: "add", kind: "glossary-term", content: { term: "Late", definition: "After." } },
    ]);
    const view = await viewOf(w, requestId);
    expect(view?.editedSinceAsked).toBe(true);
    expect(view?.contentVersion).not.toBe(before?.contentVersion);
    if (view?.delta.kind !== "shown") throw new Error("no delta");
    expect(view.delta.others).toHaveLength(2);
    const answered = await w.app.resolve(UserAnswersToken).answer(requestId, {
      optionId: "approve",
      contentVersion: view.contentVersion,
    });
    expect(answered.ok).toBe(true);
  });

  test("Request of another kind", async () => {
    const w = await harness.started();
    const asked = await call(w, "ask_question", {
      question: "Keep the cap?",
      whyNow: "A rule is needed",
      candidates: [
        { label: "Yes", recommended: true, consequence: "It goes on" },
        { label: "No", consequence: "It stops" },
      ],
      evidence: [`ref:change/${w.changeId}@1`],
      ifLater: "It waits",
    });
    if (asked.outcome !== "ok") throw new Error(JSON.stringify(asked));
    const { requestId } = JSON.parse(JSON.stringify(asked.data)) as { requestId: string };
    expect(await viewOf(w, idOf("request", requestId))).toBeUndefined();
    expect(await viewOf(w, idOf("request", "request_nope"))).toBeUndefined();
  });
});

const proposed = (base: string, over: Record<string, unknown> = {}) => ({
  base,
  intent: `Intent of ${base}`,
  scope: "api",
  outOfScope: "ui",
  ...over,
});

/** A Shaping with a submitted brief whose second change depends on the first. */
async function inReview() {
  const w = await harness.started();
  const shapings = w.app.resolve(ShapingsToken);
  const shaping = await shapings.open(
    {
      projectId: w.projectId,
      title: "Cap bursts",
      sources: [{ kind: "message", messageId: "m1", version: "v1" }],
    },
    "user",
  );
  if (!shaping.ok) throw new Error(shaping.error.code);
  const submitted = await shapings.submitBrief(
    shaping.value.id,
    {
      decisions: ["cap it"],
      changes: [proposed("rate-limit"), proposed("route-cap", { dependsOn: [{ proposed: 0 }] })],
    },
    "agent",
  );
  if (!submitted.ok) throw new Error(submitted.error.code);
  const { state } = submitted.value;
  if (state.stage !== "active" || state.review === undefined) throw new Error("not in review");
  return { w, requestId: state.review.requestId };
}

describe("Shaping review view through the composition", () => {
  test("Rename and approve", async () => {
    const { w, requestId } = await inReview();
    const reviews = w.app.resolve(ShapingReviewToken);
    const view = await reviews.view(requestId);
    if (view?.content.kind !== "brief") throw new Error("no brief");
    expect(view.content.names).toEqual(["rate-limit", "route-cap"]);
    const edits = view.content.brief.changes.map(({ base, priority, dependsOn }) => ({
      base,
      priority,
      dependsOn,
    }));
    const renamed = [{ ...edits[0]!, base: "request-limit", priority: "high" as const }, edits[1]!];
    const names = await reviews.previewNames(requestId, renamed);
    expect(names).toEqual(["request-limit", "route-cap"]);

    const answered = await w.app.resolve(UserAnswersToken).answer(requestId, {
      optionId: "approve",
      proposal: renamed.map((edit, i) => ({ ...edit, name: names?.[i] })),
      contentVersion: view.contentVersion,
    });

    expect(answered.ok).toBe(true);
    expect(await w.app.resolve(ChangesToken).listChanges(w.projectId)).toContainEqual(
      expect.objectContaining({ name: "request-limit", priority: "high" }),
    );
    const after = await reviews.view(requestId);
    expect(after?.content).toMatchObject({
      closed: true,
      names: ["request-limit", "route-cap"],
      brief: { changes: [{ base: "request-limit", priority: "high" }, { base: "route-cap" }] },
    });
  });

  test("previewNames answers null for a cycle", async () => {
    const { w, requestId } = await inReview();
    const edit = { priority: "normal" as const };
    const cycle = [
      { ...edit, base: "rate-limit", dependsOn: [{ proposed: 1 }] },
      { ...edit, base: "route-cap", dependsOn: [{ proposed: 0 }] },
    ];
    expect(await w.app.resolve(ShapingReviewToken).previewNames(requestId, cycle)).toBeNull();
  });
});

const plans = planHarness();
afterEach(() => plans.cleanUp());

/** A requested Plan gate of the units `api` and `form`, with their base runs ended. */
async function plannedGate() {
  const w = await plans.planning();
  await answerOf(w, "write_plan", {
    units: [
      unitArg("api", w.requirementId, { tags: ["data"] }),
      unitArg("form", w.requirementId, { depends: ["api"], files: ["web/Form.svelte"] }),
    ],
  });
  await runsEnded(w);
  const gate = await answerOf(w, "request_gate", GATE);
  return { w, requestId: idOf("request", String(gate.requestId)) };
}

describe("Plan gate view through the composition", () => {
  test("Plan is read in the gate, edited and approved", async () => {
    const { w, requestId } = await plannedGate();
    const gate = w.app.resolve(PlanGateToken);
    const view = await gate.view(requestId);
    const dialog = w.app.resolve(RequestViewsToken);

    expect(view?.units.map((u) => [u.name, u.after, u.run.state, u.difficulty])).toEqual([
      ["api", [], "red", "low"],
      ["form", ["api"], "red", "low"],
    ]);
    expect(view?.units[1]).toMatchObject({
      inferred: ["frontend"],
      covered: [{ requirement: REQUIREMENT, scenarios: [SCENARIO] }],
    });
    expect(view?.coverage).toEqual([
      { requirement: REQUIREMENT, scenarios: [{ name: SCENARIO, units: ["api", "form"] }] },
    ]);
    expect(view?.attention).toEqual([
      { text: "api changes data. That is why the plan is shown to you.", blocks: false },
    ]);
    expect([view?.changedSince, view?.closed, view?.hasDelta]).toEqual([null, false, true]);
    expect((await dialog.view(requestId))?.version).toBe(view?.version);
    expect(itemVersion((await dialog.version(requestId)) ?? "")).toBe(view?.version ?? "");

    const form = view?.units[1];
    const other = form?.buildMode === "inline" ? "subagent" : "inline";
    const edit = { unit: form?.id, difficulty: "high", tags: form?.tags, buildMode: other };
    const answered = await w.app.resolve(UserAnswersToken).answer(requestId, {
      optionId: "approve",
      proposal: [edit],
      contentVersion: view?.contentVersion ?? "",
    });

    expect(answered.ok).toBe(true);
    const after = await gate.view(requestId);
    expect([after?.changedSince, after?.closed]).toEqual([null, true]);
    expect(after?.units[1]).toMatchObject({
      difficulty: "high",
      buildMode: other,
      proposedBy: "user",
    });
  });

  test("Plan written after the question: also when the gate was withdrawn", async () => {
    const { w, requestId } = await plannedGate();
    const gate = w.app.resolve(PlanGateToken);
    await answerOf(w, "write_plan", { units: [unitArg("only", w.requirementId)] });
    await answerOf(w, "return_to_phase", { phase: "define", reason: "The cap is wrong" });

    const view = await gate.view(requestId);

    expect([view?.changedSince, view?.closed]).toEqual(["asked", true]);
    expect(view?.units.map((u) => u.name)).toEqual(["only"]);
  });

  test("Base run ends while the gate is open", async () => {
    const held = new HeldVerify();
    const w = await plans.planning({ verify: held });
    const write = (verify: string) =>
      answerOf(w, "write_plan", { units: [unitArg("form", w.requirementId, { verify })] });
    await write("bun test first");
    await held.endNext();
    await runsEnded(w);
    const requestId = idOf("request", String((await answerOf(w, "request_gate", GATE)).requestId));
    await write("bun test second");
    const gate = w.app.resolve(PlanGateToken);
    const dialog = w.app.resolve(RequestViewsToken);
    const running = await gate.view(requestId);
    expect(running?.units[0]?.run.state).toBe("running");
    expect(running?.blocked).toBe(
      "The checks on the base are still running. Try again when they have ended.",
    );
    const answer = {
      id: requestId,
      choice: "option:approve",
      ownAnswer: "",
      notes: "",
      proposal: "",
      contentVersion: running?.contentVersion ?? "",
    };
    expect(await dialog.answer(answer)).toMatchObject({
      ok: false,
      error: { code: "gate-conditions-unmet", details: { kind: "plan-gate" } },
    });

    await held.endNext();
    await runsEnded(w);

    expect(itemVersion((await dialog.version(requestId)) ?? "")).not.toBe(running?.version);
    const ended = await gate.view(requestId);
    expect([ended?.contentVersion, ended?.blocked]).toEqual([running?.contentVersion, undefined]);
    expect((await dialog.answer(answer)).ok).toBe(true);
  });

  test("Request of another kind", async () => {
    const w = await harness.started();
    expect(
      await w.app.resolve(PlanGateToken).view(idOf("request", "request_nope")),
    ).toBeUndefined();
  });
});
