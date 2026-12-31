import type { Async, ChangeId, ProjectId } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { RoutingRecord } from "@livespec/inputs";
import type { SubjectStatus } from "@livespec/mcp";
import type { RedirectTarget } from "../domain/clarification.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { StatusSnapshot } from "../domain/status-snapshot.ts";
import type { ChatPage, PageDirection } from "../ports.ts";
import { answerQuestion } from "./answer-question.ts";
import { askClarification, type AskInput } from "./ask-question.ts";
import { conversationFacts, statusSnapshot, type ConversationFacts } from "./context-facts.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { ServiceErrorCode } from "./ports.ts";
import { reportRelay } from "./event-routing.ts";
import { routeFallback } from "./fallback.ts";
import { handBack } from "./hand-back.ts";
import { listMessages } from "./list.ts";
import {
  postOrchestratorMessage,
  postUserMessage,
  type OrchestratorPostInput,
  type UserPostInput,
} from "./post.ts";
import type { ChatThread } from "../domain/message.ts";
import { projectStatus } from "./project-status.ts";
import { redirectMessage } from "./redirect.ts";
import { completeClaims } from "./settled-message.ts";
import { redeliverUndelivered } from "./subscribe-events.ts";
import { resumePending } from "./thread.ts";

export type ReportRelay = Readonly<{
  reportId: string;
  changeId: ChangeId;
  kind: "ready" | "blocked" | "failed";
  summary: string;
}>;

export interface OrchestratorService {
  postUserMessage(input: UserPostInput): Async<ChatMessage, "invalid-message">;
  postOrchestratorMessage(input: OrchestratorPostInput): Async<ChatMessage, "invalid-message">;
  /** With `from`, a message attached to another change is `not-attached`. */
  handBack(
    projectId: ProjectId,
    messageId: string,
    reason: string,
    from?: ChangeId,
  ): Async<undefined, "message-not-found" | "not-attached" | "invalid-message" | "store-failed">;
  /** The summary is not copied into the relay text. */
  relay(projectId: ProjectId, report: ReportRelay): Promise<void>;
  listMessages(
    projectId: ProjectId,
    opts?: Readonly<{
      cursor?: string;
      limit?: number;
      thread?: ChatThread;
      direction?: PageDirection;
    }>,
  ): Async<ChatPage, "invalid-cursor" | "invalid-page">;
  projectStatus(projectId: ProjectId): Async<SubjectStatus, "project-not-found">;
  /**
   * The open items of the project and its changes closed in the last `CLOSED_DAYS` days, read now;
   * undefined for an unknown project.
   */
  statusSnapshot(projectId: ProjectId): Promise<StatusSnapshot | undefined>;
  /**
   * The open questions of the project and, of its `RECENT_READ` newest messages, those that are not
   * an input: a user message without a routing record or marked handed back is left out. Writes
   * nothing.
   */
  conversationFacts(projectId: ProjectId): Promise<ConversationFacts>;
  routeFallback(
    projectId: ProjectId,
    messageId: string,
    reason: string,
  ): Async<
    RoutingRecord,
    "message-not-found" | "invalid-routing" | "routing-not-found" | "store-failed"
  >;
  /** Sends a routed user message elsewhere; see `RedirectTarget`. */
  redirectMessage(
    projectId: ProjectId,
    messageId: string,
    target: RedirectTarget,
  ): Async<RoutingRecord, ServiceErrorCode>;
  /**
   * Asks the user where a message goes and routes it `reply` until they answer. A question already
   * open about the message is returned instead.
   */
  askClarification(projectId: ProjectId, input: AskInput): Async<ChatMessage, ServiceErrorCode>;
  /**
   * Redirects the message a question asks about to the choice at index `choice`. Repeating the
   * choice a question was settled with returns the current record and changes nothing.
   */
  answerQuestion(
    projectId: ProjectId,
    questionId: string,
    choice: number,
  ): Async<RoutingRecord, ServiceErrorCode>;
  /** Completes interrupted picks, routes pending thread replies and submits pending messages; call after the link is filled. */
  start(): Promise<void>;
}

export function createOrchestratorService(deps: OrchestratorDeps): OrchestratorService {
  const span = <T, C extends string>(
    name: string,
    projectId: ProjectId | undefined,
    fn: () => Async<T, C>,
  ) =>
    traced(
      deps.tracer,
      `orchestrator.${name}`,
      projectId === undefined ? {} : { "project.id": projectId },
      fn,
    );
  return {
    postUserMessage: (input) =>
      span("post-user-message", input.projectId, () => postUserMessage(deps, input)),
    postOrchestratorMessage: (input) =>
      span("post-orchestrator-message", input.projectId, () =>
        postOrchestratorMessage(deps, input),
      ),
    handBack: (p, messageId, reason, from) =>
      span("hand-back", p, () => handBack(deps, p, messageId, reason, from)),
    relay: (p, report) =>
      deps.tracer.span(
        "orchestrator.relay",
        () => deps.conversation.relay(p, reportRelay(p, report)),
        { "project.id": p },
      ),
    listMessages: (p, opts = {}) => span("list-messages", p, () => listMessages(deps, p, opts)),
    projectStatus: (p) => span("project-status", p, () => projectStatus(deps, p)),
    statusSnapshot: (p) =>
      deps.tracer.span("orchestrator.status-snapshot", () => statusSnapshot(deps, p), {
        "project.id": p,
      }),
    conversationFacts: (p) =>
      deps.tracer.span("orchestrator.conversation-facts", () => conversationFacts(deps, p), {
        "project.id": p,
      }),
    routeFallback: (p, messageId, reason) =>
      span("route-fallback", p, () => routeFallback(deps, p, messageId, reason)),
    redirectMessage: (p, messageId, target) =>
      span("redirect-message", p, () => redirectMessage(deps, p, messageId, target)),
    askClarification: (p, input) =>
      span("ask-clarification", p, () => askClarification(deps, p, input)),
    answerQuestion: (p, questionId, choice) =>
      span("answer-question", p, () => answerQuestion(deps, p, questionId, choice)),
    start: () =>
      deps.tracer.span("orchestrator.start", async () => {
        // No open is in flight at start, so a mark left by a crash would only suppress relays.
        await deps.chat.clearPendingScopeDecisions();
        await completeClaims(deps);
        await resumePending(deps);
        await redeliverUndelivered(deps);
      }),
  };
}
