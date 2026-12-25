import type { ProjectId } from "@livespec/contracts";
import type { RoutingRecord } from "@livespec/inputs";
import { routingAttempt } from "../domain/attempt.ts";
import { isOpen } from "../domain/clarification.ts";
import { isQuestion, type ChatMessage } from "../domain/message.ts";
import type { ConversationLine } from "../domain/recent-conversation.ts";
import type { StatusItem, StatusSnapshot } from "../domain/status-snapshot.ts";
import type { OrchestratorDeps } from "./deps.ts";
import type { OpenUnit } from "./ports.ts";
import { openItems, type OpenItems } from "./project-status.ts";

/** A change stays in the status snapshot this many days after it closed. */
export const CLOSED_DAYS = 14;

/** The most messages the recent conversation is read from. */
export const RECENT_READ = 100;

const DAY_MS = 86_400_000;

type AskedQuestion = Readonly<{ question: ChatMessage; asked: ChatMessage }>;

/** The open questions and the newest chat lines of a project; both newest first. */
export type ConversationFacts = Readonly<{
  questions: readonly AskedQuestion[];
  lines: readonly ConversationLine[];
}>;

type Records = ReadonlyMap<string, RoutingRecord | undefined>;

const itemsOfKind = (kind: "change" | "shaping", units: readonly OpenUnit[]): StatusItem[] =>
  units.map((unit) => ({ kind, ...unit }));

const statusItems = ({ requests, changes, shapings }: OpenItems): readonly StatusItem[] => [
  ...requests.map(({ id, kind, title, openedAt }) => ({
    kind: "request" as const,
    id,
    title,
    status: kind,
    openedAt,
  })),
  ...itemsOfKind("change", changes),
  ...itemsOfKind("shaping", shapings),
];

export async function statusSnapshot(
  deps: OrchestratorDeps,
  projectId: ProjectId,
): Promise<StatusSnapshot | undefined> {
  const since = new Date(deps.clock.now().getTime() - CLOSED_DAYS * DAY_MS);
  const [open, closed] = await Promise.all([
    openItems(deps, projectId),
    deps.changes.listClosedSince(projectId, since),
  ]);
  return open === undefined ? undefined : { project: open.title, open: statusItems(open), closed };
}

/** The current routing records of the messages `ids`, read once. */
async function recordsOf(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  ids: readonly string[],
): Promise<Records> {
  const distinct = [...new Set(ids)];
  const records = await deps.routing.list(projectId, distinct);
  return new Map(distinct.map((id, i) => [id, records[i]]));
}

/** The lines of `messages`, without the user messages that are inputs. */
async function linesOf(
  deps: OrchestratorDeps,
  projectId: ProjectId,
  messages: readonly ChatMessage[],
  records: Records,
): Promise<readonly ConversationLine[]> {
  const handedBack = await deps.chat.handedBackAmong(
    projectId,
    messages.flatMap(({ id }) => {
      const record = records.get(id);
      return record === undefined ? [] : [{ id, attempt: routingAttempt(record) }];
    }),
  );
  return messages.flatMap((message): ConversationLine[] => {
    if (message.author !== "user") return [{ message }];
    const record = records.get(message.id);
    if (record === undefined || handedBack.has(message.id)) return [];
    return [{ message, routing: record.current }];
  });
}

function openAmong(
  questions: readonly ChatMessage[],
  asked: readonly ChatMessage[],
  records: Records,
): readonly AskedQuestion[] {
  const byId = new Map(asked.map((message) => [message.id, message]));
  return questions.filter(isQuestion).flatMap((question) => {
    const { messageId } = question.question;
    const message = byId.get(messageId);
    return message !== undefined && isOpen(question.question, records.get(messageId))
      ? [{ question, asked: message }]
      : [];
  });
}

export async function conversationFacts(
  deps: OrchestratorDeps,
  projectId: ProjectId,
): Promise<ConversationFacts> {
  const [newest, unsettled] = await Promise.all([
    deps.chat.page(projectId, { limit: RECENT_READ }),
    deps.chat.unsettledQuestions(projectId),
  ]);
  const askedIds = unsettled.filter(isQuestion).map((q) => q.question.messageId);
  const asked = await deps.chat.many(projectId, askedIds);
  const records = await recordsOf(deps, projectId, [
    ...newest.filter((m) => m.author === "user").map((m) => m.id),
    ...askedIds,
  ]);
  return {
    questions: openAmong(unsettled, asked, records),
    lines: await linesOf(deps, projectId, newest, records),
  };
}
