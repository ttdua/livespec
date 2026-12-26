import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { nextEntry, redirectEntry } from "./next-entry.ts";
import { markRecordRouted, markRoutedFromLog } from "./routed-marker.ts";
import { withSettledMessage } from "./settled-message.ts";

type Code = "message-not-found" | "invalid-routing" | "routing-not-found" | "store-failed";

/**
 * Routes an unrouted message `reply`: a record, or for a handed-back message a `reply` redirect,
 * which clears the mark. A message that is routed and not handed back is returned as it is.
 */
export function routeFallback(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  messageId: string,
  reason: string,
): Async<RoutingRecord, Code> {
  return withSettledMessage(deps, projectId, messageId, (message) =>
    routeSettled(deps, message, reason),
  );
}

async function routeSettled(
  deps: OrchestratorDeps,
  message: ChatMessage,
  reason: string,
): Async<RoutingRecord, Code> {
  const { projectId, id: messageId } = message;
  const found = await deps.routing.get(projectId, messageId);
  if (!found.ok && found.error.code === "store-failed") return found;
  if (!found.ok) {
    const recorded = await deps.routing.record({
      projectId,
      messageId,
      routing: { decision: "reply" },
      reason,
      evidence: [message.text],
    });
    if (recorded.ok) {
      await markRecordRouted(deps, recorded.value);
      return recorded;
    }
    if (recorded.error.code === "invalid-routing") {
      return err(domainError("invalid-routing", recorded.error.message));
    }
    await markRoutedFromLog(deps, projectId, [messageId]);
    return deps.routing.get(projectId, messageId);
  }
  const attempt = routingAttempt(found.value);
  if (!(await deps.chat.isHandedBack(projectId, messageId, attempt))) return ok(found.value);
  const redirected = await redirectEntry(
    deps,
    projectId,
    messageId,
    { decision: "reply" },
    await nextEntry(deps, found.value.current),
  );
  if (redirected.ok) await markRecordRouted(deps, redirected.value);
  return redirected;
}
