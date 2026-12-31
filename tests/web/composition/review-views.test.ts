import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import {
  DefineGateToken,
  DurableDocsToken,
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

/** A gate whose delta adds a term, adds a requirement and removes a living capability. */
async function gated() {
  const w = await harness.started();
  const old = await livingItem(w, "capability", { name: "legacy", purpose: "Old.", paths: [] });
  await writeDrafts(w);
  const edited = await changeDraftsOf(w.app).editDelta(callerOf(w), [
    { op: "remove", item: old },
    { op: "add", kind: "capability", content: { name: "limits", purpose: "Caps.", paths: [] } },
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
