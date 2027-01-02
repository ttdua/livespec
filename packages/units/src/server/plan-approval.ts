import {
  domainError,
  type ChangeId,
  type Clock,
  type DomainError,
  type IdGenerator,
} from "@livespec/contracts";
import { bump, decision } from "../domain/decision.ts";
import type { ChangeInfo } from "../domain/facts.ts";
import { decideEdits, planGateIssues } from "../domain/plan-gate.ts";
import type { Unit, UnitPlan } from "../domain/unit.ts";
import { numberChanges } from "../domain/versions.ts";
import { parseEdits } from "../edits/parse-edits.ts";
import { baseRunFactsOf } from "./base-runs.ts";
import { unitRepo, type UnitsUnit } from "./deps.ts";
import type {
  ChangeFacts,
  ChangeSpec,
  PlanLimits,
  UnitRepository,
  UnitRepositoryFactory,
  VerifyRunListing,
} from "./ports.ts";
import { writeDecision } from "./run-command.ts";

/** What an approval is checked against, all bound to the caller's unit of work. */
export type PlanApprovalReads = {
  readonly change: ChangeFacts["get"];
  readonly spec: ChangeSpec["of"];
  readonly limits: PlanLimits["of"];
  runs(changeId: ChangeId, units: readonly Unit[]): Promise<readonly VerifyRunListing[]>;
};

/**
 * A checked Plan gate approval: why it cannot be approved, or one line per field its edits change
 * and the write that applies them at the time of the answer.
 */
export type PreparedPlanApproval =
  | Readonly<{ refusal: DomainError<string> }>
  | Readonly<{ changes: readonly string[]; apply(at: Date): Promise<void> }>;

export type PlanApprovalDeps = {
  readonly repos: UnitRepositoryFactory;
  readonly ids: IdGenerator;
  readonly clock: Clock;
};

export type PlanApprovalQuery = {
  readonly changeId: ChangeId;
  /** The phase and iteration of the gate. */
  readonly phaseId: string;
  readonly iteration: number;
  /** The edits as the client sent them. */
  readonly edits: unknown;
};

const refused = (code: string, message: string, details?: Record<string, unknown>) => ({
  refusal: domainError(code, message, details),
});

const isAtGate = (change: ChangeInfo, q: PlanApprovalQuery): boolean =>
  change.stage === "started" &&
  change.phase?.kind === "plan" &&
  change.phase.id === q.phaseId &&
  change.phase.iteration === q.iteration;

async function failingIssues(
  reads: PlanApprovalReads,
  changeId: ChangeId,
  checks: readonly string[],
  plan: UnitPlan,
  units: readonly Unit[],
) {
  return planGateIssues({
    checks,
    units,
    plan,
    spec: await reads.spec(changeId),
    limits: await reads.limits(changeId),
    baseRuns: baseRunFactsOf(await reads.runs(changeId, units)),
  }).failing;
}

/** Writes the edited units as the next version of the plan, revised at `at`. */
async function applyEdits(
  deps: PlanApprovalDeps,
  repo: UnitRepository,
  unit: UnitsUnit,
  stored: { readonly plan: UnitPlan; readonly units: readonly Unit[] },
  edited: readonly Unit[],
  at: Date,
): Promise<void> {
  const change = decision({ units: edited });
  const numbered = numberChanges(stored, { ...change, plan: bump(stored.plan) }, at);
  await writeDecision(deps, repo, unit, stored.plan, { ...change, ...numbered });
}

/**
 * Checks the approval of a Plan gate inside the caller's unit of work, reading and writing only
 * through it. Answers a refusal, never a throw, for any state of the change or its plan, checked
 * in this order: `plan-moved`, `no-plan`, `plan-not-ready` (`details.issues`), `invalid-edits`.
 * Starts no run; a paused change is accepted.
 */
export async function preparePlanApprovalInUnit(
  deps: PlanApprovalDeps,
  unit: UnitsUnit,
  reads: PlanApprovalReads,
  q: PlanApprovalQuery,
): Promise<PreparedPlanApproval> {
  const change = await reads.change(q.changeId);
  if (change === undefined || !isAtGate(change, q)) {
    return refused("plan-moved", "the change has left the phase of this gate");
  }
  const repo = unitRepo(deps, unit);
  const plan = await repo.plan(q.changeId);
  if (plan === undefined) return refused("no-plan", "no plan is stored");
  const units = await repo.units(q.changeId);
  const issues = await failingIssues(reads, q.changeId, change.phase?.checks ?? [], plan, units);
  if (issues.length > 0) {
    const message = issues.map((i) => i.message).join("; ");
    return refused("plan-not-ready", message, { issues });
  }
  const parsed = parseEdits(q.edits);
  if (!parsed.ok) return { refusal: parsed.error };
  const edited = decideEdits(units, parsed.value);
  if (!edited.ok) return { refusal: edited.error };
  return {
    changes: edited.value.lines,
    apply: async (at) => {
      if (edited.value.units.length === 0) return;
      await applyEdits(deps, repo, unit, { plan, units }, edited.value.units, at);
    },
  };
}
