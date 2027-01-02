import { afterEach, describe, expect, test } from "bun:test";
import { domainError, idOf } from "@livespec/contracts";
import { changeDraftsOf } from "../../../apps/web/src/lib/server/composition/change-agent/delta.ts";
import {
  DurableDocsToken,
  InputQueueToken,
  RequestsToken,
  ReviewsToken,
  StoreToken,
  UserAnswersToken,
} from "../../../apps/web/src/lib/server/composition/tokens.ts";
import type { AppAdapters } from "../../../apps/web/src/lib/server/composition/wire.ts";
import { addTerm, requestedGate, writeDrafts } from "./change-agent/gate-support.ts";
import {
  agentHarness,
  callerOf,
  livingItem,
  userAnswers,
  type AgentWorld,
} from "./change-agent/support.ts";
import { beforeNthTransaction, countTransactions } from "./support/before-transaction.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

async function gated(extra: Partial<AppAdapters> = {}) {
  const w = await harness.briefed(extra);
  await writeDrafts(w);
  const { requestId } = await requestedGate(w);
  return { w, id: idOf("request", requestId) };
}

type Gated = Awaited<ReturnType<typeof gated>>;

const viewOf = (w: AgentWorld, id: string) => userAnswers(w.app).view(id);
const versionOf = async (w: AgentWorld, id: string) => (await viewOf(w, id)).contentVersion;
const answerInputs = async (w: AgentWorld) =>
  (await w.app.resolve(InputQueueToken).list({ sessionId: w.s1 })).filter(
    (i) => i.class === "answer",
  );

async function approve({ w, id }: Gated, contentVersion: string, optionId = "approve") {
  const done = await w.app.resolve(UserAnswersToken).answer(id, { optionId, contentVersion });
  return done.ok ? "ok" : done.error.code;
}

/**
 * Runs `edit` once, between the reads of the next call of `send` and the transaction that stores
 * it: just before the last of the transactions that `probe`, a refused twin of `send`, opens.
 */
async function editedWhileSending<T>(
  w: AgentWorld,
  calls: { probe: () => Promise<unknown>; edit: () => Promise<void>; send: () => Promise<T> },
): Promise<T> {
  const db = w.app.resolve(StoreToken);
  const opened = await countTransactions(db, calls.probe);
  let edited = false;
  beforeNthTransaction(db, opened, async () => {
    await calls.edit();
    edited = true;
  });
  const sent = await calls.send();
  expect(edited).toBe(true);
  return sent;
}

describe("Answer checks wiring", () => {
  test("Spec edited during an approval", async () => {
    const gate = await gated();
    const { w, id } = gate;
    const contentVersion = await versionOf(w, id);
    const result = await editedWhileSending(w, {
      probe: () => approve(gate, contentVersion, "no-such-option"),
      edit: () => addTerm(w, "Window"),
      send: () => approve(gate, contentVersion),
    });
    expect(result).toBe("stale");
    const view = await viewOf(w, id);
    expect(view.state).toEqual({ stage: "open", awaitingRevision: false });
    expect(await w.app.resolve(DurableDocsToken).draft(w.projectId, w.changeId)).toMatchObject({
      ops: [{ content: { term: "Burst" } }, { content: { term: "Window" } }],
    });
    expect(await answerInputs(w)).toEqual([]);
    expect(await approve(gate, view.contentVersion)).toBe("ok");
  });

  test("Draft edited while Request changes is submitted", async () => {
    const { w, id } = await gated();
    const contentVersion = await versionOf(w, id);
    const send = async (notes: string) => {
      const done = await w.app
        .resolve(UserAnswersToken)
        .requestChanges(id, { notes, contentVersion });
      return done.ok ? "ok" : done.error.code;
    };
    const result = await editedWhileSending(w, {
      probe: () => send(" "),
      edit: async () => {
        const written = await changeDraftsOf(w.app).writeDocument(callerOf(w), {
          problem: "Longer bursts",
        });
        if (!written.ok) throw new Error(written.error.code);
      },
      send: () => send("Split it"),
    });
    expect(result).toBe("stale");
    expect((await viewOf(w, id)).state).toEqual({ stage: "open", awaitingRevision: false });
    expect(await answerInputs(w)).toEqual([]);
  });

  test("Cited requirement edited during an answer", async () => {
    const w = await harness.briefed();
    const docs = w.app.resolve(DurableDocsToken);
    const capabilityId = await livingItem(w, "capability", {
      name: "limits",
      purpose: "Cap traffic",
      paths: [],
    });
    const requirement = {
      capabilityId,
      name: "Per-IP cap",
      text: "The API SHALL cap requests.",
      // oxlint-disable-next-line unicorn/no-thenable -- Scenario.then is part of the contract
      scenarios: [{ name: "Over the cap", when: ["too many"], then: ["refused"] }],
    };
    const requirementId = await livingItem(w, "requirement", requirement);
    const opened = await w.app.resolve(RequestsToken).open({
      projectId: w.projectId,
      kind: "question",
      subject: { kind: "change", changeId: w.changeId },
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      asker: w.s1,
      content: {
        ask: "Which cap?",
        whyNow: "Blocks the spec",
        evidence: [{ kind: "requirement", id: requirementId, version: 1 }],
        options: [{ id: "a", label: "Ten", consequence: "caps at ten" }],
        ifNotAnswered: { blocking: true, onLater: "It waits" },
      },
    });
    if (!opened.ok) throw new Error(opened.error.code);
    const gate = { w, id: opened.value.id };
    const contentVersion = await versionOf(w, gate.id);
    const result = await editedWhileSending(w, {
      probe: () => approve(gate, contentVersion, "no-such-option"),
      edit: async () => {
        const changeId = idOf("change", "other-change");
        const written = await docs.writeDelta({
          projectId: w.projectId,
          changeId,
          op: "change",
          kind: "requirement",
          itemId: requirementId,
          content: { ...requirement, text: "The API SHALL cap requests at ten." },
        });
        if (!written.ok) throw new Error(written.error.code);
        const applied = await docs.applyOnMerge(w.projectId, changeId);
        if (!applied.ok) throw new Error(applied.error.code);
      },
      send: () => approve(gate, contentVersion, "a"),
    });
    expect(result).toBe("stale");
  });

  /** An open Plan gate of a change that is still in `define`, so the real check refuses it. */
  async function planGate(extra: Partial<AppAdapters> = {}) {
    const w = await harness.briefed(extra);
    const capabilityId = await livingItem(w, "capability", {
      name: "limits",
      purpose: "Cap traffic",
      paths: [],
    });
    const opened = await w.app.resolve(RequestsToken).open({
      projectId: w.projectId,
      kind: "plan-gate",
      subject: { kind: "change", changeId: w.changeId },
      origin: { phaseId: "plan", phaseKind: "plan", iteration: 1 },
      asker: w.s1,
      content: {
        ask: "Approve the plan?",
        whyNow: "The plan is written",
        evidence: [{ kind: "capability", id: capabilityId, version: 1 }],
        ifNotAnswered: { blocking: true, onLater: "It waits" },
      },
    });
    if (!opened.ok) throw new Error(opened.error.code);
    const { id } = opened.value;
    const contentVersion = await versionOf(w, id);
    const answers = w.app.resolve(UserAnswersToken);
    const send = () => answers.answer(id, { optionId: "approve", contentVersion });
    return { w, id, send };
  }

  test("a Plan gate is checked against the stored change", async () => {
    const { w, id, send } = await planGate();
    expect(await send()).toMatchObject({
      ok: false,
      error: { code: "gate-conditions-unmet", details: { code: "plan-moved" } },
    });
    expect((await viewOf(w, id)).state).toEqual({ stage: "open", awaitingRevision: false });
  });

  test("a plan approval adapter given to the app replaces the check", async () => {
    const asked: string[] = [];
    const { w, send } = await planGate({
      decoratePlanApprovals: () => ({
        prepare: async ({ changeId }) => {
          asked.push(changeId);
          return { changes: [], apply: async () => {} };
        },
      }),
    });
    expect((await send()).ok).toBe(true);
    expect(asked).toEqual([w.changeId]);
  });

  test("Define gate whose delta became invalid", async () => {
    const gate = await gated();
    await livingItem(gate.w, "glossary-term", { term: "Burst", definition: "A spike." });
    expect(await approve(gate, await versionOf(gate.w, gate.id))).toBe("gate-conditions-unmet");
    expect((await viewOf(gate.w, gate.id)).state.stage).toBe("open");
  });

  test("Finding stored through the reviews service", async () => {
    const gate = await gated();
    const { w } = gate;
    const contentVersion = await versionOf(w, gate.id);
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
    expect(await approve(gate, contentVersion)).toBe("open-findings");
  });

  test("a findings adapter given to the app replaces the check", async () => {
    const open = { id: "f1", title: "scripted", severity: "major", open: true } as const;
    const found: (typeof open)[] = [];
    const gate = await gated({
      reviewFindings: { ofPhase: async () => ({ ran: true, findings: [...found] }) },
    });
    found.push(open);
    expect(await approve(gate, await versionOf(gate.w, gate.id))).toBe("open-findings");
  });

  test("a conditions adapter given to the app replaces the check", async () => {
    const refusal = domainError("invalid-docs", "scripted");
    const gate = await gated({ gateConditions: { refusal: async () => refusal } });
    expect(await approve(gate, await versionOf(gate.w, gate.id))).toBe("gate-conditions-unmet");
  });
});
