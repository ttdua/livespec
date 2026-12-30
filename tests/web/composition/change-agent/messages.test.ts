import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { idOf, type ChangeId } from "@livespec/contracts";
import {
  ChangesToken,
  InputQueueToken,
  OrchestratorToken,
  RequestsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { OrchestratorDepsToken } from "../../../../apps/web/src/lib/server/composition/wire-orchestrator.ts";
import { startChange, until } from "../../support/sessions.ts";
import { requestedGate, writeDrafts } from "./gate-support.ts";
import { agentHarness, userAnswers, type AgentWorld, call } from "./support.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

/** A chat message in the change's thread, which the orchestrator forwards to the change. */
async function chat(w: AgentWorld, changeId: ChangeId = w.changeId): Promise<string> {
  const posted = await w.app.resolve(OrchestratorToken).postUserMessage({
    projectId: w.projectId,
    text: "Count by socket address",
    thread: { kind: "change", id: changeId },
    key: `k-${changeId}`,
  });
  if (!posted.ok) throw new Error(posted.error.code);
  return posted.value.id;
}

const inputs = (w: AgentWorld) => w.app.resolve(InputQueueToken).list({ sessionId: w.s1 });

/** Ends the running turns until the session has read `count` Inputs. */
async function delivered(w: AgentWorld, count: number): Promise<void> {
  await until(async () => {
    w.port.finishTurn(w.s1);
    return w.port.delivered(w.s1).length >= count;
  }, `Input ${count}`);
}

const acknowledge = (w: AgentWorld) => call(w, "acknowledge_message", { line: "On it" });

const acknowledged = async (w: AgentWorld) =>
  (await inputs(w)).filter((i) => i.state === "acknowledged").map((i) => i.text);

describe("Message tools of the main agent", () => {
  test("Context and phase entry are skipped", async () => {
    const w = await harness.started();
    const messageId = await chat(w);
    await delivered(w, 3);
    expect(await acknowledge(w)).toMatchObject({ outcome: "ok", data: { messageId } });
    expect(await acknowledged(w)).toEqual(["Count by socket address"]);
  });

  test("Only application instructions", async () => {
    const w = await harness.started();
    expect(w.port.delivered(w.s1)).toHaveLength(2);
    expect(await acknowledge(w)).toMatchObject({
      outcome: "failed",
      code: "nothing-to-acknowledge",
    });
    expect(await acknowledged(w)).toEqual([]);
  });

  test("a discussion message is acknowledged without a message id", async () => {
    const w = await harness.started();
    await writeDrafts(w);
    const gate = await requestedGate(w);
    await userAnswers(w.app).discuss(gate.requestId, "Why per address?");
    await delivered(w, 3);
    const result = await acknowledge(w);
    expect(result).toMatchObject({ outcome: "ok" });
    expect(result).not.toHaveProperty("data.messageId");
    expect(await acknowledged(w)).toEqual([expect.stringContaining("Why per address?")]);
  });

  test("Message of the change is handed back", async () => {
    const w = await harness.started();
    const messageId = await chat(w);
    const submitted = spyOn(w.app.resolve(OrchestratorDepsToken).conversation, "submitMessage");
    const result = await call(w, "hand_back_message", {
      message: messageId,
      reason: "needs a new change",
    });
    expect(result).toMatchObject({ outcome: "ok" });
    expect(submitted.mock.calls).toEqual([
      [w.projectId, expect.objectContaining({ id: messageId }), 2, "needs a new change"],
    ]);
  });

  test("Message of another change", async () => {
    const w = await harness.started();
    const other = await startChange(w.app, w.projectId);
    const messageId = await chat(w, other);
    const result = await call(w, "hand_back_message", { message: messageId, reason: "not mine" });
    expect(result).toMatchObject({ outcome: "failed", code: "not-attached" });
    const record = await w.app.resolve(OrchestratorDepsToken).routing.get(w.projectId, messageId);
    expect(record).toMatchObject({ ok: true, value: { current: { changeId: other } } });
  });

  test("Ready moves nothing", async () => {
    const w = await harness.started();
    const changes = w.app.resolve(ChangesToken);
    const before = await changes.row(w.changeId);
    const result = await call(w, "report_progress", { text: "spec written", mark: "ready" });
    expect(result).toMatchObject({ outcome: "ok" });
    expect((await changes.timeline(w.changeId)).at(-1)).toMatchObject({
      kind: "progress",
      reason: "spec written",
      detail: "ready",
      actor: "agent",
    });
    const after = await changes.row(w.changeId);
    if (!before.ok || !after.ok) throw new Error("no row");
    expect(after.value.state).toEqual(before.value.state);
    expect(after.value.status).toEqual(before.value.status);
    expect(after.value.version).toBe(before.value.version);
  });
});

const threadOf = async (w: AgentWorld, requestId: string) =>
  (await userAnswers(w.app).view(requestId)).thread.map((m) => [m.author, m.text]);

describe("Reply tool", () => {
  test("Reply appears in the thread", async () => {
    const w = await harness.started();
    await writeDrafts(w);
    const gate = await requestedGate(w);
    await userAnswers(w.app).discuss(gate.requestId, "Why per address?");
    const before = await userAnswers(w.app).view(gate.requestId);
    const result = await call(w, "reply_to_request", {
      request: gate.requestId,
      text: "The limit is per address.",
    });
    expect(result).toMatchObject({ outcome: "ok" });
    const after = await userAnswers(w.app).view(gate.requestId);
    expect((await threadOf(w, gate.requestId)).at(-1)).toEqual([
      "agent",
      "The limit is per address.",
    ]);
    expect([after.state, after.round, after.revision]).toEqual([
      before.state,
      before.round,
      before.revision,
    ]);
  });

  test("Request of another subject", async () => {
    const w = await harness.started();
    const other = await startChange(w.app, w.projectId);
    const asker = await w.app.resolve(ChangesToken).mainSession(other);
    const opened = await w.app.resolve(RequestsToken).open({
      projectId: w.projectId,
      kind: "question",
      subject: { kind: "change", changeId: other },
      origin: { phaseId: "define", phaseKind: "specify", iteration: 1 },
      asker,
      content: {
        ask: "Socket or port?",
        whyNow: "The limiter needs an address",
        evidence: [{ kind: "change", id: other, version: 1 }],
        options: [
          { id: "a", label: "Socket", consequence: "uses the socket", recommended: true },
          { id: "b", label: "Port", consequence: "uses the port", recommended: false },
        ],
        ifNotAnswered: { blocking: false, onLater: "I use the socket" },
      },
    });
    if (!opened.ok) throw new Error(opened.error.code);
    const result = await call(w, "reply_to_request", { request: opened.value.id, text: "Socket" });
    expect(result).toMatchObject({ outcome: "failed", code: "not-the-asker" });
    expect(await threadOf(w, opened.value.id)).toEqual([]);
  });

  test("an unknown request is not found", async () => {
    const w = await harness.started();
    const result = await call(w, "reply_to_request", {
      request: idOf("request", "nope"),
      text: "Socket",
    });
    expect(result).toMatchObject({ outcome: "failed", code: "request-not-found" });
  });
});
