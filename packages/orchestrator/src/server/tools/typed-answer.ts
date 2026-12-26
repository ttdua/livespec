import {
  domainError,
  err,
  ok,
  type Async,
  type CapabilityTag,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import type { ChatMessage, QuestionMessage } from "../../domain/message.ts";
import { applyRedirect } from "../apply-redirect.ts";
import { settleQuestion } from "../claim.ts";
import type { OrchestratorDeps } from "../deps.ts";
import type { ServiceErrorCode } from "../ports.ts";
import { redirectTargetOf } from "./redirect-target.ts";

/** A `route_message` call that settles the question of its message from what the user typed. */
export type TypedAnswer = Readonly<{
  decision: "reply" | "command" | "attach" | "shape";
  target?: string | undefined;
  title?: string | undefined;
  tags?: readonly CapabilityTag[] | undefined;
  issues?: readonly number[] | undefined;
}>;

const invalidRouting = (message: string) => err(domainError("invalid-routing", message));

/**
 * The message whose words a routing of `message` must quote: the user message `answeredBy` names,
 * which must be posted after `question`, or `message` itself without `answeredBy`.
 */
export async function quotedMessage(
  deps: Pick<OrchestratorDeps, "chat">,
  message: ChatMessage,
  question: QuestionMessage | undefined,
  answeredBy: string | undefined,
): Promise<Result<ChatMessage, DomainError<"invalid-routing">>> {
  if (answeredBy === undefined) return ok(message);
  const answer = await deps.chat.get(message.projectId, answeredBy);
  return answer?.author === "user" && question !== undefined && answer.seq > question.seq
    ? ok(answer)
    : invalidRouting("answeredBy must be a user message posted after the question");
}

/**
 * Settles the open `question` with the target of `answer`, as a redirect of `record`. A `reply` is
 * not submitted again. Call it inside the message lock.
 */
export async function answerTyped(
  deps: OrchestratorDeps,
  message: ChatMessage,
  record: RoutingRecord,
  question: QuestionMessage,
  answer: TypedAnswer,
): Async<RoutingRecord, ServiceErrorCode> {
  const { decision, tags, issues } = answer;
  if (decision === "command") return invalidRouting("a question cannot be answered with command");
  const target = redirectTargetOf({ ...answer, decision });
  if (!target.ok) return target;
  return settleQuestion(deps, question, target.value, "orchestrator", () =>
    applyRedirect(deps, message, record, target.value, "orchestrator", { tags, issues }),
  );
}
