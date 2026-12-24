import type { UnitId } from "@livespec/contracts";
import type { Receipt, Unit, UnitStatusView } from "./unit.ts";

export type ReviewFacts = {
  readonly latestClean: boolean | undefined;
  readonly openFindings: number;
};

export type StatusFacts = {
  readonly locked: boolean;
  readonly depsDone: boolean;
  readonly review?: ReviewFacts;
  readonly budget: number;
};

const finishes = (receipts: readonly Receipt[]) => receipts.filter((r) => r.kind === "finish");

/** Finish receipts counted in the unit's current budget. */
export const roundsUsed = (unit: Unit, receipts: readonly Receipt[]): number =>
  finishes(receipts).filter((r) => r.seq > unit.budgetFrom).length;

/** The round number the unit's next finish receipt gets (restarts at 1 with the budget). */
export const nextRound = (unit: Unit, receipts: readonly Receipt[]): number =>
  roundsUsed(unit, receipts) + 1;

export const latestFinish = (receipts: readonly Receipt[]): Receipt | undefined =>
  finishes(receipts).at(-1);

export const lastSeq = (receipts: readonly Receipt[]): number => receipts.at(-1)?.seq ?? 0;

/** Whether the unit has a start receipt after its last finish receipt. */
export const hasOpenStart = (receipts: readonly Receipt[]): boolean =>
  receipts.at(-1)?.kind === "start";

const isMerged = (r: Receipt): boolean =>
  r.outcome === "green" && r.merge !== undefined && "sha" in r.merge;

/** The merge commit of the latest finish when it is green and merged for the current digest. */
export function mergeShaOf(unit: Unit, receipts: readonly Receipt[]): string | undefined {
  const last = latestFinish(receipts);
  if (!last || last.digest !== unit.digest || !isMerged(last)) return undefined;
  return last.merge && "sha" in last.merge ? last.merge.sha : undefined;
}

/** Whether any finish receipt for the current digest is green and merged. */
export const hasMergedFinish = (unit: Unit, receipts: readonly Receipt[]): boolean =>
  finishes(receipts).some((r) => r.digest === unit.digest && isMerged(r));

function isRunning(unit: Unit, receipts: readonly Receipt[]): boolean {
  return hasOpenStart(receipts) && receipts.at(-1)?.digest === unit.digest;
}

function reviewReasons(review: ReviewFacts | undefined): UnitStatusView["reasons"] {
  if (!review) return [];
  return [
    ...(review.openFindings > 0 ? (["open-findings"] as const) : []),
    ...(review.latestClean === false ? (["review-not-clean"] as const) : []),
  ];
}

/**
 * First that applies: done, stuck, running, reopened, blocked, ready. A unit with an open round is
 * never `done`.
 */
export function deriveStatus(
  unit: Unit,
  receipts: readonly Receipt[],
  f: StatusFacts,
): UnitStatusView {
  const used = roundsUsed(unit, receipts);
  const view = (
    status: UnitStatusView["status"],
    reasons: UnitStatusView["reasons"] = [],
  ): UnitStatusView => ({ status, reasons, round: used, budget: f.budget });
  const open = reviewReasons(f.review);
  const mergedLatest = mergeShaOf(unit, receipts) !== undefined;
  if (mergedLatest && open.length === 0 && !isRunning(unit, receipts)) return view("done");
  if (used >= f.budget) return view("stuck", ["budget-used"]);
  if (isRunning(unit, receipts)) return view("running");
  if (hasMergedFinish(unit, receipts)) return view("reopened", open);
  const blockers = [
    ...(f.locked ? [] : (["plan-not-locked"] as const)),
    ...(f.depsDone ? [] : (["dependency-not-done"] as const)),
  ];
  return blockers.length > 0 ? view("blocked", blockers) : view("ready");
}

export type ChangeStatusFacts = {
  readonly locked: boolean;
  readonly budget: number;
  readonly reviews: ReadonlyMap<UnitId, ReviewFacts>;
};

/** Every unit's status; a unit's dependencies are done when each named unit is `done`. */
export function deriveStatuses(
  units: readonly Unit[],
  receipts: readonly Receipt[],
  f: ChangeStatusFacts,
): ReadonlyMap<UnitId, UnitStatusView> {
  const byName = new Map(units.map((u) => [u.name, u]));
  const out = new Map<UnitId, UnitStatusView>();
  const visiting = new Set<UnitId>();
  const statusOf = (unit: Unit): UnitStatusView => {
    const known = out.get(unit.id);
    if (known) return known;
    // A cycle cannot be stored (plans are validated); treat one as not done rather than recurse.
    visiting.add(unit.id);
    const depsDone = unit.contract.depends.every((name) => {
      const dep = byName.get(name);
      return dep !== undefined && !visiting.has(dep.id) && statusOf(dep).status === "done";
    });
    visiting.delete(unit.id);
    const review = f.reviews.get(unit.id);
    const view = deriveStatus(
      unit,
      receipts.filter((r) => r.unitId === unit.id),
      { locked: f.locked, depsDone, budget: f.budget, ...(review ? { review } : {}) },
    );
    out.set(unit.id, view);
    return view;
  };
  for (const unit of units) statusOf(unit);
  return out;
}
