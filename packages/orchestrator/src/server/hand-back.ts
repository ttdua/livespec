import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type ProjectId,
} from "@livespec/contracts";
import { routingAttempt } from "../domain/attempt.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { markRecordRouted } from "./routed-marker.ts";
import { withSettledMessage } from "./settled-message.ts";
import { submitToConversation } from "./submit.ts";

type Code = "message-not-found" | "not-attached" | "invalid-message" | "store-failed";

/**
 * A change hands a forwarded user message back: it is marked at the attempt its resubmission uses
 * and submitted to the conversation as a top-level message carrying the reason. With `from`, a
 * message attached to another change is `not-attached` and nothing changes.
 */
export async function handBack(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  messageId: string,
  reason: string,
  from?: ChangeId,
): Async<undefined, Code> {
  if (typeof reason !== "string" || reason.trim() === "") {
    return err(domainError("invalid-message", "reason must not be blank", { issue: "reason" }));
  }
  return withSettledMessage(deps, projectId, messageId, (message) =>
    handBackSettled(deps, message, reason, from),
  );
}

async function handBackSettled(
  deps: OrchestratorDeps,
  message: ChatMessage,
  reason: string,
  from: ChangeId | undefined,
): Async<undefined, Code> {
  const { projectId, id: messageId } = message;
  const found = await deps.routing.get(projectId, messageId);
  if (!found.ok && found.error.code === "store-failed") {
    return err(domainError("store-failed", found.error.message, { messageId }));
  }
  const record = found.ok ? found.value : undefined;
  const attempt = routingAttempt(record);
  if (
    record === undefined ||
    record.current.decision !== "attach" ||
    (from !== undefined && record.current.changeId !== from) ||
    (await deps.chat.isHandedBack(projectId, messageId, attempt))
  ) {
    return err(domainError("not-attached", `message ${messageId} is not attached`, { messageId }));
  }
  await markRecordRouted(deps, record);
  const marked = await deps.chat.markHandedBack(
    projectId,
    messageId,
    attempt,
    deps.clock.now(),
    reason,
  );
  if (!marked) {
    return err(domainError("not-attached", `message ${messageId} is not attached`, { messageId }));
  }
  await submitToConversation(deps, message, attempt, reason);
  return ok(undefined);
}
