import {
  domainError,
  err,
  ok,
  parseId,
  type Async,
  type ForgeItemSummary,
  type Logger,
  type ProjectId,
} from "@livespec/contracts";
import type { OrchestratorService, RedirectTarget, ServiceErrorCode } from "@livespec/orchestrator";
import type { ProjectForge } from "@livespec/mcp";
import type { ReferenceSearch, SearchResult } from "@livespec/references/server";
import type { RequestsService } from "@livespec/requests";
import type { ShapingsService } from "@livespec/shapings";
import type { ChangesService } from "@livespec/changes";
import type {
  ChatEntryView,
  ChatPageView,
  PagePosition,
  RelatedView,
  RoutingView,
} from "../domain/views.ts";
import { entryView, messageView, relatedView, routingViews } from "./chat-views.ts";

export { relatedView } from "./chat-views.ts";

export const PAGE_SIZE = 30;
export const REF_SEARCH_LIMIT = 20;

export type SendInput = {
  readonly text: string;
  readonly key: string;
  readonly thread?: { readonly kind: "change" | "shaping"; readonly id: string };
  readonly replyTo?: string;
};

export type ForgeSearchResult =
  | { readonly ok: true; readonly items: readonly ForgeItemSummary[] }
  | { readonly ok: false; readonly reason: "not-connected" | "unavailable" };

export type ChatService = {
  /** At most `PAGE_SIZE` messages at `at`; the newest ones without it. */
  messages(projectId: ProjectId, at?: PagePosition): Async<ChatPageView, "invalid-cursor">;
  /** The id of the project's newest message; `null` for an empty chat. */
  newestId(projectId: ProjectId): Promise<string | null>;
  related(projectId: ProjectId): Promise<RelatedView>;
  send(projectId: ProjectId, input: SendInput): Async<ChatEntryView, "invalid-message">;
  redirect(
    projectId: ProjectId,
    messageId: string,
    target: RedirectTarget,
  ): Async<RoutingView, ServiceErrorCode>;
  /** Settles the question `questionId` with its choice at `choice`; the routing then in force. */
  answer(
    projectId: ProjectId,
    questionId: string,
    choice: number,
  ): Async<RoutingView, ServiceErrorCode>;
  searchRefs(projectId: ProjectId, text: string): Promise<readonly SearchResult[]>;
  searchForge(projectId: ProjectId, text: string): Promise<ForgeSearchResult>;
};

export type ChatServiceDeps = {
  orchestrator: Pick<
    OrchestratorService,
    "listMessages" | "postUserMessage" | "redirectMessage" | "answerQuestion"
  >;
  requests: Pick<RequestsService, "listWaiting">;
  changes: Pick<ChangesService, "listChanges">;
  shapings: Pick<ShapingsService, "listShapings">;
  search: Pick<ReferenceSearch, "search">;
  forge: ProjectForge;
  logger: Logger;
};

const DIGITS = /^\d+$/;
/** Search qualifiers that would widen the search beyond the project's repository. */
const SCOPE_QUALIFIER = /(?:^|\s)-?(?:repo|org|user|is|in):\S*/gi;
const withoutQualifiers = (text: string): string =>
  text.replace(SCOPE_QUALIFIER, " ").replace(/\s+/g, " ").trim();

export function createChatService(deps: ChatServiceDeps): ChatService {
  const { orchestrator, logger } = deps;
  const currentOf = async (
    routed: ReturnType<OrchestratorService["redirectMessage"]>,
    refused: string,
    ids: Readonly<Record<string, string>>,
  ): Async<RoutingView, ServiceErrorCode> => {
    const result = await routed;
    if (result.ok) return ok(routingViews(result.value).current);
    logger.info(refused, { ...ids, code: result.error.code });
    return result;
  };
  return {
    async messages(projectId, at) {
      const page = await orchestrator.listMessages(projectId, { ...at, limit: PAGE_SIZE });
      if (!page.ok) {
        return err(domainError("invalid-cursor", "the cursor is not a message page"));
      }
      return ok({
        entries: page.value.entries.map(entryView),
        ...(page.value.next === undefined ? {} : { next: page.value.next }),
        ...(page.value.previous === undefined ? {} : { previous: page.value.previous }),
      });
    },

    async newestId(projectId) {
      const page = await orchestrator.listMessages(projectId, { limit: 1 });
      if (!page.ok) {
        throw new Error(`newest message of project ${projectId}: ${page.error.code}`);
      }
      return page.value.entries[0]?.message.id ?? null;
    },

    async related(projectId) {
      const [waiting, changes, shapings] = await Promise.all([
        deps.requests.listWaiting(projectId),
        deps.changes.listChanges(projectId),
        deps.shapings.listShapings(projectId),
      ]);
      return relatedView(waiting, changes, shapings);
    },

    async send(projectId, input) {
      const thread = threadOf(input.thread);
      if (thread === "invalid") {
        return err(domainError("invalid-message", "thread is not a valid id", { issue: "thread" }));
      }
      const posted = await orchestrator.postUserMessage({
        projectId,
        text: input.text,
        key: input.key,
        ...(thread === undefined ? {} : { thread }),
        ...(input.replyTo === undefined ? {} : { replyTo: input.replyTo }),
      });
      if (!posted.ok) return posted;
      return ok({ message: messageView(posted.value) });
    },

    redirect: (projectId, messageId, target) =>
      currentOf(
        orchestrator.redirectMessage(projectId, messageId, target),
        "chat redirect refused",
        { "project.id": projectId, "message.id": messageId },
      ),

    answer: (projectId, questionId, choice) =>
      currentOf(orchestrator.answerQuestion(projectId, questionId, choice), "chat answer refused", {
        "project.id": projectId,
        "question.id": questionId,
      }),

    searchRefs: (projectId, text) =>
      deps.search.search(projectId, text, { limit: REF_SEARCH_LIMIT }),

    async searchForge(projectId, text) {
      const found = await deps.forge.forProject(projectId);
      if (!found.ok) {
        logger.info("chat forge unavailable", { "project.id": projectId, code: found.error.code });
        return { ok: false, reason: "not-connected" };
      }
      const { forge, repo } = found.value;
      const typed = withoutQualifiers(text);
      const byNumber = typed === "" || DIGITS.test(typed);
      const listed = byNumber
        ? await forge.listOpenItems(repo)
        : await forge.searchItems(repo, typed);
      if (!listed.ok) {
        logger.warn("chat forge read failed", { "project.id": projectId, code: listed.error.code });
        return { ok: false, reason: "unavailable" };
      }
      const items = byNumber
        ? listed.value.filter((i) => String(i.number).startsWith(typed))
        : listed.value;
      return { ok: true, items };
    },
  };
}

type Thread = NonNullable<Parameters<OrchestratorService["postUserMessage"]>[0]["thread"]>;

function threadOf(thread: SendInput["thread"]): Thread | undefined | "invalid" {
  if (thread === undefined) return undefined;
  if (thread.kind === "change") {
    const id = parseId("change", thread.id);
    return id.ok ? { kind: "change", id: id.value } : "invalid";
  }
  const id = parseId("shaping", thread.id);
  return id.ok ? { kind: "shaping", id: id.value } : "invalid";
}
