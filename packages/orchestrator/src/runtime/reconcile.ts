import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  LiveDoc,
  type ConversationId,
  type ConversationRecord,
  type Cursor,
  type Harness,
} from "@earendil-works/pi-durable";
import { idOf, type Logger, type ProjectId } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import { RUN_FAILED_REASON, runFailedText } from "../domain/texts.ts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import { ProjectDoc } from "./project-doc.ts";
import { unroutedOf } from "./run-entries.ts";
import type { RunWatch } from "./run-watch.ts";

export type ReconcileDeps = Readonly<{
  harness: Harness;
  runWatch: RunWatch;
  chat: ChatStore;
  routing: RoutingLog;
  service: Pick<OrchestratorService, "routeFallback" | "postOrchestratorMessage">;
  logger: Logger;
}>;

type ProjectConversation = Readonly<{ id: ConversationId; projectId: ProjectId }>;

const PAGE = 100;
/** How many of the newest messages `failureAlreadyPosted` looks at. */
const FAILURE_LOOKBACK = 50;
const ctx = BACKGROUND_CONTEXT;

async function projectConversations(harness: Harness): Promise<readonly ProjectConversation[]> {
  const records: ConversationRecord[] = [];
  let cursor: Cursor | undefined;
  do {
    const from = cursor;
    const page = await harness.commit((tx) => tx.scanConversations({}, PAGE, from), ctx);
    records.push(...page.items.filter((c) => c.owner === undefined));
    cursor = page.next;
  } while (cursor !== undefined);
  const found: ProjectConversation[] = [];
  for (const { id } of records) {
    const project = await harness.snapshot(ProjectDoc, id, ctx);
    if (project !== undefined && project.projectId !== "") {
      found.push({ id, projectId: idOf("project", project.projectId) });
    }
  }
  return found;
}

/**
 * True when the run watch already posted the failure message of the run that dropped `messageId`:
 * a `run-failed` message stored after it. The two paths key their messages differently (the sweep
 * does not know the run), so a crash between the post and the routing would post a second one.
 */
async function failureAlreadyPosted(
  chat: ChatStore,
  projectId: ProjectId,
  messageId: string,
): Promise<boolean> {
  const orphan = await chat.get(projectId, messageId);
  if (orphan === undefined) return false;
  const recent = await chat.page(projectId, { limit: FAILURE_LOOKBACK });
  return recent.some(
    (m) => m.author === "orchestrator" && m.text === runFailedText && m.seq > orphan.seq,
  );
}

/**
 * Routes `reply` (`orchestrator run failed`) the project's submitted, unrouted messages when its
 * conversation is idle: no run is left that could route them. They were handed to a run whose
 * failure was not handled before the process stopped, and a later run replaced `runFailure`.
 */
export async function routeOrphans(deps: ReconcileDeps, c: ProjectConversation): Promise<number> {
  const live = await deps.harness.snapshot(LiveDoc, c.id, ctx);
  if (live?.run !== undefined) return 0;
  const submitted = await deps.chat.submittedMessages(c.projectId);
  const orphans = await unroutedOf(
    deps,
    c.projectId,
    submitted.map((m) => m.id),
  );
  const first = orphans[0];
  if (first === undefined) return 0;
  if (!(await failureAlreadyPosted(deps.chat, c.projectId, first))) {
    // Keyed by the oldest orphan, so a restart between the message and the routing posts nothing new.
    const posted = await deps.service.postOrchestratorMessage({
      projectId: c.projectId,
      text: runFailedText,
      key: `orphaned:${c.projectId}:${first}`,
    });
    if (!posted.ok) {
      deps.logger.warn("orchestrator failure message refused", {
        projectId: c.projectId,
        code: posted.error.code,
      });
    }
  }
  for (const messageId of orphans) {
    const routed = await deps.service.routeFallback(c.projectId, messageId, RUN_FAILED_REASON);
    if (!routed.ok) {
      deps.logger.warn("orchestrator fallback refused", {
        projectId: c.projectId,
        messageId,
        code: routed.error.code,
      });
    }
  }
  return orphans.length;
}

/**
 * On open: watches every project conversation (from now on, a failed run is routed as it ends),
 * handles the failure each one's last run left, then routes the orphaned messages of idle ones.
 * The run watch remembers the last failure handled per conversation, so it is routed once.
 */
export async function reconcileFailures(deps: ReconcileDeps): Promise<void> {
  const conversations = await projectConversations(deps.harness);
  for (const c of conversations) await deps.runWatch.watch(c.id, c.projectId);
  await deps.runWatch.drain();
  let orphans = 0;
  for (const c of conversations) orphans += await routeOrphans(deps, c);
  deps.logger.info("orchestrator reconciled", { conversations: conversations.length, orphans });
}
