import { afterEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import {
  defineGateOf,
  requestDefineGate,
  type GateServices,
} from "../../../../apps/web/src/lib/server/composition/change-agent/define-gate.ts";
import {
  ChangesToken,
  DurableDocsToken,
  RequestsToken,
  ReviewsToken,
  SessionPoolToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { changeQuestionOf } from "../../../../apps/web/src/lib/server/composition/change-agent/question.ts";
import { addTerm, GATE, requestedGate, writeDrafts } from "./gate-support.ts";
import { agentHarness, callerOf, userAnswers, type AgentWorld, call } from "./support.ts";

const NO_EVIDENCE = { ...GATE, claims: [], evidence: [] };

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
    expect(await citedBy(w, view.id)).toEqual([
      [`ref:change/${w.changeId}@${version}`, "current"],
      [`ref:document/change-document%3A${w.changeId}@1`, "current"],
      [`ref:document/spec-delta%3A${w.changeId}@1`, "current"],
    ]);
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
    const requests = w.app.resolve(RequestsToken);
    const gateState = requests.gateState;
    requests.gateState = async (changeId, phaseId, iteration) => {
      requests.gateState = gateState;
      const checked = await gateState(changeId, phaseId, iteration);
      await userAnswers(w.app).approve(first.requestId);
      return checked;
    };
    const result = await call(w, "request_gate", GATE);
    expect(result).toMatchObject({ outcome: "failed", code: "gate-approved" });
    expect(await gatesOf(w)).toHaveLength(1);
  });

  test("the port refuses an approved gate without the state check", async () => {
    const w = await ready();
    const first = await requestedGate(w);
    await userAnswers(w.app).approve(first.requestId);
    const requested = await defineGateOf(w.app)(callerOf(w), NO_EVIDENCE);
    expect(requested).toMatchObject({ ok: false, error: { code: "gate-approved" } });
    expect(await gatesOf(w)).toHaveLength(1);
  });

  test("an approval after the gate was read leaves the approved gate alone", async () => {
    const w = await ready();
    const first = await requestedGate(w);
    const approved = await viewOf(w, first.requestId);
    const requests = w.app.resolve(RequestsToken);
    const racing: GateServices = {
      changes: w.app.resolve(ChangesToken),
      docs: w.app.resolve(DurableDocsToken),
      requests: {
        open: (raw) => requests.open(raw),
        revise: (id, content, by) => requests.revise(id, content, by),
        gateState: async (changeId, phaseId, iteration) => {
          const before = await requests.gateState(changeId, phaseId, iteration);
          await userAnswers(w.app).approve(first.requestId);
          return before;
        },
      },
    };
    const result = await requestDefineGate(racing, callerOf(w), NO_EVIDENCE);
    expect(result).toMatchObject({ ok: false, error: { code: "request-closed" } });
    expect(await gatesOf(w)).toHaveLength(1);
    expect((await viewOf(w, first.requestId)).content).toEqual(approved.content);
  });

  test("a gate approved since it was read as absent is not opened again", async () => {
    const w = await ready();
    const first = await requestedGate(w);
    await userAnswers(w.app).approve(first.requestId);
    const requests = w.app.resolve(RequestsToken);
    const racing: GateServices = {
      changes: w.app.resolve(ChangesToken),
      docs: w.app.resolve(DurableDocsToken),
      requests: {
        open: (raw) => requests.open(raw),
        revise: (id, content, by) => requests.revise(id, content, by),
        gateState: async () => ({ state: "none" }),
      },
    };
    const result = await requestDefineGate(racing, callerOf(w), NO_EVIDENCE);
    expect(result).toMatchObject({ ok: false, error: { code: "gate-approved" } });
    expect(await gatesOf(w)).toHaveLength(1);
  });

  test.each(["invalid", "empty"])("Spec broken after the request: %s", async (variant) => {
    const w = await harness.started();
    await call(w, "write_change_document", { problem: "p", scope: "s" });
    const edit = async (operation: unknown) => {
      const result = await call(w, "edit_spec_delta", { operations: [operation] });
      return JSON.parse(JSON.stringify(result)).data as { applied: { item: string }[] };
    };
    const term = (name: string, definition: string) => ({
      op: "add",
      kind: "glossary-term",
      content: { term: name, definition },
    });
    const added = await edit(term("Burst", "Many requests"));
    const gate = await requestedGate(w);
    const operation =
      variant === "empty" ? { op: "remove", item: added.applied[0]?.item } : term("Broken", "");
    expect((await edit(operation)).applied).toHaveLength(1);
    await expect(userAnswers(w.app).approve(gate.requestId)).rejects.toThrow(
      "gate-conditions-unmet",
    );
    expect((await viewOf(w, gate.requestId)).state.stage).toBe("open");
    expect((await edit(term("Quota", "A cap"))).applied).toHaveLength(1);
  });

  test("Phase left during the request", async () => {
    const w = await harness.started();
    await call(w, "write_change_document", { problem: "p", scope: "s" });
    const added = await call(w, "edit_spec_delta", {
      operations: [
        { op: "add", kind: "glossary-term", content: { term: "Burst", definition: "Many." } },
      ],
    });
    const { applied } = JSON.parse(JSON.stringify(added)).data as { applied: { item: string }[] };
    const requests = w.app.resolve(RequestsToken);
    const open = requests.open;
    requests.open = async (raw) => {
      requests.open = open;
      await call(w, "edit_spec_delta", {
        operations: [{ op: "remove", item: applied[0]?.item }],
      });
      const moved = await w.app.resolve(ChangesToken).nextPhase(w.changeId, "user");
      expect(moved.ok).toBe(true);
      // The delta the gate cites exists again, so that the request is stored.
      const refilled = await w.app.resolve(DurableDocsToken).writeDelta({
        projectId: w.projectId,
        changeId: w.changeId,
        op: "add",
        kind: "glossary-term",
        content: { term: "Quota", definition: "A cap." },
      });
      expect(refilled.ok).toBe(true);
      return open(raw);
    };

    const result = await call(w, "request_gate", GATE);

    expect(result).toMatchObject({ outcome: "failed", code: "phase-changed" });
    expect((await gatesOf(w)).map((row) => row.state)).toEqual(["withdrawn"]);
  });

  test("Phase left while the open gate is revised", async () => {
    const w = await harness.started();
    await call(w, "write_change_document", { problem: "p", scope: "s" });
    const added = await call(w, "edit_spec_delta", {
      operations: [
        { op: "add", kind: "glossary-term", content: { term: "Burst", definition: "Many." } },
      ],
    });
    const { applied } = JSON.parse(JSON.stringify(added)).data as { applied: { item: string }[] };
    await requestedGate(w);
    const requests = w.app.resolve(RequestsToken);
    const revise = requests.revise;
    requests.revise = async (...args) => {
      requests.revise = revise;
      await call(w, "edit_spec_delta", {
        operations: [{ op: "remove", item: applied[0]?.item }],
      });
      const moved = await w.app.resolve(ChangesToken).nextPhase(w.changeId, "user");
      expect(moved.ok).toBe(true);
      return revise(...args);
    };

    const result = await call(w, "request_gate", GATE);

    expect(result).toMatchObject({ outcome: "failed", code: "phase-changed" });
    expect((await gatesOf(w)).map((row) => row.state)).toEqual(["withdrawn"]);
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

  test("Open review findings", async () => {
    const w = await ready();
    const reviews = w.app.resolve(ReviewsToken);
    const round = await reviews.openRound({
      changeId: w.changeId,
      subject: { kind: "change" },
      reviewerSession: "reviewer-1",
    });
    if (!round.ok) throw new Error(round.error.code);
    const submitted = await reviews.submitFindings(round.value.id, [
      {
        severity: "major",
        category: "defect",
        title: "Cap is not testable",
        location: { kind: "file", path: "openspec/limits.md" },
        evidence: "no number is given",
        fix: "state the cap",
      },
    ]);
    if (!submitted.ok) throw new Error(submitted.error.code);
    const [finding] = submitted.value.accepted;
    if (finding === undefined) throw new Error(JSON.stringify(submitted.value.refused));
    const completed = await reviews.completeReview(round.value.id);
    if (!completed.ok) throw new Error(completed.error.code);
    expect(await call(w, "request_gate", GATE)).toEqual({
      outcome: "failed",
      code: "open-findings",
      message: `the review has open findings: ${finding.id}: Cap is not testable`,
    });
    expect(await gatesOf(w)).toEqual([]);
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
  test("a question about a change that closed meanwhile is refused as closed", async () => {
    const w = await harness.started();
    expect((await w.app.resolve(ChangesToken).abandon(w.changeId, "user")).ok).toBe(true);
    const asked = await changeQuestionOf(w.app)(callerOf(w), {
      ask: "Socket or port?",
      whyNow: "w",
      options: [],
      evidence: [],
      onLater: "l",
    });
    expect(asked).toMatchObject({ ok: false, error: { code: "change-closed" } });
  });

  test("a question is opened without reading the gate of the phase", async () => {
    const w = await harness.started();
    const changes = w.app.resolve(ChangesToken);
    const phaseGate = changes.phaseGate;
    changes.phaseGate = async () => {
      throw new Error("the gate was read");
    };
    const asked = await changeQuestionOf(w.app)(callerOf(w), {
      ask: "Socket or port?",
      whyNow: "w",
      options: [
        { id: "a", label: "Socket", consequence: "s", recommended: true },
        { id: "b", label: "Port", consequence: "p", recommended: false },
      ],
      evidence: [{ kind: "change", id: w.changeId, version: 3 }],
      onLater: "l",
    });
    changes.phaseGate = phaseGate;
    expect(asked.ok).toBe(true);
  });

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
