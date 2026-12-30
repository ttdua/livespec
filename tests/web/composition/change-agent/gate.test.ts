import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import { defineGateOf } from "../../../../apps/web/src/lib/server/composition/change-agent/gate.ts";
import {
  ChangesToken,
  RequestsToken,
  SessionPoolToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { addTerm, call, GATE, requestedGate, writeDrafts } from "./gate-support.ts";
import { agentHarness, callerOf, userAnswers, type AgentWorld } from "./support.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

async function ready() {
  const w = await harness.started();
  await writeDrafts(w);
  return w;
}

const gatesOf = async (w: AgentWorld) =>
  (
    await w.app.resolve(RequestsToken).listByItem(w.projectId, {
      kind: "change",
      changeId: w.changeId,
    })
  ).filter((row) => row.kind === "define-gate");

const viewOf = (w: AgentWorld, id: string) => userAnswers(w.app).view(id);

const citedBy = async (w: AgentWorld, id: string) =>
  (await viewOf(w, id)).evidence.map((e) => [formatReference(e.reference), e.status]);

const change = async (w: AgentWorld) => {
  const found = await w.app.resolve(ChangesToken).get(w.changeId);
  if (!found.ok) throw new Error(found.error.code);
  return found.value;
};

describe("Gate request tool", () => {
  test("Gate cites the drafts", async () => {
    const w = await ready();
    const gate = await requestedGate(w);
    const { version } = await change(w);
    expect(gate.round).toBe(1);
    expect(await citedBy(w, gate.requestId)).toEqual([
      [`ref:change/${w.changeId}@${version}`, "current"],
      [`ref:document/change-document%3A${w.changeId}@1`, "current"],
      [`ref:document/spec-delta%3A${w.changeId}@1`, "current"],
    ]);
    const view = await viewOf(w, gate.requestId);
    expect(view).toMatchObject({
      asker: w.s1,
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      content: { ifNotAnswered: { blocking: true, onLater: "It waits" } },
    });
  });

  test("the agent's evidence follows the drafts, each item once", async () => {
    const w = await ready();
    const { version } = await change(w);
    const cited = `ref:change/${w.changeId}@${version}`;
    const result = await call(w, "request_gate", {
      ...GATE,
      claims: [{ text: "Bounded", evidence: [cited] }],
      evidence: [`ref:document/spec-delta%3A${w.changeId}@9`, cited],
    });
    expect(result.outcome).toBe("ok");
    const [row] = await gatesOf(w);
    const view = await viewOf(w, row?.id ?? "");
    expect(view.content.evidence).toHaveLength(3);
    expect(view.content.briefing).toMatchObject([{ text: "Bounded" }]);
  });

  test("Next round after Request changes", async () => {
    const w = await ready();
    const first = await requestedGate(w);
    await userAnswers(w.app).requestChanges(first.requestId, "Split the scenario");
    await addTerm(w, "Quota");
    expect(await requestedGate(w)).toEqual({ requestId: first.requestId, round: 2 });
    await userAnswers(w.app).approve(first.requestId);
    expect((await viewOf(w, first.requestId)).state.stage).toBe("answered");
  });

  test("Approved while the gate is requested", async () => {
    const w = await ready();
    const first = await requestedGate(w);
    await userAnswers(w.app).approve(first.requestId);
    const requested = await defineGateOf(w.app)(callerOf(w), { ...GATE, claims: [], evidence: [] });
    expect(requested).toMatchObject({ ok: false, error: { code: "gate-approved" } });
    expect(await gatesOf(w)).toHaveLength(1);
  });

  test("Gate revised before an answer", async () => {
    const w = await ready();
    const first = await requestedGate(w);
    const before = await viewOf(w, first.requestId);
    await addTerm(w, "Quota");
    expect(await requestedGate(w)).toEqual({ requestId: first.requestId, round: 1 });
    const after = await viewOf(w, first.requestId);
    expect(after.revision).toBeGreaterThan(before.revision);
    expect(await citedBy(w, first.requestId)).toContainEqual([
      `ref:document/spec-delta%3A${w.changeId}@2`,
      "current",
    ]);
  });

  test("Successor revises the gate", async () => {
    const w = await ready();
    const first = await requestedGate(w);
    await userAnswers(w.app).requestChanges(first.requestId, "Split the scenario");
    const replaced = await w.app.resolve(SessionPoolToken).replace(w.s1);
    if (!replaced.ok) throw new Error(replaced.error.code);
    const successor = replaced.value.session;
    expect(successor).not.toBe(w.s1);
    const old = await call(w, "request_gate", GATE);
    expect(old).toMatchObject({ outcome: "failed", code: "not-the-asker" });
    expect(await requestedGate(w, successor)).toEqual({ requestId: first.requestId, round: 2 });
  });

  test("Invalid spec", async () => {
    const w = await ready();
    const capability = await call(w, "edit_spec_delta", {
      operations: [
        {
          op: "add",
          kind: "capability",
          content: { name: "limits", purpose: "Cap traffic", paths: [] },
        },
      ],
    });
    const { applied } = JSON.parse(JSON.stringify(capability)).data as {
      applied: { item: string }[];
    };
    await call(w, "edit_spec_delta", {
      operations: [
        {
          op: "add",
          kind: "requirement",
          content: {
            capabilityId: idOf("doc", applied[0]?.item ?? ""),
            name: "Per-IP cap",
            text: "Requests SHALL be capped.",
            scenarios: [],
          },
        },
      ],
    });
    const result = await call(w, "request_gate", GATE);
    expect(result).toMatchObject({
      outcome: "failed",
      code: "invalid-docs",
      message: expect.stringContaining("scenario"),
    });
    expect(await gatesOf(w)).toEqual([]);
  });

  test("a change without a spec delta has no gate to request", async () => {
    const w = await harness.started();
    const result = await call(w, "request_gate", GATE);
    expect(result).toMatchObject({ outcome: "failed", code: "no-spec-delta" });
  });

  test("an evidence reference that does not resolve opens no gate", async () => {
    const w = await ready();
    const result = await call(w, "request_gate", {
      ...GATE,
      evidence: ["ref:requirement/nope@1"],
    });
    expect(result).toMatchObject({ outcome: "failed", code: "unresolved-evidence" });
    expect(await gatesOf(w)).toEqual([]);
  });
});

describe("Change question tool", () => {
  test("Question about the change", async () => {
    const w = await harness.started();
    const { version } = await change(w);
    const result = await call(w, "ask_question", {
      question: "Socket or port?",
      whyNow: "The limiter needs an address",
      candidates: [
        { label: "Socket", consequence: "uses the socket", recommended: true },
        { label: "Port", consequence: "uses the port" },
      ],
      evidence: [`ref:change/${w.changeId}@${version}`],
      ifLater: "I use the socket",
    });
    if (result.outcome !== "ok") throw new Error(JSON.stringify(result));
    const { requestId } = JSON.parse(JSON.stringify(result.data)) as { requestId: string };
    expect(await viewOf(w, requestId)).toMatchObject({
      kind: "question",
      subject: { kind: "change", changeId: w.changeId },
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      asker: w.s1,
      content: { ifNotAnswered: { blocking: false, onLater: "I use the socket" } },
    });
  });
});
