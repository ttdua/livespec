import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { InboxDoc, LiveDoc, type Conversation, type Tx } from "@earendil-works/pi-durable";
import type { Clock, ProjectId } from "@livespec/contracts";
import { compactionFor, densityOf, shareOf, type ModelLimits } from "../domain/context-budget.ts";
import type { NoticeFacts } from "../domain/texts.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import {
  conversationSection,
  noticesSection,
  questionsSection,
  statusSection,
} from "./context-sections.ts";
import { queuedNotices, readUnseenNotices, WakeContextEntry } from "./notices.ts";

export type WakeContextDeps = Readonly<{
  service: Pick<OrchestratorService, "statusSnapshot" | "conversationFacts">;
  clock: Clock;
}>;

/** An input a wake is about to submit, with its text as the model will read it. */
export type WakeInput = Readonly<{ requestId: string; text: string }>;

const ctx = BACKGROUND_CONTEXT;

/** True while no run is active and at least one input is new to the conversation. */
async function startsRun(
  tx: Tx,
  conversation: Conversation,
  inputs: readonly WakeInput[],
): Promise<boolean> {
  if ((await tx.doc(LiveDoc, conversation.id)).run !== undefined) return false;
  for (const { requestId } of inputs) {
    if ((await tx.submissionByRequest(conversation.id, requestId)) === undefined) return true;
  }
  return false;
}

const stored = ({ eventId, type, ids }: NoticeFacts) => ({ eventId, type, ids: { ...ids } });

/**
 * The notices no answered request has held, oldest first, with the queued ones. The inbox is read
 * first: a notice placed between the two reads is then in both, and never in none.
 */
async function unseenNotices(conversation: Conversation): Promise<readonly NoticeFacts[]> {
  const queued = await conversation.commit(
    async (tx) => queuedNotices((await tx.doc(InboxDoc, conversation.id)).items),
    ctx,
  );
  const placed = await readUnseenNotices(conversation, ctx);
  const placedIds = new Set(placed.map(({ eventId }) => eventId));
  return [...placed, ...queued.filter(({ eventId }) => !placedIds.has(eventId))];
}

/** The parts of a new context from the records, each within its share, and the notices it holds. */
async function readContextParts(
  deps: WakeContextDeps,
  conversation: Conversation,
  projectId: ProjectId,
  limits: ModelLimits,
) {
  const [facts, snapshot, unseen] = await Promise.all([
    deps.service.conversationFacts(projectId),
    deps.service.statusSnapshot(projectId),
    unseenNotices(conversation),
  ]);
  const notices = noticesSection(unseen, shareOf(limits, "notices"));
  const sections = [
    questionsSection(facts.questions, shareOf(limits, "questions")),
    conversationSection(facts.lines, shareOf(limits, "conversation")),
    statusSection(snapshot, shareOf(limits, "status")),
    notices.text,
  ].filter((section) => section !== undefined);
  return { sections, shown: notices.shown.map(stored), left: notices.left.map(stored) };
}

/**
 * Starts a new context built from the records before `inputs` are submitted, and sets the
 * compaction thresholds for its texts. Does nothing while a run is active, which the inputs join,
 * or when the conversation already has every input. The caller holds the project's wake lock.
 */
export async function openWakeContext(
  deps: WakeContextDeps,
  conversation: Conversation,
  projectId: ProjectId,
  limits: ModelLimits,
  inputs: readonly WakeInput[],
): Promise<void> {
  if (!(await conversation.commit((tx) => startsRun(tx, conversation, inputs), ctx))) return;
  const { sections, shown, left } = await readContextParts(deps, conversation, projectId, limits);
  const density = densityOf([...sections, ...inputs.map((input) => input.text)]);
  await conversation.configure({ compaction: compactionFor(limits, density) }, ctx);
  const content = sections.join("\n");
  await conversation.commit(async (tx) => {
    if (!(await startsRun(tx, conversation, inputs))) return;
    await conversation.admit(tx, {
      type: "write",
      entry: {
        kind: WakeContextEntry.kind,
        head: "self",
        model:
          content === "" ? [] : [{ role: "user", content, timestamp: deps.clock.now().getTime() }],
        data: { shown, left },
      },
    });
  }, ctx);
}
