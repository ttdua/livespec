import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ConversationRecord, Cursor, Harness } from "@earendil-works/pi-durable";
import { idOf, type Logger } from "@livespec/contracts";
import { ProjectDoc } from "./project-doc.ts";
import type { RunWatch } from "./run-watch.ts";

const PAGE = 100;
const ctx = BACKGROUND_CONTEXT;

async function projectConversations(harness: Harness): Promise<readonly ConversationRecord[]> {
  const all: ConversationRecord[] = [];
  let cursor: Cursor | undefined;
  do {
    const from = cursor;
    const page = await harness.commit((tx) => tx.scanConversations({}, PAGE, from), ctx);
    all.push(...page.items.filter((c) => c.owner === undefined));
    cursor = page.next;
  } while (cursor !== undefined);
  return all;
}

/**
 * On open: watches every project conversation (from now on, a failed run is routed as it ends)
 * and handles the failure each one's last run left, for runs that failed while no watcher ran.
 * The run watch remembers the last failure handled per conversation, so it is routed once.
 */
export async function reconcileFailures(deps: {
  harness: Harness;
  runWatch: RunWatch;
  logger: Logger;
}): Promise<void> {
  const conversations = await projectConversations(deps.harness);
  for (const { id } of conversations) {
    const project = await deps.harness.snapshot(ProjectDoc, id, ctx);
    if (project === undefined || project.projectId === "") continue;
    await deps.runWatch.watch(id, idOf("project", project.projectId));
  }
  await deps.runWatch.drain();
  deps.logger.info("orchestrator reconciled", { conversations: conversations.length });
}
