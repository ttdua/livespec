import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import { isOpen, type RedirectTarget } from "../domain/clarification.ts";
import { isQuestion, type ChatMessage } from "../domain/message.ts";
import { carryOutClaim } from "./claim.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { submitAnswer } from "./submit.ts";
import type { Settler } from "../domain/clarification.ts";

/** Stores a redirect of `message` from `record` to `target` on behalf of `by`. */
export type Redirect = (
  message: ChatMessage,
  record: RoutingRecord,
  target: RedirectTarget,
  by: Settler,
) => Async<RoutingRecord, ServiceErrorCode>;

const storeFailed = (messageId: string) =>
  err(domainError("store-failed", "an earlier answer could not be completed", { messageId }));

/**
 * Completes the claim that a stop or a store failure left on the question about `message`; without
 * one it does nothing. Call it inside the message lock. A claim that is refused now is released,
 * so the question is open again. `store-failed` and a throw keep it: route nothing then.
 */
export async function completeClaim(
  deps: OrchestratorDeps,
  message: ChatMessage,
  redirect: Redirect,
): Async<undefined, "store-failed"> {
  const { projectId, id: messageId, clarifiedAttempt } = message;
  if (clarifiedAttempt === undefined) return ok(undefined);
  const asking = await deps.chat.questionAbout(projectId, messageId, clarifiedAttempt);
  if (!isQuestion(asking)) return ok(undefined);
  const { settled, attempt } = asking.question;
  if (settled === undefined || settled.done) return ok(undefined);
  const { target, by } = settled;
  const found = await deps.routing.get(projectId, messageId);
  if (!found.ok && found.error.code === "store-failed") return storeFailed(messageId);
  const record = found.ok ? found.value : undefined;
  if (record !== undefined && isOpen(asking.question, record)) {
    const routed = await carryOutClaim(deps, asking, () => redirect(message, record, target, by));
    return !routed.ok && routed.error.code === "store-failed"
      ? storeFailed(messageId)
      : ok(undefined);
  }
  const answerStored =
    by === "user" &&
    target.decision === "reply" &&
    record !== undefined &&
    routingAttempt(record) === attempt + 1;
  if (answerStored) {
    const submitted = await submitAnswer(deps, message, record);
    if (!submitted.ok && submitted.error.code === "store-failed") return storeFailed(messageId);
  }
  await deps.chat.finishQuestions(projectId, [asking.question]);
  return ok(undefined);
}
