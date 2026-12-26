import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { Conversation } from "@earendil-works/pi-durable";
import type { Clock, Logger, ProjectId, Tracer } from "@livespec/contracts";
import { formatReference } from "@livespec/references";
import { chatRequestId } from "../domain/attempt.ts";
import {
  compactionFor,
  densityOf,
  shareOf,
  shorten,
  type ModelLimits,
} from "../domain/context-budget.ts";
import type { ChatMessage } from "../domain/message.ts";
import type { ChatStore } from "../ports.ts";
import type { OrchestratorService } from "../server/orchestrator-service.ts";
import type { ConversationPort, ProjectsPort } from "../server/ports.ts";
import type { Conversations } from "./conversations.ts";
import { limitsOf } from "./model-limits.ts";
import type { ModelUnavailable, OrchestratorModelSource, ReadyModel } from "./model-source.ts";
import { serialByKey } from "../server/serial.ts";
import { reportUnavailable, unavailableReason } from "./unavailable.ts";
import { openWakeContext, type WakeInput } from "./wake-context.ts";

export const CHAT_USER_ENTRY = "livespec.chat-user";
export const ORCHESTRATOR_THINKING = "low";
export const ORCHESTRATOR_MAX_TURNS = 20;

export type WakeDeps = Readonly<{
  source: OrchestratorModelSource;
  projects: ProjectsPort;
  chat: ChatStore;
  service: Pick<
    OrchestratorService,
    "postOrchestratorMessage" | "statusSnapshot" | "conversationFacts"
  >;
  conversations: Conversations;
  clock: Clock;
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

/** A non-message submission of a wake: what to submit when the model is ready, and what instead. */
export type WakeExtra = Readonly<{
  /** What `submit` sends the model. */
  input: WakeInput;
  submit(conversation: Conversation): Promise<void>;
  /** Replaces the unavailable message while the model is unavailable. */
  instead(conversation: Conversation): Promise<void>;
}>;

export type Wake = Pick<ConversationPort, "submitMessage"> &
  Readonly<{
    /**
     * Checks the project's model; when it is available configures the conversation and submits
     * `given` with every pending message of the project, in order. Otherwise posts the unavailable
     * message and submits nothing. A removed project does nothing.
     */
    wakeProject(projectId: ProjectId, given?: WakeItem): Promise<void>;
    /**
     * Wakes as `wakeProject` and then submits `extra`; while the model is unavailable runs
     * `extra.instead` and posts no unavailable message. A removed project does nothing.
     */
    wakeWith(projectId: ProjectId, extra: WakeExtra): Promise<void>;
    /** Runs `fn` on the project's conversation under the wake lock; a removed project does nothing. */
    withConversation(projectId: ProjectId, fn: (c: Conversation) => Promise<void>): Promise<void>;
  }>;

type WakeOf = Readonly<{ given?: WakeItem; extra?: WakeExtra }>;

const sameItem = (a: WakeItem, b: WakeItem): boolean =>
  a.message.id === b.message.id && a.attempt === b.attempt;

/** The project's pending messages in order; `given` replaces its pending twin (keeping its note) or comes last. */
function wakeList(pending: readonly WakeItem[], given: WakeItem | undefined): readonly WakeItem[] {
  if (given === undefined) return pending;
  if (!pending.some((item) => sameItem(item, given))) return [...pending, given];
  return pending.map((item) => (sameItem(item, given) ? given : item));
}

/** A wake item with the submission it makes, its content within the model's input share. */
type ItemInput = WakeItem & WakeInput;

const itemInput = (projectId: ProjectId, limits: ModelLimits, item: WakeItem): ItemInput => ({
  ...item,
  requestId: chatRequestId(projectId, item.message.id, item.attempt),
  text: shorten(chatInputContent(item.message, item.note), shareOf(limits, "input")),
});

async function submitItem(
  chat: ChatStore,
  conversation: Conversation,
  projectId: ProjectId,
  { message, attempt, requestId, text }: ItemInput,
): Promise<void> {
  await conversation.submit(
    {
      type: "input",
      content: text,
      requestId,
      whenBusy: "steer",
      entry: { kind: CHAT_USER_ENTRY, data: { messageId: message.id, attempt } },
    },
    BACKGROUND_CONTEXT,
  );
  await chat.markSubmitted(projectId, message.id, attempt);
}

/**
 * Sets the model of the wake. A changed model, or a conversation without thresholds, gets them at
 * once, also when the inputs join a run; a new context sets them again from its texts.
 */
async function configure(
  conversation: Conversation,
  ready: ReadyModel,
  limits: ModelLimits,
  inputs: readonly WakeInput[],
): Promise<void> {
  const ctx = BACKGROUND_CONTEXT;
  const { model, compaction } = await conversation.agent(ctx);
  const changed = model?.provider !== ready.provider || model.modelId !== ready.modelId;
  const density = densityOf(inputs.map((input) => input.text));
  await conversation.configure(
    {
      model: ready,
      thinkingLevel: ORCHESTRATOR_THINKING,
      maxTurns: ORCHESTRATOR_MAX_TURNS,
      ...(changed || compaction === undefined
        ? { compaction: compactionFor(limits, density) }
        : {}),
    },
    ctx,
  );
}

/**
 * Wakes project conversations. Wakes of one project run one at a time, so messages are submitted
 * in order; a wake returns once its inputs are admitted, not when the run ends.
 */
export function createWake(deps: WakeDeps): Wake {
  const serial = serialByKey();

  async function runWake(projectId: ProjectId, ready: ReadyModel, wakeOf: WakeOf) {
    const conversation = await deps.conversations.conversationFor(projectId);
    const limits = limitsOf(deps.source.models(), ready);
    const items = wakeList(await deps.chat.pendingSubmissions(projectId), wakeOf.given).map(
      (item) => itemInput(projectId, limits, item),
    );
    const inputs = wakeOf.extra === undefined ? items : [...items, wakeOf.extra.input];
    await configure(conversation, ready, limits, inputs);
    if (inputs.length > 0) {
      await openWakeContext(deps, conversation, projectId, limits, inputs);
    }
    for (const [i, item] of items.entries()) {
      await submitItem(deps.chat, conversation, projectId, item);
      // A wake counts once the conversation took a message, so a failed submit keeps the dedupe key.
      if (i === 0) await deps.chat.recordWake(projectId);
    }
    if (wakeOf.extra !== undefined) {
      await wakeOf.extra.submit(conversation);
      if (items.length === 0) await deps.chat.recordWake(projectId);
    }
    deps.logger.info("orchestrator woken", { projectId, submitted: items.length });
  }

  async function unavailable(projectId: ProjectId, error: ModelUnavailable, wakeOf: WakeOf) {
    const reason = unavailableReason(error);
    deps.logger.warn("orchestrator model unavailable", { projectId, code: reason });
    if (wakeOf.extra === undefined) await reportUnavailable(deps, projectId, reason);
    else await wakeOf.extra.instead(await deps.conversations.conversationFor(projectId));
  }

  async function wake(projectId: ProjectId, wakeOf: WakeOf): Promise<void> {
    const project = await deps.projects.get(projectId);
    if (project === undefined) {
      deps.logger.info("orchestrator wake of a removed project skipped", { projectId });
      return;
    }
    const checked = await deps.source.check(project.orchestratorModel);
    if (!checked.ok) await unavailable(projectId, checked.error, wakeOf);
    else await runWake(projectId, checked.value, wakeOf);
  }

  const locked = (projectId: ProjectId, fn: () => Promise<void>) =>
    deps.tracer.span("orchestrator.wake", () => serial(projectId, fn), {
      "project.id": projectId,
    });
  const wakeProject = (projectId: ProjectId, given?: WakeItem) =>
    locked(projectId, () => wake(projectId, given === undefined ? {} : { given }));

  return {
    wakeProject,
    wakeWith: (projectId, extra) => locked(projectId, () => wake(projectId, { extra })),
    withConversation: (projectId, fn) =>
      locked(projectId, async () => {
        if ((await deps.projects.get(projectId)) === undefined) return;
        await fn(await deps.conversations.conversationFor(projectId));
      }),
    submitMessage: (projectId, message, attempt, note) =>
      wakeProject(projectId, { message, attempt, ...(note === undefined ? {} : { note }) }),
  };
}
