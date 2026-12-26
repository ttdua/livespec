import { ok, type Async } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import type { ChatMessage } from "../domain/message.ts";
import { ANSWER_REDIRECT_REASON } from "../domain/texts.ts";
import type { OrchestratorDeps } from "./deps.ts";

/**
 * Hands a user message to the conversation. A failure is logged with ids only and swallowed: the
 * message stays pending and `start()` submits it again.
 */
export async function submitToConversation(
  deps: OrchestratorDeps,
  message: ChatMessage,
  attempt: number,
  note?: string,
): Promise<void> {
  try {
    await deps.conversation.submitMessage(message.projectId, message, attempt, note);
  } catch {
    deps.logger.warn("conversation submit failed", {
      projectId: message.projectId,
      messageId: message.id,
      attempt,
    });
  }
}

/**
 * Asks the orchestrator to answer a message whose current routing is `reply`: marks it handed back
 * at that attempt and submits it. Only the call that sets the mark submits; any other returns the
 * record stored by now.
 */
export async function submitAnswer(
  deps: OrchestratorDeps,
  message: ChatMessage,
  record: RoutingRecord,
): Async<RoutingRecord, "routing-not-found" | "store-failed"> {
  const attempt = routingAttempt(record);
  const marked = await deps.chat.markHandedBack(
    message.projectId,
    message.id,
    attempt,
    deps.clock.now(),
    ANSWER_REDIRECT_REASON,
  );
  if (!marked) return deps.routing.get(message.projectId, message.id);
  await submitToConversation(deps, message, attempt, ANSWER_REDIRECT_REASON);
  return ok(record);
}
