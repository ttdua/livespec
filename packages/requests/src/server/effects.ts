import type { SessionId } from "@livespec/contracts";
import { triggerOf, type PlannedInput } from "../domain/decision.ts";
import type { Request, ThreadMessage } from "../domain/request.ts";
import type { RequestsServiceDeps } from "./deps.ts";

/** Draft key of a request's answer dialog. */
export const draftKey = (request: Request): string => `request:${request.id}`;

/** The asker, else the main session of the subject change. */
export async function recipientOf(
  deps: RequestsServiceDeps,
  request: Request,
): Promise<SessionId | undefined> {
  if (request.asker !== undefined) return request.asker;
  if (request.subject.kind !== "change") return undefined;
  return deps.mainSessions.of(request.subject.changeId);
}

/** A message Input key gets the stored message's `seq`. */
const keyOf = (input: PlannedInput, message: ThreadMessage | undefined): string =>
  message === undefined ? input.key : `${input.key}:${message.seq}`;

const logFields = (request: Request) => ({
  requestId: request.id,
  projectId: request.projectId,
});

async function enqueueInputs(
  deps: RequestsServiceDeps,
  request: Request,
  inputs: readonly PlannedInput[],
  message: ThreadMessage | undefined,
): Promise<void> {
  if (inputs.length === 0) return;
  let sessionId: SessionId | undefined;
  try {
    sessionId = await recipientOf(deps, request);
  } catch {
    deps.logger.warn("request recipient not found", { ...logFields(request), code: "of-failed" });
    return;
  }
  if (sessionId === undefined) {
    deps.logger.warn("request input skipped: no session", logFields(request));
    return;
  }
  for (const input of inputs) {
    try {
      const queued = await deps.inputs.enqueue({
        projectId: request.projectId,
        sessionId,
        class: input.class,
        key: keyOf(input, message),
        text: input.text,
        ...triggerOf(input.trigger),
      });
      if (!queued.ok) {
        deps.logger.warn("request input not queued", {
          ...logFields(request),
          sessionId,
          code: queued.error.code,
        });
      }
    } catch {
      deps.logger.warn("request input not queued", {
        ...logFields(request),
        sessionId,
        code: "enqueue-failed",
      });
    }
  }
}

async function clearDraft(deps: RequestsServiceDeps, request: Request): Promise<void> {
  try {
    await deps.drafts.clear(draftKey(request));
  } catch {
    deps.logger.warn("request draft not cleared", { ...logFields(request), code: "clear-failed" });
  }
}

/** After commit: Inputs to the asker or main session, then the draft; failures are logged. */
export async function runEffects(
  deps: RequestsServiceDeps,
  committed: Readonly<{
    outcome: Readonly<{ request: Request; inputs: readonly PlannedInput[]; clearDraft: boolean }>;
    message?: ThreadMessage;
  }>,
): Promise<void> {
  const { request, inputs, clearDraft: clear } = committed.outcome;
  await enqueueInputs(deps, request, inputs, committed.message);
  if (clear) await clearDraft(deps, request);
}
