import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import { sameTarget, type RedirectTarget } from "../domain/clarification.ts";
import {
  isQuestion,
  validateOrchestratorPost,
  type ChatMessage,
  type QuestionMessage,
} from "../domain/message.ts";
import { ANSWER_REDIRECT_REASON } from "../domain/texts.ts";
import { openQuestionAbout } from "./claim.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { NAMED_ISSUES_MAX, chipsHold } from "./named-issues.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { publishPosted } from "./post.ts";
import { withSettledMessage } from "./settled-message.ts";
import { routingRequest, storeRouting } from "./store-routing.ts";
import { changeOfProject } from "./tools/change-of-project.ts";
import { SHAPING_TITLE_MAX, isShapingTitle, openShapingOf } from "./tools/open-shaping.ts";

/** A question about where the user message `messageId` goes; `issues` are its named issues. */
export type AskInput = Readonly<{
  messageId: string;
  /** 1 to 500 characters. */
  question: string;
  /** 2 to 4 different targets. */
  choices: readonly RedirectTarget[];
  issues?: readonly number[];
}>;

const REASON = "asked the user where it goes";
const QUESTION_MAX = 500;
const CHOICES_MIN = 2;
const CHOICES_MAX = 4;

const invalidRouting = (message: string) => err(domainError("invalid-routing", message));

/** Refuses a target with the code routing to it would give. */
async function checkTarget(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  target: RedirectTarget,
): Async<undefined, ServiceErrorCode> {
  if (target.decision === "reply") return ok(undefined);
  if (target.decision === "attach") {
    const { changeId } = target;
    const change = await changeOfProject(deps, projectId, changeId);
    if (!change.ok) return change;
    return change.value.state.stage === "closed"
      ? err(domainError("change-closed", `change ${changeId} is closed`, { changeId }))
      : ok(undefined);
  }
  if ("title" in target) {
    return isShapingTitle(target.title)
      ? ok(undefined)
      : invalidRouting(`a title must have 1 to ${SHAPING_TITLE_MAX} characters`);
  }
  const { shapingId } = target;
  return (await openShapingOf(deps, projectId, shapingId)) === undefined
    ? err(domainError("shaping-not-found", `shaping ${shapingId} is not open here`, { shapingId }))
    : ok(undefined);
}

async function checkChoices(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  choices: readonly RedirectTarget[],
): Async<undefined, ServiceErrorCode> {
  if (choices.length < CHOICES_MIN || choices.length > CHOICES_MAX) {
    return invalidRouting(`a question has ${CHOICES_MIN} to ${CHOICES_MAX} choices`);
  }
  if (choices.some((a, i) => choices.slice(i + 1).some((b) => sameTarget(a, b)))) {
    return invalidRouting("two choices have the same target");
  }
  for (const choice of choices) {
    const checked = await checkTarget(deps, projectId, choice);
    if (!checked.ok) return checked;
  }
  return ok(undefined);
}

function checkIssues(message: ChatMessage, issues: readonly number[]) {
  const distinct = new Set(issues).size === issues.length;
  return distinct && issues.length <= NAMED_ISSUES_MAX && chipsHold(message, issues)
    ? ok(undefined)
    : invalidRouting("issues must be distinct issue chips of the message");
}

/** Whether the message waits for a routing: not routed yet, or handed back by its change. */
async function needsRouting(
  deps: OrchestratorDeps,
  message: ChatMessage,
  record: RoutingRecord | undefined,
): Promise<boolean> {
  if (record === undefined) return true;
  const { projectId, id } = message;
  const reason = await deps.chat.handedBackReason(projectId, id, routingAttempt(record));
  return reason !== undefined && reason !== ANSWER_REDIRECT_REASON;
}

function asQuestion(message: ChatMessage): QuestionMessage {
  if (!isQuestion(message)) throw new Error(`message ${message.id} holds no question`);
  return message;
}

/** Validates the question, stores it for `attempt` and publishes its message. */
async function postQuestion(
  deps: OrchestratorDeps,
  message: ChatMessage,
  { question, choices }: AskInput,
  attempt: number,
): Async<QuestionMessage, ServiceErrorCode> {
  const post = validateOrchestratorPost({ text: question });
  if (!post.ok) return post;
  if (question.length > QUESTION_MAX) {
    return err(
      domainError("invalid-message", `question exceeds ${QUESTION_MAX} characters`, {
        issue: "question",
      }),
    );
  }
  const { projectId, id: messageId } = message;
  const checked = await checkChoices(deps, projectId, choices);
  if (!checked.ok) return checked;
  const stored = await deps.chat.insertQuestion(
    {
      ...post.value,
      projectId,
      author: "orchestrator",
      key: `clarify:${projectId}:${messageId}:${attempt}`,
      at: deps.clock.now(),
    },
    { messageId, attempt, choices },
  );
  if (stored.added) await publishPosted(deps, stored.message);
  return ok(asQuestion(stored.message));
}

async function askAbout(
  deps: OrchestratorDeps,
  message: ChatMessage,
  input: AskInput,
): Async<QuestionMessage, ServiceErrorCode> {
  const { projectId, id: messageId } = message;
  const found = await deps.routing.get(projectId, messageId);
  if (!found.ok && found.error.code === "store-failed") return found;
  const record = found.ok ? found.value : undefined;
  const open = await openQuestionAbout(deps, message, record);
  if (open !== undefined) return ok(open);
  if (!(await needsRouting(deps, message, record))) {
    return err(
      domainError("already-routed", `message ${messageId} is already routed`, { messageId }),
    );
  }
  if (input.issues !== undefined) {
    const checked = checkIssues(message, input.issues);
    if (!checked.ok) return checked;
  }
  const attempt = routingAttempt(record) + 1;
  const existing = await deps.chat.questionAbout(projectId, messageId, attempt);
  const question =
    existing === undefined
      ? await postQuestion(deps, message, input, attempt)
      : ok(asQuestion(existing));
  if (!question.ok) return question;
  const request = await routingRequest(deps, record, {
    reason: REASON,
    evidence: [message.text],
    issues: input.issues,
  });
  const routed = await storeRouting(deps, message, request, { decision: "reply" });
  return routed.ok ? question : routed;
}

/**
 * Posts a question about a message that waits for a routing and routes it `reply`; a refusal stores
 * nothing. A question already open about the message is returned, and one stored without its `reply`
 * gets only that.
 */
export function askClarification(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  input: AskInput,
): Async<QuestionMessage, ServiceErrorCode> {
  return withSettledMessage(deps, projectId, input.messageId, (message) =>
    askAbout(deps, message, input),
  );
}
