import { ok, type Async, type ProjectId } from "@livespec/contracts";
import type { ChatMessage } from "../domain/message.ts";
import { applyRedirect } from "./apply-redirect.ts";
import { completeClaim } from "./complete-claim.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { userMessage } from "./tools/user-message.ts";

/**
 * Runs `fn` on a user message as the only operation that routes it, after completing an answer that
 * was accepted earlier and interrupted; when that fails, `fn` does not run. It holds the message
 * lock, so `fn` must not call another operation that takes it.
 */
export function withSettledMessage<T, C extends string>(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  messageId: string,
  fn: (message: ChatMessage) => Async<T, C>,
): Async<T, C | "message-not-found" | "store-failed"> {
  return deps.messageLock(
    projectId,
    messageId,
    async (): Async<T, C | "message-not-found" | "store-failed"> => {
      const found = await userMessage(deps, projectId, messageId);
      if (!found.ok) return found;
      const completed = await completeClaim(deps, found.value, (...args) =>
        applyRedirect(deps, ...args),
      );
      return completed.ok ? fn(found.value) : completed;
    },
  );
}

/** Completes every interrupted answer; one that fails is logged and left for later. */
export async function completeClaims(deps: OrchestratorDeps): Promise<void> {
  for (const { projectId, id: questionId, question } of await deps.chat.unsettledQuestions()) {
    if (question?.settled === undefined) continue;
    const { messageId } = question;
    const failed = (code: string) =>
      deps.logger.error("interrupted answer not completed", {
        projectId,
        messageId,
        questionId,
        code,
      });
    try {
      const completed = await withSettledMessage(deps, projectId, messageId, async () =>
        ok(undefined),
      );
      if (!completed.ok) failed(completed.error.code);
    } catch (error) {
      failed(error instanceof Error ? error.name : "unknown");
    }
  }
}
