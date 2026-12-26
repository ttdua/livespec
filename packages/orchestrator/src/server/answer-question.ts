import { domainError, err, type Async, type ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { isOpen, sameTarget } from "../domain/clarification.ts";
import { isQuestion } from "../domain/message.ts";
import { applyRedirect } from "./apply-redirect.ts";
import { questionClosed, settleQuestion } from "./claim.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { withSettledMessage } from "./settled-message.ts";

/**
 * Settles a question with its choice at index `choice`. A settled question answers the same choice
 * with the current record and changes nothing; any other choice, and a question that is not open, is
 * refused with `question-closed`.
 */
export async function answerQuestion(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  questionId: string,
  choice: number,
): Async<RoutingRecord, ServiceErrorCode> {
  const asked = await deps.chat.get(projectId, questionId);
  if (!isQuestion(asked)) {
    return err(
      domainError("question-not-found", `question ${questionId} not found`, { questionId }),
    );
  }
  const target = asked.question.choices[choice];
  if (target === undefined) {
    return err(domainError("invalid-routing", "the question has no such choice", { questionId }));
  }
  return withSettledMessage(
    deps,
    projectId,
    asked.question.messageId,
    async (message): Async<RoutingRecord, ServiceErrorCode> => {
      const question = await deps.chat.get(projectId, questionId);
      if (!isQuestion(question)) return questionClosed(questionId);
      const { settled } = question.question;
      if (settled !== undefined && !sameTarget(settled.target, target)) {
        return questionClosed(questionId);
      }
      const found = await deps.routing.get(projectId, message.id);
      if (settled !== undefined) return found;
      if (!found.ok && found.error.code === "store-failed") return found;
      if (!found.ok || !isOpen(question.question, found.value)) return questionClosed(questionId);
      return settleQuestion(deps, question, target, "user", () =>
        applyRedirect(deps, message, found.value, target, "user"),
      );
    },
  );
}
