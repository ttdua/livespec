import { idOf, parseId, type ChangeId, type SessionId } from "@livespec/contracts";
import type { EffectHandler, NewEffect } from "@livespec/store";
import * as v from "valibot";
import type { Change } from "../domain/change.ts";
import {
  RESUMED_TEXT,
  messageKey,
  resumeInputKey,
  unblockedText,
  type MessageCause,
} from "../domain/messages.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { unmergedDependencies } from "./gather-exit-facts.ts";
import type { InputSink } from "./ports.ts";

export const CHANGE_MESSAGE_EFFECT = "changes.message";

/** The outbox effect that tells the main agent of the change about `cause`. */
export const messageEffect = (changeId: ChangeId, cause: MessageCause): NewEffect => ({
  kind: CHANGE_MESSAGE_EFFECT,
  idempotencyKey: messageKey(changeId, cause),
  payload: { changeId, cause },
});

const changeId = v.pipe(
  v.string(),
  v.check((s) => parseId("change", s).ok),
  v.transform((s) => idOf("change", s)),
);
const count = v.pipe(v.number(), v.integer());
const payloadSchema = v.object({
  changeId,
  cause: v.variant("kind", [
    v.object({ kind: v.literal("resumed"), version: count }),
    v.object({
      kind: v.literal("unblocked"),
      merged: changeId,
      phaseId: v.string(),
      iteration: count,
    }),
  ]),
});

type FailureCode =
  "malformed-payload" | "read-failed" | "session-unread" | "enqueue-failed" | "invalid-input";

/** The outbox stores the message and shows it to the user, so it carries a code only. */
const failure = (code: FailureCode): Error => new Error(`${CHANGE_MESSAGE_EFFECT} failed: ${code}`);

/** `run`, with anything it throws replaced by an error naming `code` only. */
async function coded<T>(code: FailureCode, run: () => Promise<T>): Promise<T> {
  return run().catch(() => {
    throw failure(code);
  });
}

type Message = Readonly<{
  change: Change;
  key: string;
  text: string;
  class: NonNullable<Parameters<InputSink["enqueue"]>[0]["class"]>;
}>;

/**
 * The message to send now, or none when the change is not started or paused, or the cause no longer
 * holds. The messages of several Resumes share one Input, that of the newest Resume.
 */
async function messageNow(
  deps: ChangesServiceDeps,
  id: ChangeId,
  cause: MessageCause,
): Promise<Message | undefined> {
  const repo = readRepo(deps);
  const change = await repo.get(id);
  if (change?.state.stage !== "started" || change.state.paused) return undefined;
  if (cause.kind === "resumed") {
    const key = resumeInputKey(id, await repo.timeline(id));
    if (key === undefined) return undefined;
    return { change, key, text: RESUMED_TEXT, class: "instruction" };
  }
  const { phaseId, iteration } = change.state.phase;
  if (phaseId !== cause.phaseId || iteration !== cause.iteration) return undefined;
  if ((await unmergedDependencies(repo, change)).length > 0) return undefined;
  const merged = await repo.get(cause.merged);
  if (merged === undefined) return undefined;
  return { change, key: messageKey(id, cause), text: unblockedText(merged), class: "signal" };
}

function warnNoSession(deps: ChangesServiceDeps, change: Change, sessionId?: SessionId): void {
  deps.logger.warn("change message skipped", {
    changeId: change.id,
    projectId: change.projectId,
    ...(sessionId && { sessionId }),
    code: "no-main-session",
  });
}

async function deliver(deps: ChangesServiceDeps, payload: unknown): Promise<void> {
  const parsed = v.safeParse(payloadSchema, payload);
  if (!parsed.success) throw failure("malformed-payload");
  const { changeId: id, cause } = parsed.output;
  const message = await coded("read-failed", () => messageNow(deps, id, cause));
  if (message === undefined) return;
  const { change, ...input } = message;
  const sessionId = await coded("session-unread", async () => deps.sessions.current(id));
  if (sessionId === undefined) {
    warnNoSession(deps, change);
    return;
  }
  const queued = await coded("enqueue-failed", async () =>
    deps.inputs.enqueue({ projectId: change.projectId, sessionId, ...input }),
  );
  if (queued.ok) return;
  if (queued.error.code !== "session-not-found") throw failure(queued.error.code);
  warnNoSession(deps, change, sessionId);
}

/**
 * Enqueues the message of a `changes.message` effect for the main session the change has now.
 * Sends nothing when the change is not started or paused, or when the cause no longer holds; a
 * missing session ends the effect with a warning. Any other failure throws an error that carries a
 * code only, so the dispatcher retries it.
 */
export function changeEffectHandlers(
  deps: ChangesServiceDeps,
): Readonly<Record<typeof CHANGE_MESSAGE_EFFECT, EffectHandler>> {
  return { [CHANGE_MESSAGE_EFFECT]: (effect) => deliver(deps, effect.payload) };
}
