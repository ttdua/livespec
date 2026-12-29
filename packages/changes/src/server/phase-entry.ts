import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import type { Change, PhasePosition } from "../domain/change.ts";
import type { ChangesServiceDeps } from "./deps.ts";
import { attempt, currentSessionOf, logPortFailure } from "./port-effects.ts";
import type { PhaseTrigger } from "./ports.ts";

type Delivery = Result<void, DomainError<"unavailable" | "no-main-session">>;

/** Stable per change, phase and iteration: a repeat stores nothing new. */
export const phaseEntryKey = (id: ChangeId, phase: Pick<PhasePosition, "phaseId" | "iteration">) =>
  `change:${id}:phase:${phase.phaseId}:${phase.iteration}`;

export const phaseTriggerOf = (key: string): PhaseTrigger => ({ kind: "phase", id: key });

export type ReturnedFrom = Readonly<{ phaseId: string; reason: string }>;

/** The session and the key and class an Input of the change goes out with. */
export type InputSlot = Readonly<{
  session: SessionId;
  key: string;
  class?: "signal";
}>;

export type PhaseEntry = InputSlot &
  Readonly<{ milestone: boolean; returnedFrom?: ReturnedFrom | undefined }>;

/**
 * Renders the phase entry of the change's current phase and enqueues it as `entry` says.
 * Every failure is logged (ids and code only) and returned.
 */
export async function sendPhaseEntry(
  deps: ChangesServiceDeps,
  change: Change,
  entry: PhaseEntry,
): Promise<Delivery> {
  if (change.state.stage !== "started") return noMainSession(deps, change);
  const phase = change.state.phase;
  const { returnedFrom, key } = entry;
  const rendered = await attempt(
    () => deps.phaseEntries.render({ change, phase, ...(returnedFrom && { returnedFrom }) }),
    "render-threw",
  );
  if (!rendered.ok) {
    logPortFailure(deps, "PhaseEntries.render", change, rendered.error.code);
    return err(domainError("unavailable", "the phase entry is unavailable"));
  }
  const enqueued = await attempt(
    () =>
      deps.inputs.enqueue({
        projectId: change.projectId,
        sessionId: entry.session,
        key,
        text: rendered.value,
        ...(entry.class && { class: entry.class }),
        ...(entry.milestone && { trigger: phaseTriggerOf(key) }),
      }),
    "enqueue-threw",
  );
  if (!enqueued.ok) {
    logPortFailure(deps, "InputSink.enqueue", change, enqueued.error.code);
    return err(domainError("unavailable", "the phase entry was refused"));
  }
  return ok(undefined);
}

function noMainSession(deps: ChangesServiceDeps, change: Change): Delivery {
  logPortFailure(deps, "PhaseEntries.deliver", change, "no-main-session");
  return err(domainError("no-main-session", "the change has no main session"));
}

/**
 * Sends the phase entry of a phase the change just entered to its current main session.
 * Every failure is logged and returned; callers decide whether it matters.
 */
export async function deliverPhaseEntry(
  deps: ChangesServiceDeps,
  change: Change,
  opts: { milestone: boolean; returnedFrom?: ReturnedFrom },
): Promise<Delivery> {
  const opened = change.state.stage === "started" && change.state.mainSessionOpened;
  const session = opened ? await currentSessionOf(deps, change) : undefined;
  if (change.state.stage !== "started" || session === undefined) {
    return noMainSession(deps, change);
  }
  const key = phaseEntryKey(change.id, change.state.phase);
  return sendPhaseEntry(deps, change, { ...opts, session, key });
}
