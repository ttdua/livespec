import {
  domainError,
  err,
  ok,
  type ChangeId,
  type DomainError,
  type Result,
} from "@livespec/contracts";
import type { Change, PhasePosition } from "../domain/change.ts";
import type { ChangesServiceDeps } from "./deps.ts";
import { logPortFailure, mainSessionOf } from "./port-effects.ts";
import type { PhaseTrigger } from "./ports.ts";

type Delivery = Result<void, DomainError<"unavailable" | "no-main-session">>;

/** Stable per change, phase and iteration: a repeat stores nothing new. */
export const phaseEntryKey = (id: ChangeId, phase: Pick<PhasePosition, "phaseId" | "iteration">) =>
  `change:${id}:phase:${phase.phaseId}:${phase.iteration}`;

export const phaseTriggerOf = (key: string): PhaseTrigger => ({ kind: "phase", id: key });

/** A port call that may reject: a throw becomes the failure `thrown`, so it stays post-commit. */
async function attempt<T>(
  call: () => Promise<Result<T, DomainError<string>>>,
  thrown: string,
): Promise<Result<T, { code: string }>> {
  try {
    const result = await call();
    return result.ok ? result : err({ code: result.error.code });
  } catch {
    return err({ code: thrown });
  }
}

/**
 * Renders the phase entry of the change's current phase and enqueues it on the main session.
 * Every failure is logged (ids and code only) and returned; callers decide whether it matters.
 */
export async function deliverPhaseEntry(
  deps: ChangesServiceDeps,
  change: Change,
  opts: { milestone: boolean; returnedFrom?: { phaseId: string; reason: string } },
): Promise<Delivery> {
  const session = mainSessionOf(change);
  if (session === undefined || change.state.stage !== "started") {
    logPortFailure(deps, "PhaseEntries.deliver", change, "no-main-session");
    return err(domainError("no-main-session", "the change has no main session"));
  }
  const phase = change.state.phase;
  const rendered = await attempt(
    () =>
      deps.phaseEntries.render({
        change,
        phase,
        ...(opts.returnedFrom && { returnedFrom: opts.returnedFrom }),
      }),
    "render-threw",
  );
  if (!rendered.ok) {
    logPortFailure(deps, "PhaseEntries.render", change, rendered.error.code);
    return err(domainError("unavailable", "the phase entry is unavailable"));
  }
  const key = phaseEntryKey(change.id, phase);
  const enqueued = await attempt(
    () =>
      deps.inputs.enqueue({
        projectId: change.projectId,
        sessionId: session,
        key,
        text: rendered.value,
        ...(opts.milestone && { trigger: phaseTriggerOf(key) }),
      }),
    "enqueue-threw",
  );
  if (!enqueued.ok) {
    logPortFailure(deps, "InputSink.enqueue", change, enqueued.error.code);
    return err(domainError("unavailable", "the phase entry was refused"));
  }
  return ok(undefined);
}
