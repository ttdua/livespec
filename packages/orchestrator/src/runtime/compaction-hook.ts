import type { Context } from "@earendil-works/chord/context";
import {
  CompactionTask,
  hook,
  LiveDoc,
  type EntryId,
  type HookApi,
  type HookRegistration,
} from "@earendil-works/pi-durable";
import { idOf, type Logger, type ProjectId } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import { renderDataBlock } from "@livespec/prompts";
import { estimateTokens, shareOf } from "../domain/context-budget.ts";
import type { NoticeFacts } from "../domain/texts.ts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import { conversationSection, noticesSection, questionsSection } from "./context-sections.ts";
import { currentLimits } from "./model-limits.ts";
import { NoticeEntry, readUnseenNotices } from "./notices.ts";
import { ProjectDoc } from "./project-doc.ts";
import { shortenEvenly } from "./result-limit.ts";
import { readEntries, readRunTexts, unroutedOf } from "./run-entries.ts";

export type CompactionHookDeps = Readonly<{
  chat: ChatStore;
  routing: RoutingLog;
  service: Pick<OrchestratorService, "conversationFacts">;
  logger: Logger;
}>;

/** The summary of a compaction whose records could not be read. */
export const UNREADABLE_SUMMARY = "The records could not be read. Call get_status before you act.";

/** Room for the text pi-durable puts around a summary. */
const WRAPPER_TOKENS = 40;

async function projectOf(api: HookApi, context: Context): Promise<ProjectId> {
  const projectId = (await api.snapshot(ProjectDoc, api.conversationId, context))?.projectId;
  if (projectId === undefined || projectId === "") throw new Error("conversation has no project");
  return idOf("project", projectId);
}

/**
 * The texts of the run's messages that are not routed yet and have no entry from `firstKept` on, in
 * order. Read from the raw history, so a message only an earlier summary held is found too.
 */
async function replacedUnrouted(
  deps: CompactionHookDeps,
  api: HookApi,
  projectId: ProjectId,
  firstKept: EntryId,
  context: Context,
): Promise<readonly string[]> {
  const first = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
  if (first === undefined) return [];
  const texts = await readRunTexts(api, { first }, context);
  const replaced = [...texts].filter(([, { entryId }]) => entryId < firstKept).map(([id]) => id);
  const unrouted = await unroutedOf(deps, projectId, replaced);
  return unrouted.map((id) => texts.get(id)?.text ?? "");
}

/** The unseen notices without an own entry from `firstKept` on, oldest first. */
async function replacedNotices(
  api: HookApi,
  firstKept: EntryId,
  context: Context,
): Promise<readonly NoticeFacts[]> {
  const [unseen, kept] = await Promise.all([
    readUnseenNotices(api, context),
    readEntries(api, { first: firstKept }, context),
  ]);
  const keptIds = new Set(kept.filter((e) => NoticeEntry.is(e)).map((e) => e.data.eventId));
  return unseen.filter(({ eventId }) => !keptIds.has(eventId));
}

const blockOf = (content: string): string =>
  renderDataBlock({ source: "unrouted-messages", content });

/**
 * The messages in one data block within `maxTokens`, from texts whose first line names the message.
 * That line stays whole and the rest of each text is shortened evenly.
 */
export function unroutedSection(texts: readonly string[], maxTokens: number): string | undefined {
  if (texts.length === 0) return undefined;
  const messages = texts.map((text) => {
    const [head = "", ...body] = blockOf(text).split("\n").slice(1, -1);
    return { head, body: body.join("\n") };
  });
  const bare = blockOf(messages.map(({ head }) => `${head}\n\n`).join(""));
  const bodies = shortenEvenly(
    messages.map(({ body }) => body),
    maxTokens - estimateTokens(bare),
  );
  return blockOf(messages.map(({ head }, i) => `${head}\n${bodies[i] ?? ""}`).join("\n"));
}

async function summaryOf(
  deps: CompactionHookDeps,
  api: HookApi,
  firstKept: EntryId,
  context: Context,
): Promise<string> {
  const projectId = await projectOf(api, context);
  const [limits, unrouted, notices, facts] = await Promise.all([
    currentLimits(api, context),
    replacedUnrouted(deps, api, projectId, firstKept, context),
    replacedNotices(api, firstKept, context),
    deps.service.conversationFacts(projectId),
  ]);
  const sections: string[] = [];
  let room = shareOf(limits, "summary") - WRAPPER_TOKENS;
  const add = (section: string | undefined): void => {
    if (section === undefined) return;
    const size = estimateTokens(`${section}\n`);
    if (size > room) return;
    sections.push(section);
    room -= size;
  };
  add(unroutedSection(unrouted, shareOf(limits, "summaryUnrouted")));
  add(noticesSection(notices, shareOf(limits, "notices")).text);
  add(questionsSection(facts.questions, Math.min(shareOf(limits, "questions"), room - 1)));
  add(conversationSection(facts.lines, room - 1));
  return sections.join("\n");
}

/**
 * Answers every compaction with a summary built from the records, within its share of the model's
 * context window, so pi-durable never asks the model for one. When the records cannot be read, the
 * summary is `UNREADABLE_SUMMARY`.
 */
export function compactionHook(deps: CompactionHookDeps): HookRegistration {
  return hook(CompactionTask, {
    beforeCompact: async ({ firstKept }, api, context) => {
      try {
        return { kind: "summary", summary: await summaryOf(deps, api, firstKept, context) };
      } catch (error) {
        deps.logger.error("orchestrator compaction without records", {
          conversationId: api.conversationId,
          code: error instanceof Error ? error.name : "unknown",
        });
        return { kind: "summary", summary: UNREADABLE_SUMMARY };
      }
    },
  });
}
