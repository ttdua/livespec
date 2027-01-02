import { idOf, isRecord, type ChangeId, type ProjectId, type SessionId } from "@livespec/contracts";
import type { Scope } from "@livespec/di";
import type { DocItem, DocKind } from "@livespec/durable-docs";
import type { ChangeCaller, SessionBinding } from "@livespec/mcp";
import { connectMcpClient } from "../../../../packages/mcp/tests/testing/http-client.ts";
import { createHandle } from "../../../../apps/web/src/lib/server/composition/request.ts";
import { serveMcp } from "../../../../apps/web/src/lib/server/mcp/serve.ts";
import {
  DurableDocsToken,
  EffectDispatcherToken,
  InputQueueToken,
  RequestsToken,
  ToolCallsToken,
  UserAnswersToken,
} from "../../../../apps/web/src/lib/server/composition/tokens.ts";
import { requestScope } from "../../support/helpers.ts";
import { bearerOf, until } from "../../support/sessions.ts";
import { restartHarness, stateOf } from "../support/restarts.ts";

export type AgentWorld = Awaited<ReturnType<ReturnType<typeof restartHarness>["briefed"]>>;

/** Wired apps whose change is in `define` with a main session that has read its briefing. */
export function agentHarness() {
  const harness = restartHarness();
  return { ...harness, started: () => harness.briefed() };
}

/** The caller the main agent's ports take, for the given session of the change. */
export const callerOf = (w: AgentWorld, sessionId: SessionId = w.s1): ChangeCaller => ({
  sessionId,
  projectId: w.projectId,
  changeId: w.changeId,
});

export const bindingOf = (
  projectId: ProjectId,
  changeId: ChangeId,
  sessionId: SessionId,
): SessionBinding => ({
  sessionId,
  projectId,
  subject: { kind: "change", id: changeId },
  role: "main",
  taskId: `change:${changeId}`,
});

/** One tool call of the change's main session, through the app's tool calls. */
export const call = (w: AgentWorld, tool: string, args: unknown, sessionId = w.s1) =>
  w.app.resolve(ToolCallsToken).call(bindingOf(w.projectId, w.changeId, sessionId), tool, args);

async function viewOf(app: Scope, requestId: string) {
  const view = await app.resolve(RequestsToken).get(idOf("request", requestId));
  if (!view.ok) throw new Error(view.error.code);
  return view.value;
}

/** The user's side of a request: reads it, then answers what was read. */
export function userAnswers(app: Scope) {
  const answers = () => app.resolve(UserAnswersToken);
  const id = (requestId: string) => idOf("request", requestId);
  return {
    view: (requestId: string) => viewOf(app, requestId),
    async approve(requestId: string): Promise<void> {
      const { contentVersion } = await viewOf(app, requestId);
      const done = await answers().answer(id(requestId), { optionId: "approve", contentVersion });
      if (!done.ok) throw new Error(done.error.code);
    },
    async requestChanges(requestId: string, notes: string): Promise<void> {
      const { contentVersion } = await viewOf(app, requestId);
      const done = await answers().requestChanges(id(requestId), { notes, contentVersion });
      if (!done.ok) throw new Error(done.error.code);
      await app.resolve(EffectDispatcherToken).runDue();
    },
    async discuss(requestId: string, text: string): Promise<void> {
      const done = await answers().discuss(id(requestId), text);
      if (!done.ok) throw new Error(done.error.code);
      await app.resolve(EffectDispatcherToken).runDue();
    },
  };
}

/** Merges one item into the living docs through a change of its own; answers its id. */
export async function livingItem(
  w: AgentWorld,
  kind: DocKind,
  content: unknown,
): Promise<DocItem["id"]> {
  const docs = w.app.resolve(DurableDocsToken);
  const changeId = idOf("change", `seed-${kind}-${Bun.hash(JSON.stringify(content))}`);
  const written = await docs.writeDelta({
    projectId: w.projectId,
    changeId,
    op: "add",
    kind,
    content,
  });
  if (!written.ok) throw new Error(written.error.code);
  const applied = await docs.applyOnMerge(w.projectId, changeId);
  if (!applied.ok) throw new Error(applied.error.code);
  return written.value.itemId;
}

const clients: Awaited<ReturnType<typeof connectMcpClient>>[] = [];

/** Closes the MCP clients `agentOf` opened; for the end of a test. */
export async function closeAgents(): Promise<void> {
  for (const client of clients.splice(0)) await client.close();
}

/** The app, the change and the agent of one main session. */
export type Running = Pick<AgentWorld, "app" | "port" | "projectId" | "changeId">;

/** The main session's agent: an MCP client with the token the pool gave it, on the app's handler. */
export async function agentOf({ app, port }: Running, sessionId: SessionId) {
  const handle = createHandle(() => app);
  const client = await connectMcpClient(
    (request) =>
      handle({
        event: { locals: {}, request, route: { id: "/mcp" } },
        resolve: (e) => serveMcp({ locals: { scope: requestScope(e) }, request: e.request }),
      }),
    bearerOf(port.requestOf(sessionId)),
  );
  clients.push(client);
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

export type Agent = Awaited<ReturnType<typeof agentOf>>;

const unreadOf = (app: Scope, sessionId: SessionId) =>
  app.resolve(InputQueueToken).list({ sessionId }, { states: ["queued", "delivered"] });

/** Ends the session's turns until it is idle and has read every Input. */
export async function settled({ app, port }: Running, changeId: ChangeId, sessionId: SessionId) {
  await until(async () => {
    const state = await stateOf(app, changeId, sessionId);
    if (state === "running") port.finishTurn(sessionId);
    return state === "idle" && (await unreadOf(app, sessionId)).length === 0;
  }, "every Input read");
}
