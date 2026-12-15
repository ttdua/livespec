import type { ChatMessage, ChatThread } from "../domain/message.ts";
import { routingAttempt } from "../domain/attempt.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { forward } from "./forward.ts";
import { submitToConversation } from "./submit.ts";

const REASON = "reply in thread";

/** True when the record is stored now or was stored before (a replay). */
async function recorded(
  deps: OrchestratorDeps,
  message: ChatMessage,
  routing: Readonly<Record<string, unknown>>,
): Promise<boolean> {
  const stored = await deps.routing.record({
    projectId: message.projectId,
    messageId: message.id,
    routing,
    reason: REASON,
    evidence: [message.text],
  });
  return stored.ok || stored.error.code === "already-routed";
}

async function routeChangeThread(
  deps: OrchestratorDeps,
  message: ChatMessage,
  thread: Extract<ChatThread, { kind: "change" }>,
): Promise<boolean> {
  const forwarded = await forward(deps, message, thread.id, {
    reason: REASON,
    evidence: [message.text],
    mode: "record",
  });
  if (!forwarded.ok) {
    // A replay of a not-started append is refused with `already-routed`: the first run won.
    return forwarded.error.code === "already-routed";
  }
  if (forwarded.value.record !== undefined) return true;
  return recorded(deps, message, {
    decision: "attach",
    changeId: thread.id,
    ...(forwarded.value.inputId === undefined ? {} : { inputId: forwarded.value.inputId }),
  });
}

async function routeShapingThread(
  deps: OrchestratorDeps,
  message: ChatMessage,
  thread: Extract<ChatThread, { kind: "shaping" }>,
): Promise<boolean> {
  const shaping = await deps.shapings.get(thread.id);
  if (shaping === undefined || shaping.projectId !== message.projectId) return false;
  if (shaping.state.stage === "approved" || shaping.state.stage === "declined") return false;
  const added = await deps.shapings.addSources(thread.id, [
    { kind: "message", messageId: message.id, version: "1" },
  ]);
  if (!added.ok) return false;
  return recorded(deps, message, { decision: "shape" });
}

/** Routes a message with a thread without the model; `false` means it goes to the orchestrator. */
export async function routeThreadReply(
  deps: OrchestratorDeps,
  message: ChatMessage,
): Promise<boolean> {
  const { thread } = message;
  if (thread === undefined) return false;
  return thread.kind === "change"
    ? routeChangeThread(deps, message, thread)
    : routeShapingThread(deps, message, thread);
}

/** Dispatches a stored user message: thread replies are routed, the rest handed to the conversation. */
export async function dispatchUserMessage(
  deps: OrchestratorDeps,
  message: ChatMessage,
): Promise<void> {
  if (message.thread !== undefined && (await routeThreadReply(deps, message))) return;
  await submitToConversation(deps, message, 1);
}

/**
 * Repairs after a restart. Thread replies the application has not routed are routed (or handed to
 * the orchestrator again; the conversation drops a repeated request id). A routed thread reply
 * that is marked handed back is submitted at its current attempt. Then pending top-level and
 * handed-back messages are submitted.
 */
export async function resumePending(deps: OrchestratorDeps): Promise<void> {
  const replies = await deps.chat.pendingThreadReplies();
  const byProject = Map.groupBy(replies, (m) => m.projectId);
  for (const [projectId, messages] of byProject) {
    const records = await deps.routing.list(
      projectId,
      messages.map((m) => m.id),
    );
    for (const [i, message] of messages.entries()) {
      const record = records[i];
      if (record === undefined) {
        await dispatchUserMessage(deps, message);
        continue;
      }
      const attempt = routingAttempt(record);
      if (await deps.chat.isHandedBack(projectId, message.id, attempt)) {
        await submitToConversation(deps, message, attempt);
      }
    }
  }
  for (const { message, attempt } of await deps.chat.pendingSubmissions()) {
    await submitToConversation(deps, message, attempt);
  }
}
