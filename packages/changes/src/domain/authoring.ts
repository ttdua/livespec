import { ok, type DomainError, type Result } from "@livespec/contracts";
import type { Change, ChangeErrorCode, ChangeState } from "./change.ts";
import { refuse, requireStarted } from "./decision.ts";

type Started = Extract<ChangeState, { stage: "started" }>;

/**
 * Whether the change's document and spec delta may be written; `gateApproved` is the approval of
 * the current phase iteration's gate. Refused, checked in this order, with `not-started` or
 * `change-closed`, `change-paused`, `not-in-specify-phase` and `gate-approved`.
 */
export function decideAuthoring(
  change: Change,
  gateApproved: boolean,
): Result<Started, DomainError<ChangeErrorCode>> {
  const started = requireStarted(change);
  if (!started.ok) return started;
  const { paused, phase } = started.value;
  if (paused) return refuse("change-paused", "the change is paused");
  if (phase.kind !== "specify") {
    return refuse("not-in-specify-phase", "the change is not in a specify phase");
  }
  if (gateApproved) return refuse("gate-approved", "the gate of this iteration is approved");
  return ok(started.value);
}
