import type { ChangeRow } from "@livespec/changes";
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
import type {
  ChatEntry,
  ChatMessage,
  OrchestratorService,
  RedirectTarget,
  ServiceErrorCode,
} from "@livespec/orchestrator";
import type { ProjectForge } from "@livespec/mcp";
import { formatReference } from "@livespec/references";
import type { ReferenceSearch, SearchResult } from "@livespec/references/server";
import type { RequestRow, RequestsService } from "@livespec/requests";
import type { ShapingRow, ShapingsService } from "@livespec/shapings";
import type { ChangesService } from "@livespec/changes";
import type { RoutingRecord } from "@livespec/inputs";
import { statusLine } from "#lib/features/board/domain/status-line.ts";
import { statusText } from "#lib/features/board/domain/status-text.ts";
import type {
  ChangeRelated,
  ChatEntryView,
  ChatMessageView,
  ChatPageView,
  RelatedView,
  RoutingView,
} from "../domain/views.ts";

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
  | { readonly ok: false; readonly reason: "not-connected" };

export type ChatService = {
  messages(projectId: ProjectId, cursor?: string): Async<ChatPageView, "invalid-cursor">;
  related(projectId: ProjectId): Promise<RelatedView>;
  send(projectId: ProjectId, input: SendInput): Async<ChatEntryView, "invalid-message">;
  redirect(
    projectId: ProjectId,
    messageId: string,
    target: RedirectTarget,
  ): Async<RoutingView, ServiceErrorCode>;
  searchRefs(projectId: ProjectId, text: string): Promise<readonly SearchResult[]>;
  searchForge(projectId: ProjectId, text: string): Promise<ForgeSearchResult>;
};

export type ChatServiceDeps = {
  orchestrator: Pick<OrchestratorService, "listMessages" | "postUserMessage" | "redirectMessage">;
  requests: Pick<RequestsService, "listWaiting">;
  changes: Pick<ChangesService, "listChanges">;
  shapings: Pick<ShapingsService, "listShapings">;
  search: Pick<ReferenceSearch, "search">;
  forge: ProjectForge;
  logger: Logger;
};

const messageView = (m: ChatMessage): ChatMessageView => ({
  id: m.id,
  author: m.author,
  text: m.text,
  at: m.at.toISOString(),
  widgets: m.widgets.map(formatReference),
  ...(m.thread === undefined ? {} : { thread: { kind: m.thread.kind, id: m.thread.id } }),
  ...(m.replyTo === undefined ? {} : { replyTo: m.replyTo }),
});

const routingOf = (
  r: { readonly decision: RoutingView["decision"]; readonly changeId?: string | undefined },
  at: Date,
): RoutingView => ({
  decision: r.decision,
  ...(r.changeId === undefined ? {} : { changeId: r.changeId }),
  at: at.toISOString(),
});

/** The routing in force, and the earlier ones oldest first. */
function routingViews(record: RoutingRecord): NonNullable<ChatEntryView["routing"]> {
  const all = [
    routingOf(record.routing, record.at),
    ...record.redirects.map((r) => routingOf(r, r.at)),
  ];
  const current = all.at(-1) ?? routingOf(record.current, record.at);
  return { current, history: all.slice(0, -1) };
}

const entryView = (e: ChatEntry): ChatEntryView => ({
  message: messageView(e.message),
  ...(e.routing === undefined ? {} : { routing: routingViews(e.routing) }),
});

function changeState(row: ChangeRow): string {
  const { state } = row;
  if (state.stage === "not-started") return "not started";
  if (state.stage === "started") return state.paused ? "paused" : `phase ${state.phase.phaseId}`;
  return state.outcome.kind === "merged" ? "merged" : "abandoned";
}

function waitingByChange(waiting: readonly RequestRow[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const row of waiting) {
    if (row.subject.kind !== "change") continue;
    counts.set(row.subject.changeId, (counts.get(row.subject.changeId) ?? 0) + 1);
  }
  return counts;
}

const relatedChange = (row: ChangeRow, waiting: number): ChangeRelated => {
  const closed = row.state.stage === "closed";
  return {
    name: row.name,
    state: changeState(row),
    statusLine: closed
      ? ""
      : statusText({ status: row.status.status, reasons: statusLine(row.status.reasons) }),
    waiting,
    closed,
  };
};

const shapingOpen = (row: ShapingRow): boolean =>
  row.state.stage === "queued" || row.state.stage === "active";

export function relatedView(
  waiting: readonly RequestRow[],
  changes: readonly ChangeRow[],
  shapings: readonly ShapingRow[],
): RelatedView {
  const counts = waitingByChange(waiting);
  const changeMap: Record<string, ChangeRelated> = {};
  const running: Array<RelatedView["running"][number]> = [];
  for (const row of changes) {
    const view = relatedChange(row, counts.get(row.id) ?? 0);
    changeMap[row.id] = view;
    if (row.state.stage === "started") {
      running.push({ kind: "change", id: row.id, title: row.name, status: view.statusLine });
    }
  }
  const shapingMap: Record<string, RelatedView["shapings"][string]> = {};
  for (const row of shapings) {
    shapingMap[row.id] = { title: row.title, status: row.status, open: shapingOpen(row) };
    if (shapingOpen(row)) {
      running.push({ kind: "shaping", id: row.id, title: row.title, status: row.status });
    }
  }
  return {
    waiting: waiting.map((r) => ({ id: r.id, ask: r.ask, whyNow: r.whyNow, kind: r.kind })),
    running,
    changes: changeMap,
    shapings: shapingMap,
  };
}

const DIGITS = /^\d+$/;
/** Search qualifiers that would widen the search beyond the project's repository. */
const SCOPE_QUALIFIER = /(?:^|\s)-?(?:repo|org|user|is|in):\S*/gi;
const withoutQualifiers = (text: string): string =>
  text.replace(SCOPE_QUALIFIER, " ").replace(/\s+/g, " ").trim();

export function createChatService(deps: ChatServiceDeps): ChatService {
  const { orchestrator, logger } = deps;
  return {
    async messages(projectId, cursor) {
      const page = await orchestrator.listMessages(projectId, {
        limit: PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (!page.ok) {
        return err(domainError("invalid-cursor", "the cursor is not a message page"));
      }
      return ok({
        entries: page.value.entries.map(entryView),
        ...(page.value.next === undefined ? {} : { next: page.value.next }),
      });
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

    async redirect(projectId, messageId, target) {
      const redirected = await orchestrator.redirectMessage(projectId, messageId, target);
      if (!redirected.ok) {
        logger.info("chat redirect refused", {
          "project.id": projectId,
          "message.id": messageId,
          code: redirected.error.code,
        });
        return redirected;
      }
      return ok(routingViews(redirected.value).current);
    },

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
        return { ok: false, reason: "not-connected" };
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
