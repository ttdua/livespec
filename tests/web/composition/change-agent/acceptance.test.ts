import { afterEach, describe, expect, test } from "bun:test";
import { idOf, isRecord, type ChangeId, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import { connectMcpClient } from "../../../../packages/mcp/tests/testing/http-client.ts";
import { requirement } from "../../../../apps/web/src/lib/features/dev-fixture/server/specs-seed.ts";
import { createHandle } from "../../../../apps/web/src/lib/server/composition/request.ts";
import { serveMcp } from "../../../../apps/web/src/lib/server/mcp/serve.ts";
import {
  ChangesToken,
  DurableDocsToken,
  InputQueueToken,
  McpOriginToken,
  RequestsToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { startEffects } from "../../../../apps/web/src/lib/server/composition/wire.ts";
import { requestScope } from "../../support/helpers.ts";
import { bearerOf, ScriptedAcpSessions, sessionStartOf, until } from "../../support/sessions.ts";
import { holderOf, ORIGIN, stateOf, unresumable } from "../support/restarts.ts";
import { agentHarness, userAnswers, type AgentWorld } from "./support.ts";

const harness = agentHarness();
afterEach(() => harness.cleanUp());

/** The app, the change and the agent of one main session. */
type Running = Pick<AgentWorld, "app" | "port" | "projectId" | "changeId">;

/** The main session's agent: an MCP client with the token the pool gave it, on the app's handler. */
async function agentOf({ app, port }: Running, sessionId: SessionId) {
  const handle = createHandle(() => app);
  const client = await connectMcpClient(
    (request) =>
      handle({
        event: { locals: {}, request, route: { id: "/mcp" } },
        resolve: (e) => serveMcp({ locals: { scope: requestScope(e) }, request: e.request }),
      }),
    bearerOf(port.requestOf(sessionId)),
  );
  const answerOf = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const first: unknown = Array.isArray(result.content) ? result.content[0] : undefined;
    if (!isRecord(first) || typeof first.text !== "string") throw new Error("no text content");
    return { failed: result.isError === true, text: first.text, data: result.structuredContent };
  };
  return {
    answerOf,
    async ok(name: string, args: Record<string, unknown> = {}) {
      const answer = await answerOf(name, args);
      if (answer.failed || !isRecord(answer.data)) throw new Error(answer.text);
      return answer.data;
    },
  };
}

type Agent = Awaited<ReturnType<typeof agentOf>>;

const GATE = { ask: "Approve the spec?", whyNow: "Define is done", ifLater: "It waits" };
const NOTES = "Name the limit";

const requirementOf = (capabilityId: unknown, text: string) =>
  requirement(idOf("doc", String(capabilityId)), "Per-IP cap", text);

/** The items an `edit_spec_delta` call applied, none refused. */
async function edited(agent: Agent, operation: Record<string, unknown>): Promise<unknown> {
  const data = await agent.ok("edit_spec_delta", { operations: [operation] });
  expect(data.refused).toEqual([]);
  const [applied]: unknown[] = Array.isArray(data.applied) ? data.applied : [];
  if (!isRecord(applied)) throw new Error("nothing applied");
  return applied.item;
}

/** Writes the document and a delta of one capability with one requirement; returns their ids. */
async function writeSpec(agent: Agent) {
  await agent.ok("write_change_document", { problem: "Burst traffic", scope: "The API" });
  const capabilityId = await edited(agent, {
    op: "add",
    kind: "capability",
    content: { name: "rate-limit", purpose: "Caps requests.", paths: ["src/limits/**"] },
  });
  const requirementId = await edited(agent, {
    op: "add",
    kind: "requirement",
    content: requirementOf(capabilityId, "Requests SHALL be capped."),
  });
  return { capabilityId, requirementId };
}

const narrow = (agent: Agent, ids: Awaited<ReturnType<typeof writeSpec>>) =>
  edited(agent, {
    op: "change",
    item: ids.requirementId,
    kind: "requirement",
    content: requirementOf(ids.capabilityId, "Each IP SHALL get 100 requests a minute."),
  });

const gatesOf = async ({ app, projectId, changeId }: Running) =>
  (await app.resolve(RequestsToken).listByItem(projectId, { kind: "change", changeId })).filter(
    (request) => request.kind === "define-gate",
  );

const draftsOf = async ({ app, projectId, changeId }: Running) => ({
  document: await app.resolve(ChangesToken).document(changeId),
  delta: await app.resolve(DurableDocsToken).draft(projectId, changeId),
});

const unreadOf = (app: Scope, sessionId: SessionId) =>
  app.resolve(InputQueueToken).list({ sessionId }, { states: ["queued", "delivered"] });

/** Ends the session's turns until it is idle and has read every Input. */
async function settled({ app, port }: Running, changeId: ChangeId, sessionId: SessionId) {
  await until(async () => {
    const state = await stateOf(app, changeId, sessionId);
    if (state === "running") port.finishTurn(sessionId);
    return state === "idle" && (await unreadOf(app, sessionId)).length === 0;
  }, "every Input read");
}

/** The app after a restart, with its effects run and its start step ended. */
async function restarted(w: AgentWorld, resumes: boolean): Promise<Running> {
  const port = resumes ? new ScriptedAcpSessions() : unresumable();
  const app = harness.wire(port);
  await startEffects(app);
  app.resolve(McpOriginToken).set(ORIGIN);
  await sessionStartOf(app);
  return { app, port, projectId: w.projectId, changeId: w.changeId };
}

describe("Main agent tools in the app", () => {
  test("From Start to an approved Define gate", async () => {
    const w = await harness.started();
    const agent = await agentOf(w, w.s1);
    const spec = await writeSpec(agent);
    const asked = await agent.ok("request_gate", GATE);
    expect(asked.round).toBe(1);

    await userAnswers(w.app).requestChanges(String(asked.requestId), NOTES);
    await narrow(agent, spec);
    expect(await agent.ok("request_gate", GATE)).toEqual({ requestId: asked.requestId, round: 2 });
    await userAnswers(w.app).approve(String(asked.requestId));

    expect(await gatesOf(w)).toMatchObject([{ id: asked.requestId, round: 2, state: "answered" }]);
    const answered = await userAnswers(w.app).view(String(asked.requestId));
    expect(answered.state).toMatchObject({ stage: "answered", answer: { optionId: "approve" } });
    const before = await draftsOf(w);
    const late = await agent.answerOf("edit_spec_delta", {
      operations: [{ op: "remove", item: spec.requirementId }],
    });
    expect(late).toMatchObject({
      failed: true,
      text: "refused: the gate of this iteration is approved",
    });
    expect(await draftsOf(w)).toEqual(before);
  });

  describe.each([
    { agent: "an agent that resumes", resumes: true },
    { agent: "an agent whose resume fails", resumes: false },
  ])("$agent", ({ resumes }) => {
    test("Restart before the approval", async () => {
      const w = await harness.started();
      const first = await agentOf(w, w.s1);
      const spec = await writeSpec(first);
      const asked = await first.ok("request_gate", GATE);
      await userAnswers(w.app).requestChanges(String(asked.requestId), NOTES);
      await settled(w, w.changeId, w.s1);
      const drafts = await draftsOf(w);
      expect(drafts.document).toBeDefined();
      expect(drafts.delta?.ops).toHaveLength(2);
      await harness.stop(w.app);

      const after = await restarted(w, resumes);
      const current = await holderOf(after.app, w.changeId);
      expect(current === w.s1).toBe(resumes);
      await settled(after, w.changeId, current);
      expect(await draftsOf(after)).toEqual(drafts);

      const agent = await agentOf(after, current);
      if (!resumes) {
        // Nothing the successor was told holds the notes: its status is where it reads them.
        expect(after.port.delivered(current).map((d) => d.text)).not.toContainEqual(
          expect.stringContaining(NOTES),
        );
      }
      expect((await agent.ok("get_status")).openRequests).toMatchObject([
        { id: asked.requestId, awaitingRevision: true, requestedChanges: { notes: NOTES } },
      ]);
      await narrow(agent, spec);
      expect(await agent.ok("request_gate", GATE)).toEqual({
        requestId: asked.requestId,
        round: 2,
      });
      expect(await gatesOf(after)).toMatchObject([
        { id: asked.requestId, round: 2, state: "open", awaitingRevision: false },
      ]);
    });
  });
});
