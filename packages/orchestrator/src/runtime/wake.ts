import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Conversation } from "@earendil-works/pi-durable";
import type { Logger, ProjectId, Tracer } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import { chatRequestId } from "../domain/attempt.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import type { ConversationPort, ProjectsPort } from "../server/ports.ts";
import type { Conversations } from "./conversations.ts";
import type { OrchestratorModelSource, ReadyModel } from "./model-source.ts";
import { serialByKey } from "./serial.ts";
import { reportUnavailable, unavailableReason } from "./unavailable.ts";

export const CHAT_USER_ENTRY = "livespec.chat-user";
export const ORCHESTRATOR_THINKING = "low";
export const ORCHESTRATOR_MAX_TURNS = 20;

export type WakeDeps = Readonly<{
  source: OrchestratorModelSource;
  projects: ProjectsPort;
  chat: ChatStore;
  service: Pick<OrchestratorService, "postOrchestratorMessage">;
  conversations: Conversations;
  logger: Logger;
  tracer: Tracer;
}>;

/** One user message to submit at its routing attempt, with the hand-back note when it has one. */
export type WakeItem = Readonly<{ message: ChatMessage; attempt: number; note?: string }>;

/** The model's view of a user message: its id, its text, its references and the hand-back note. */
export function chatInputContent(message: ChatMessage, note?: string): string {
  const lines = [`User message ${message.id}:`, message.text];
  if (message.references.length > 0) {
    lines.push(`References: ${message.references.map(formatReference).join(", ")}`);
  }
  if (note !== undefined) lines.push(`Handed back by its change: ${note}`);
  return lines.join("\n");
}

export type Wake = Pick<ConversationPort, "submitMessage"> &
  Readonly<{
    /**
     * Checks the project's model; when it is available configures the conversation and submits
     * `given` with every pending message of the project, in order. Otherwise posts the unavailable
     * message and submits nothing. A removed project does nothing.
     */
    wakeProject(projectId: ProjectId, given?: WakeItem): Promise<void>;
  }>;

const sameItem = (a: WakeItem, b: WakeItem): boolean =>
  a.message.id === b.message.id && a.attempt === b.attempt;

/** The project's pending messages in order; `given` replaces its pending twin (keeping its note) or comes last. */
function wakeList(pending: readonly WakeItem[], given: WakeItem | undefined): readonly WakeItem[] {
  if (given === undefined) return pending;
  if (!pending.some((item) => sameItem(item, given))) return [...pending, given];
  return pending.map((item) => (sameItem(item, given) ? given : item));
}

async function submitItem(
  chat: ChatStore,
  conversation: Conversation,
  projectId: ProjectId,
  { message, attempt, note }: WakeItem,
): Promise<void> {
  await conversation.submit(
    {
      type: "input",
      content: chatInputContent(message, note),
      requestId: chatRequestId(projectId, message.id, attempt),
      whenBusy: "steer",
      entry: { kind: CHAT_USER_ENTRY, data: { messageId: message.id, attempt } },
    },
    BACKGROUND_CONTEXT,
  );
  await chat.markSubmitted(projectId, message.id, attempt);
}

/**
 * Wakes project conversations. Wakes of one project run one at a time, so messages are submitted
 * in order; a wake returns once its inputs are admitted, not when the run ends.
 */
export function createWake(deps: WakeDeps): Wake {
  const serial = serialByKey();
  const ctx = BACKGROUND_CONTEXT;

  async function runWake(projectId: ProjectId, ready: ReadyModel, given?: WakeItem) {
    const conversation = await deps.conversations.conversationFor(projectId);
    await conversation.configure(
      { model: ready, thinkingLevel: ORCHESTRATOR_THINKING, maxTurns: ORCHESTRATOR_MAX_TURNS },
      ctx,
    );
    const items = wakeList(await deps.chat.pendingSubmissions(projectId), given);
    for (const [i, item] of items.entries()) {
      await submitItem(deps.chat, conversation, projectId, item);
      // A wake counts once the conversation took a message, so a failed submit keeps the dedupe key.
      if (i === 0) await deps.chat.recordWake(projectId);
    }
    deps.logger.info("orchestrator woken", { projectId, submitted: items.length });
  }

  async function wake(projectId: ProjectId, given?: WakeItem): Promise<void> {
    const project = await deps.projects.get(projectId);
    if (project === undefined) {
      deps.logger.info("orchestrator wake of a removed project skipped", { projectId });
      return;
    }
    const checked = await deps.source.check(project.orchestratorModel);
    if (!checked.ok) {
      const reason = unavailableReason(checked.error);
      deps.logger.warn("orchestrator model unavailable", { projectId, code: reason });
      await reportUnavailable(deps, projectId, reason);
      return;
    }
    await runWake(projectId, checked.value, given);
  }

  const wakeProject = (projectId: ProjectId, given?: WakeItem) =>
    deps.tracer.span("orchestrator.wake", () => serial(projectId, () => wake(projectId, given)), {
      "project.id": projectId,
    });

  return {
    wakeProject,
    submitMessage: (projectId, message, attempt, note) =>
      wakeProject(projectId, { message, attempt, ...(note === undefined ? {} : { note }) }),
  };
}
