import {
  domainError,
  err,
  ok,
  type DomainError,
  type ProjectId,
  type Result,
} from "@livespec/contracts";
import type { ChatMessage } from "../../domain/message.ts";
import type { OrchestratorDeps } from "../deps.ts";

/** The stored user message of the project, else `message-not-found` (also for an orchestrator message). */
export async function userMessage(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  messageId: string,
): Promise<Result<ChatMessage, DomainError<"message-not-found">>> {
  const message = await deps.chat.get(projectId, messageId);
  if (message === undefined || message.author !== "user") {
    return err(domainError("message-not-found", `message ${messageId} not found`, { messageId }));
  }
  return ok(message);
}
