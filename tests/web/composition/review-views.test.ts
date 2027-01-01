import { afterEach, describe, expect, test } from "bun:test";
import { idOf, type DocId } from "@livespec/contracts";
import {
  ChangesToken,
  DefineGateToken,
  DurableDocsToken,
  ShapingReviewToken,
  ShapingsToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import { changeDraftsOf } from "../../../apps/web/src/lib/server/composition/change-agent/delta.ts";
import { requestedGate, writeDrafts } from "./change-agent/gate-support.ts";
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
