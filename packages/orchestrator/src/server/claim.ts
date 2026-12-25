import { domainError, err, type Async } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { isOpen, type RedirectTarget } from "../domain/clarification.ts";
import { isQuestion, type ChatMessage, type QuestionMessage } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { ServiceErrorCode } from "./ports.ts";

/** Who settles a question: the user directly, or the orchestrator from the user's typed answer. */
export type Settler = "user" | "orchestrator";

/** The open question about `message`, given its current routing record. */
export async function openQuestionAbout(
  deps: Pick<OrchestratorDeps, "chat">,
  message: ChatMessage,
  record: RoutingRecord | undefined,
): Promise<QuestionMessage | undefined> {
  if (message.clarifiedAttempt === undefined) return undefined;
  const question = await deps.chat.questionAbout(
    message.projectId,
    message.id,
    message.clarifiedAttempt,
  );
  return isQuestion(question) && isOpen(question.question, record) ? question : undefined;
}

/**
 * Runs `route` for a claimed question. Success finishes the question and a refusal releases it;
 * `store-failed` and a throw keep the claim, to be completed later.
 */
export async function carryOutClaim(
  deps: Pick<OrchestratorDeps, "chat">,
  { projectId, question }: QuestionMessage,
  route: () => Async<RoutingRecord, ServiceErrorCode>,
): Async<RoutingRecord, ServiceErrorCode> {
  const routed = await route();
  if (routed.ok) await deps.chat.finishQuestions(projectId, [question]);
  else if (routed.error.code !== "store-failed") {
    await deps.chat.releaseQuestion(projectId, question.messageId, question.attempt);
  }
  return routed;
}

/**
 * Settles an open question with `target`: claims it, then runs `route`, which must store the
 * redirect to `target`. Call it inside the message lock. A question claimed before is refused with
 * `question-closed`.
 */
export async function settleQuestion(
  deps: Pick<OrchestratorDeps, "chat">,
  question: QuestionMessage,
  target: RedirectTarget,
  by: Settler,
  route: () => Async<RoutingRecord, ServiceErrorCode>,
): Async<RoutingRecord, ServiceErrorCode> {
  const { messageId, attempt } = question.question;
  const claimed = await deps.chat.claimQuestion(question.projectId, messageId, attempt, target, by);
  return claimed ? carryOutClaim(deps, question, route) : questionClosed(question.id);
}

export const questionClosed = (questionId: string) =>
  err(domainError("question-closed", `question ${questionId} is not open`, { questionId }));
