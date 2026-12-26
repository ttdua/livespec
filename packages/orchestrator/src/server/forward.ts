import { domainError, err, ok, type Async, type ChangeId, type InputId } from "@livespec/contracts";
import { chatInputKey, routingAttempt } from "../domain/attempt.ts";
import type { RoutingRecord } from "@livespec/inputs";
import type { ChatMessage } from "../domain/message.ts";
import type { OrchestratorDeps } from "./deps.ts";
import { withIssues } from "./next-entry.ts";
import type { RoutingStep, ServiceErrorCode } from "./ports.ts";
import { markRecordRouted, markRoutedFromLog } from "./routed-marker.ts";

export type ForwardMode = "record" | "redirect";
export type ForwardRouting = Readonly<
  {
    reason: string;
    evidence: readonly string[];
    /** The named issues of the entry to store; absent when nobody named any. */
    issues?: readonly number[];
  } & ({ mode: "record" } | { mode: "redirect"; keepLinks: boolean })
>;
/** `inputId` for a started change (the caller routes), `record` for one not started (already routed). */
export type Forwarded = Readonly<{ inputId?: InputId; record?: RoutingRecord }>;

/**
 * Forwards the stored text of a user message to a change, unchanged. The Input key and the
 * attempt come from the message's current routing record, so a replay reuses its key and a
 * handed-back message gets a fresh one.
 */
export async function forward(
  deps: OrchestratorDeps,
  message: ChatMessage,
  changeId: ChangeId,
  routing: ForwardRouting,
): Async<Forwarded, ServiceErrorCode> {
  const change = await deps.changes.get(changeId);
  if (change === undefined || change.projectId !== message.projectId) {
    return err(domainError("change-not-found", `change ${changeId} not found`, { changeId }));
  }
  const { state } = change;
  if (state.stage === "closed") {
    return err(domainError("change-closed", `change ${changeId} is closed`, { changeId }));
  }
  if (state.stage === "not-started") return appendAndRoute(deps, message, changeId, routing);
  return enqueueInstruction(deps, message, changeId, state.mainSession);
}

async function enqueueInstruction(
  deps: OrchestratorDeps,
  message: ChatMessage,
  changeId: ChangeId,
  knownSession: string | undefined,
): Async<Forwarded, ServiceErrorCode> {
  const ensured =
    knownSession === undefined ? await deps.changes.ensureMainSession(changeId) : undefined;
  if (ensured !== undefined && !ensured.ok) return ensured;
  const session =
    ensured?.value.state.stage === "started" ? ensured.value.state.mainSession : knownSession;
  if (session === undefined) {
    return err(
      domainError("no-main-session", `change ${changeId} has no main session`, { changeId }),
    );
  }
  const existing = await deps.routing.get(message.projectId, message.id);
  if (!existing.ok && existing.error.code === "store-failed") return existing;
  const attempt = routingAttempt(existing.ok ? existing.value : undefined);
  const queued = await deps.inputs.enqueue({
    projectId: message.projectId,
    sessionId: session,
    class: "instruction",
    text: message.text,
    idempotencyKey: chatInputKey(message.projectId, message.id, attempt, changeId),
  });
  if (!queued.ok) return queued;
  return ok({ inputId: queued.value.input.id });
}

async function appendAndRoute(
  deps: OrchestratorDeps,
  message: ChatMessage,
  changeId: ChangeId,
  routing: ForwardRouting,
): Async<Forwarded, ServiceErrorCode> {
  const attach = withIssues({ decision: "attach", changeId }, routing.issues);
  const step: RoutingStep =
    routing.mode === "record"
      ? {
          kind: "record",
          raw: {
            projectId: message.projectId,
            messageId: message.id,
            routing: attach,
            reason: routing.reason,
            evidence: routing.evidence,
          },
        }
      : { kind: "redirect", messageId: message.id, raw: attach, keepLinks: routing.keepLinks };
  const stored = await deps.changes.appendContextAndRoute({
    projectId: message.projectId,
    changeId,
    note: message.text,
    routing: step,
  });
  if (stored.ok) {
    await markRecordRouted(deps, stored.value);
    return ok({ record: stored.value });
  }
  // A replay: the first run stored the record, the marker may lag behind it.
  if (stored.error.code === "already-routed") {
    await markRoutedFromLog(deps, message.projectId, [message.id]);
  }
  return stored;
}
