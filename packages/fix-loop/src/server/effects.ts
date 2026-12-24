import { parseId, type ChangeId } from "@livespec/contracts";
import type { EffectHandler, EffectToRun, NewEffect } from "@livespec/store";
import * as v from "valibot";
import { isOpen } from "./build-facts.ts";
import type { FixLoopServiceDeps } from "./deps.ts";
import type { MainMessage } from "./message-text.ts";

export const MESSAGE_EFFECT = "fixloop.message";
export const CLOSE_REVIEW_EFFECT = "fixloop.close-review";

/** A message to the change's main session; `key` is the key of its Input. */
export const messageEffect = (
  changeId: ChangeId,
  message: MainMessage,
  key: string,
): NewEffect => ({
  kind: MESSAGE_EFFECT,
  idempotencyKey: key,
  payload: { changeId, class: message.class, text: message.text },
});

export const closeReviewEffect = (changeId: ChangeId, taskId: string): NewEffect => ({
  kind: CLOSE_REVIEW_EFFECT,
  idempotencyKey: `${CLOSE_REVIEW_EFFECT}:${taskId}`,
  payload: { taskId, changeId },
});

const ChangeIdSchema = v.custom<ChangeId>((x) => typeof x === "string" && parseId("change", x).ok);

const MessagePayload = v.object({
  changeId: ChangeIdSchema,
  class: v.picklist(["signal", "notice"]),
  text: v.string(),
});

const CloseReviewPayload = v.object({ changeId: ChangeIdSchema, taskId: v.string() });

function payloadOf<T>(schema: v.GenericSchema<unknown, T>, effect: EffectToRun): T {
  const parsed = v.safeParse(schema, effect.payload);
  if (!parsed.success) throw new Error(`malformed payload for ${effect.kind}`);
  return parsed.output;
}

/** Enqueues the message for the main session the change has now; without one it is logged. */
async function sendMessage(deps: FixLoopServiceDeps, effect: EffectToRun): Promise<void> {
  const message = payloadOf(MessagePayload, effect);
  const change = await deps.changes.get(message.changeId);
  if (change?.mainSession === undefined) {
    deps.logger.info("fix loop message not delivered", {
      changeId: message.changeId,
      code: "no-main-session",
    });
    return;
  }
  const sent = await deps.sessions.enqueue(change.mainSession, {
    projectId: change.projectId,
    class: message.class,
    text: message.text,
    key: effect.idempotencyKey,
  });
  if (!sent.ok) throw new Error(`fix loop message refused: ${sent.error.code}`);
}

/** Closes the sessions of the task; answers whether one is open afterwards. */
async function closePass(
  deps: FixLoopServiceDeps,
  changeId: ChangeId,
  taskId: string,
): Promise<boolean> {
  for (const session of await deps.sessions.ofTask(changeId, taskId)) {
    if (session.state !== "closed") await deps.sessions.close(session.id);
  }
  return (await deps.sessions.ofTask(changeId, taskId)).some(isOpen);
}

/**
 * Closes the sessions of the task twice at most, as recovery may add a successor meanwhile;
 * throws when one is still open, so that the outbox tries again later.
 */
async function closeReview(deps: FixLoopServiceDeps, effect: EffectToRun): Promise<void> {
  const { changeId, taskId } = payloadOf(CloseReviewPayload, effect);
  if (!(await closePass(deps, changeId, taskId))) return;
  if (await closePass(deps, changeId, taskId)) {
    throw new Error("a session of the review is still open");
  }
}

export function fixLoopEffectHandlers(
  deps: FixLoopServiceDeps,
): Readonly<Record<typeof MESSAGE_EFFECT | typeof CLOSE_REVIEW_EFFECT, EffectHandler>> {
  return {
    [MESSAGE_EFFECT]: (effect) => sendMessage(deps, effect),
    [CLOSE_REVIEW_EFFECT]: (effect) => closeReview(deps, effect),
  };
}
