import type { ChatMessage, ChatThread } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { forward } from "./forward.ts";
import { markRecordRouted, markRoutedFromLog } from "./routed-marker.ts";
import { SWEEP_PAGE, forEachPage } from "./sweep.ts";
import { submitToConversation } from "./submit.ts";
import { openShapingOf } from "./tools/open-shaping.ts";
import { addMessageSources } from "./tools/route-shape.ts";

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
  if (stored.ok) {
    await markRecordRouted(deps, stored.value);
    return true;
  }
  if (stored.error.code !== "already-routed") return false;
  await markRoutedFromLog(deps, message.projectId, [message.id]);
  return true;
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
    // A replay of a not-started append is refused with `already-routed`: the first run won, and
    // `forward` already marked the message from the log.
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
  if ((await openShapingOf(deps, message.projectId, thread.id)) === undefined) return false;
  const added = await addMessageSources(deps, message, thread.id, { mode: "record" });
  if (!added.ok) {
    deps.logger.warn("shaping sources not added", {
      projectId: message.projectId,
      messageId: message.id,
      shapingId: thread.id,
      code: added.error.code,
    });
    return false;
  }
  return recorded(deps, message, { decision: "shape" });
}

/**
 * Routes a message with a thread without the model; `false` means it goes to the orchestrator. It
 * takes the message lock, and a message routed by then is left as it is.
 */
export async function routeThreadReply(
  deps: OrchestratorDeps,
  message: ChatMessage,
): Promise<boolean> {
  const { thread } = message;
  if (thread === undefined) return false;
  return deps.messageLock(message.projectId, message.id, async () => {
    if ((await deps.routing.get(message.projectId, message.id)).ok) return true;
    return thread.kind === "change"
      ? routeChangeThread(deps, message, thread)
      : routeShapingThread(deps, message, thread);
  });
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
 * that is marked handed back is submitted at its current attempt, with its reason, like the pending
 * top-level messages.
 */
export async function resumePending(deps: OrchestratorDeps): Promise<void> {
  await forEachPage(
    (after) =>
      deps.chat.pendingThreadRepliesPage({ ...(after ? { after } : {}), limit: SWEEP_PAGE }),
    async (replies) => {
      for (const [projectId, messages] of Map.groupBy(replies, (m) => m.projectId)) {
        // The log is the truth: a reply it already holds only needs its marker repaired.
        const routed = await markRoutedFromLog(
          deps,
          projectId,
          messages.map((m) => m.id),
        );
        for (const message of messages) {
          if (!routed.has(message.id)) await dispatchUserMessage(deps, message);
        }
      }
    },
  );
  // Top-level messages and handed-back ones (thread replies too), with their hand-back reason.
  await forEachPage(
    (after) => deps.chat.pendingSubmissionsPage({ ...(after ? { after } : {}), limit: SWEEP_PAGE }),
    async (pending) => {
      for (const { message, attempt, note } of pending) {
        await submitToConversation(deps, message, attempt, note);
      }
    },
  );
}
