import type { ChatMessage } from "../domain/message.ts";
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
