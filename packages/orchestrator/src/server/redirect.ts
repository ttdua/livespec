import { ok, type Async, type ProjectId } from "@livespec/contracts";
import type { Routing, RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import type { RedirectTarget } from "../domain/clarification.ts";
import type { ChatMessage } from "../domain/message.ts";
import { applyRedirect } from "./apply-redirect.ts";
import { openQuestionAbout, settleQuestion } from "./claim.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { withSettledMessage } from "./settled-message.ts";
import { submitAnswer } from "./submit.ts";

/** True when the stored routing already amounts to `target`; the decision is compared first. */
async function isCurrent(
  deps: OrchestratorDeps,
  message: ChatMessage,
  current: Routing,
  target: RedirectTarget,
): Promise<boolean> {
  if (current.decision !== target.decision) return false;
  if (target.decision === "attach") {
    return current.decision === "attach" && current.changeId === target.changeId;
  }
  if (target.decision === "shape" && "shapingId" in target) {
    return deps.shapings.holdsMessage(message.projectId, target.shapingId, message.id);
  }
  return true;
}

async function redirectSettled(
  deps: OrchestratorDeps,
  message: ChatMessage,
  target: RedirectTarget,
): Async<RoutingRecord, ServiceErrorCode> {
  const existing = await deps.routing.get(message.projectId, message.id);
  if (!existing.ok) return existing;
  const record = existing.value;
  const redirect = () => applyRedirect(deps, message, record, target, "user");
  const question = await openQuestionAbout(deps, message, record);
  if (question !== undefined) return settleQuestion(deps, question, target, "user", redirect);
  const attempt = routingAttempt(record);
  const handedBack = await deps.chat.isHandedBack(message.projectId, message.id, attempt);
  if (target.decision === "reply" && record.current.decision === "reply") {
    return handedBack ? ok(record) : submitAnswer(deps, message, record);
  }
  if (!handedBack && (await isCurrent(deps, message, record.current, target))) return ok(record);
  return redirect();
}

/**
 * Redirects a routed user message: the new routing is stored as a redirect, which clears a
 * hand-back mark and settles an open question about the message. Without an open question, a target
 * equal to the current routing changes nothing, except an unmarked `reply`, which completes its
 * mark and submission.
 */
export function redirectMessage(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  messageId: string,
  target: RedirectTarget,
): Async<RoutingRecord, ServiceErrorCode> {
  return withSettledMessage(deps, projectId, messageId, (message) =>
    redirectSettled(deps, message, target),
  );
}
