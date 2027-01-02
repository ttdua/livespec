import {
  domainError,
  err,
  ok,
  type DomainError,
  type DomainEvent,
  type Result,
  type UnitId,
} from "@livespec/contracts";
import type { ChangeInfo } from "./facts.ts";
import type { Amendment, Receipt, Unit, UnitPlan, UnitsErrorCode } from "./unit.ts";

/** A plan a decision writes: the revision of a new plan is numbered before it is stored. */
export type NextPlan = Omit<UnitPlan, "revision" | "revisedAt"> &
  Partial<Pick<UnitPlan, "revision" | "revisedAt">>;

/** Work the service runs after the decision commits. */
export type FollowUp = {
  readonly kind: "start-base";
  readonly unit: string;
  readonly command: string;
};

/**
 * What a decide function changed. `plan` is the next plan with its version
 * already increased, its revision not yet numbered; `units` holds changed units only. The service adds the
 * `units.changed` event.
 */
export type UnitsDecision = {
  readonly plan?: NextPlan;
  readonly units: readonly Unit[];
  readonly receipts: readonly Receipt[];
  readonly amendments: readonly Amendment[];
  readonly events: readonly DomainEvent[];
  readonly followUps: readonly FollowUp[];
  /** The write replaces the awaited report about the base runs, in its own transaction. */
  readonly opensReport?: boolean;
  /** A unit that needs its Stuck request opened in the transaction that writes this decision. */
  readonly stuck?: { readonly unitId: UnitId; readonly rounds: number };
};

export type UnitsRefusal = DomainError<UnitsErrorCode>;
export type Decided = Result<UnitsDecision, UnitsRefusal>;

export const refuse = (
  code: UnitsErrorCode,
  message: string,
  details?: Record<string, unknown>,
): Result<never, UnitsRefusal> => err(domainError(code, message, details));

export const decision = (patch: Partial<UnitsDecision> = {}): UnitsDecision => ({
  units: [],
  receipts: [],
  amendments: [],
  events: [],
  followUps: [],
  ...patch,
});

/** The refusal of a start or finish its caller cancelled: nothing is recorded. */
export const cancelled = (): UnitsRefusal => domainError("cancelled", "the command was cancelled");

/** Nothing changed: no plan to save. */
export const noChange = (): Decided => ok(decision());

/** The next stored plan; every committed write increases the version by 1. */
export const bump = (plan: NextPlan, patch: Partial<Omit<NextPlan, "version">> = {}): NextPlan => ({
  ...plan,
  ...patch,
  version: plan.version + 1,
});

export const withoutLock = ({ lock: _lock, ...rest }: NextPlan): NextPlan => rest;

/** The first refusals every command shares: found, started, open, not paused. */
export function requireActiveChange(
  change: ChangeInfo | undefined,
): Result<ChangeInfo, UnitsRefusal> {
  if (!change) return refuse("change-not-found", "the change does not exist");
  if (change.stage === "not-started") return refuse("not-started", "the change is not started");
  if (change.stage === "closed") return refuse("change-closed", "the change is closed");
  if (change.paused) return refuse("change-paused", "the change is paused");
  return ok(change);
}
