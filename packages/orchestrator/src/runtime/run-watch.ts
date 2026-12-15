import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  LiveDoc,
  type ConversationId,
  type Harness,
  type Observation,
  type RunFailure,
} from "@earendil-works/pi-durable";
import type { Logger, ProjectId } from "@livespec/contracts";
import type { RoutingLog } from "@livespec/inputs";
import { RUN_FAILED_REASON, runFailedText } from "../domain/texts.ts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import { ProjectDoc, taskScope } from "./project-doc.ts";
import { ChatUserEntry, unroutedOf } from "./run-entries.ts";

export type RunWatchDeps = Readonly<{
  harness: Harness;
  chat: ChatStore;
  routing: RoutingLog;
  service: Pick<OrchestratorService, "routeFallback" | "postOrchestratorMessage">;
  logger: Logger;
}>;

export type RunWatch = Readonly<{
  /** Watches the conversation's `pi.live` until close; a second call for it does nothing. */
  watch(conversationId: ConversationId, projectId: ProjectId): Promise<void>;
  /**
   * Routes the failed run's unrouted user messages `reply` (`orchestrator run failed`) and posts one
   * failure message. The last failure of each conversation is handled once per runtime; the app
   * writes are idempotent, so a failure handled before a restart adds nothing.
   */
  handleFailure(
    conversationId: ConversationId,
    projectId: ProjectId,
    failure: RunFailure,
  ): Promise<void>;
  /**
   * Handles the current failure of every watched conversation and waits for all handling,
   * retrying a failure whose handling failed before.
   */
  drain(): Promise<void>;
  /** Stops every watch and waits for the failures being handled. */
  close(): Promise<void>;
}>;

const ctx = BACKGROUND_CONTEXT;

/**
 * The user messages a failed run handled: its inputs (the submissions it settled `unanswered`)
 * placed as `livespec.chat-user` entries. Items steered or queued behind the run are not inputs.
 */
async function failedRunMessages(harness: Harness, failure: RunFailure): Promise<string[]> {
  return harness.commit(async (tx) => {
    const ids: string[] = [];
    for (const submissionId of failure.inputs) {
      const record = await tx.submission(submissionId);
      const entryId = record?.entry;
      if (entryId === undefined) continue;
      const entry = await tx.entry(ChatUserEntry, entryId);
      if (entry !== undefined && !ids.includes(entry.data.messageId))
        ids.push(entry.data.messageId);
    }
    return ids;
  }, ctx);
}

/** Watches each project conversation's `pi.live` and handles a run that ends without an answer. */
export function createRunWatch(deps: RunWatchDeps): RunWatch {
  const watches = new Map<
    ConversationId,
    { projectId: ProjectId; observation?: Observation<unknown> }
  >();
  const lastFailure = new Map<ConversationId, { taskId: number; done: Promise<void> }>();
  let closed = false;

  async function fallback(c: ConversationId, projectId: ProjectId, failure: RunFailure) {
    const handled = await failedRunMessages(deps.harness, failure);
    const unrouted = await unroutedOf(deps, projectId, handled);
    if (unrouted.length === 0) return;
    // The message first: a crash before the routing leaves the messages unrouted, so a restart redoes both.
    const doc = await deps.harness.snapshot(ProjectDoc, c, ctx);
    const posted = await deps.service.postOrchestratorMessage({
      projectId,
      text: runFailedText,
      key: `run-failed:${taskScope(doc?.epoch ?? "", c, failure.taskId)}`,
    });
    if (!posted.ok) {
      deps.logger.warn("orchestrator failure message refused", {
        projectId,
        code: posted.error.code,
      });
    }
    for (const messageId of unrouted) {
      const routed = await deps.service.routeFallback(projectId, messageId, RUN_FAILED_REASON);
      if (!routed.ok) {
        deps.logger.warn("orchestrator fallback refused", {
          projectId,
          messageId,
          code: routed.error.code,
        });
      }
    }
    deps.logger.info("orchestrator run failure routed", {
      projectId,
      code: failure.reason,
      routed: unrouted.length,
    });
  }

  function handleFailure(c: ConversationId, projectId: ProjectId, failure: RunFailure) {
    if (closed) return Promise.resolve();
    const last = lastFailure.get(c);
    if (last?.taskId === failure.taskId) return last.done;
    const done = fallback(c, projectId, failure).catch((error: unknown) => {
      // Forget the failure so the next drain, observer call or open retries it.
      if (lastFailure.get(c)?.taskId === failure.taskId) lastFailure.delete(c);
      deps.logger.error("orchestrator run failure not routed", {
        projectId,
        code: error instanceof Error ? error.name : "unknown",
      });
    });
    lastFailure.set(c, { taskId: failure.taskId, done });
    return done;
  }

  /**
   * A synchronous observer, not a watch: a watch folds the commits made while its listener runs, so
   * two runs failing in a row could show only the second. The observer only schedules the work.
   */
  async function watch(c: ConversationId, projectId: ProjectId) {
    if (watches.has(c)) return;
    const entry: { projectId: ProjectId; observation?: Observation<unknown> } = { projectId };
    watches.set(c, entry);
    const seen = (failure: RunFailure | undefined) => {
      if (failure !== undefined) queueMicrotask(() => void handleFailure(c, projectId, failure));
    };
    const observation = await deps.harness.observeDoc(
      LiveDoc,
      c,
      {
        advance: (call) => seen(call.kind === "value" ? call.value.runFailure : undefined),
        end: () => undefined,
      },
      ctx,
    );
    if (observation === undefined) {
      watches.delete(c);
      return;
    }
    entry.observation = observation;
    seen(observation.value.runFailure);
  }

  async function drain() {
    for (const [c, { projectId }] of watches) {
      const live = await deps.harness.snapshot(LiveDoc, c, ctx);
      if (live?.runFailure !== undefined) await handleFailure(c, projectId, live.runFailure);
    }
    await Promise.all([...lastFailure.values()].map((f) => f.done));
  }

  return {
    watch,
    handleFailure,
    drain,
    async close() {
      closed = true;
      for (const w of watches.values()) w.observation?.detach();
      watches.clear();
      await Promise.all([...lastFailure.values()].map((f) => f.done));
    },
  };
}
