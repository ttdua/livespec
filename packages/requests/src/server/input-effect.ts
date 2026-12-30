import type { RequestId, SessionId } from "@livespec/contracts";
import type { EffectHandler, NewEffect } from "@livespec/store";
import { triggerOf, type PlannedInput } from "../domain/decision.ts";
import type { Request } from "../domain/request.ts";
import { parseInputEffect } from "../validate/parse-input-effect.ts";
import { readRepo, type RequestsServiceDeps } from "./deps.ts";

export const INPUT_EFFECT = "requests.input";

/** The outbox effect that enqueues `input` of `request`; its key is the Input's key. */
export function inputEffect(request: Request, input: PlannedInput): NewEffect {
  return {
    kind: INPUT_EFFECT,
    idempotencyKey: input.key,
    payload: { requestId: request.id, input },
  };
}

/** The outbox stores the message and shows it to the user, so it carries a code only. */
const failure = (code: string): Error => new Error(`${INPUT_EFFECT} failed: ${code}`);

/** `run`, with anything it throws replaced by an error naming `code` only. */
async function coded<T>(code: string, run: () => Promise<T>): Promise<T> {
  return run().catch(() => {
    throw failure(code);
  });
}

function parsed(payload: unknown) {
  const result = parseInputEffect(payload);
  if (!result.ok) throw failure(result.error.code);
  return result.value;
}

async function storedRequest(
  deps: RequestsServiceDeps,
  id: RequestId,
): Promise<Request | undefined> {
  return coded("read-failed", async () => readRepo(deps).get(id));
}

/**
 * The session that holds the asker's role now; without an asker, the one the subject change or
 * Shaping has now.
 */
async function recipientOf(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<SessionId | undefined> {
  const { asker, subject } = request;
  if (asker !== undefined) {
    return coded("holder-failed", async () => deps.askers.holderOf(asker));
  }
  return coded("of-failed", async () =>
    subject.kind === "change"
      ? deps.mainSessions.of(subject.changeId)
      : deps.mainSessions.ofShaping(subject.shapingId),
  );
}

function skip(deps: RequestsServiceDeps, fields: Record<string, string>): void {
  deps.logger.warn("request input skipped", fields);
}

/** Enqueues the Input; a session the port does not know ends it with a warning. */
async function enqueue(
  deps: RequestsServiceDeps,
  request: Request,
  sessionId: SessionId,
  input: PlannedInput,
): Promise<void> {
  const queued = await coded("enqueue-failed", async () =>
    deps.inputs.enqueue({
      projectId: request.projectId,
      sessionId,
      class: input.class,
      key: input.key,
      text: input.text,
      ...triggerOf(input.trigger),
    }),
  );
  if (queued.ok) return;
  if (queued.error.code !== "session-not-found") throw failure(queued.error.code);
  skip(deps, {
    requestId: request.id,
    projectId: request.projectId,
    sessionId,
    code: queued.error.code,
  });
}

async function deliver(deps: RequestsServiceDeps, payload: unknown): Promise<void> {
  const { requestId, input } = parsed(payload);
  const request = await storedRequest(deps, requestId);
  if (request === undefined) {
    skip(deps, { requestId, code: "request-not-found" });
    return;
  }
  const sessionId = await recipientOf(deps, request);
  if (sessionId === undefined) {
    skip(deps, { requestId, projectId: request.projectId, code: "no-session" });
    return;
  }
  await enqueue(deps, request, sessionId, input);
}

/**
 * Enqueues the Input of a `requests.input` effect for the session that holds the role of the
 * request's asker now, or else the current session of its change or Shaping. A gone request or
 * session ends the effect with a warning; any other failure throws an error that carries a code
 * only, so the dispatcher retries it.
 */
export function requestEffectHandlers(
  deps: RequestsServiceDeps,
): Readonly<Record<typeof INPUT_EFFECT, EffectHandler>> {
  return { [INPUT_EFFECT]: (effect) => deliver(deps, effect.payload) };
}
