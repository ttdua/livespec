import type { ChangeId, PhaseKind, UnitId } from "@livespec/contracts";
import {
  buildIssues,
  coverage,
  latestBaseRun,
  planIssues,
  type OnBranch,
} from "../domain/checks.ts";
import type { BaseRunFact } from "../domain/facts.ts";
import { mergeShaOf } from "../domain/status.ts";
import type { PlanIssue, Unit, UnitPlan, UnitsView, UnitView } from "../domain/unit.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import { baseRunsOf } from "./base-runs.ts";
import { readState, type UnitsState } from "./run-command.ts";
import { statusesOf } from "./unit-statuses.ts";

/** The unit's latest base run for the current base and command, running ones included. */
function baseRunView(
  unit: Unit,
  plan: UnitPlan,
  runs: readonly BaseRunFact[],
): UnitView["baseRun"] | undefined {
  const run = latestBaseRun(unit, plan, runs);
  if (run === undefined) return undefined;
  if (run.result !== undefined) return { ...run.result, state: run.state };
  if (run.state !== "running" || run.runId === undefined) return undefined;
  // A running run has no result yet: `state` says so, the outcome is a placeholder.
  return {
    runId: run.runId,
    outcome: "cannot-run",
    reason: "running",
    outputTail: "",
    state: "running",
  };
}

/**
 * The plan, every unit (dropped ones included) with its status, receipts, base run and pending
 * amendment, and the coverage of the delta. Reads each table once and each port at most once,
 * whatever the number of units; an unknown change is an empty view.
 */
export async function listUnits(deps: UnitsServiceDeps, changeId: ChangeId): Promise<UnitsView> {
  const state = await readState(deps, changeId);
  const { plan, units, receipts, amendments } = state;
  const { fixRounds: budget } = await deps.limits.of(changeId);
  if (plan === undefined) return { plan, budget, units: [], coverage: [], gaps: [] };
  const statuses = await statusesOf(deps, changeId, state, budget);
  const baseRuns = await baseRunsOf(deps, changeId);
  const spec = await deps.spec.of(changeId);
  const views = units.map((unit): UnitView => {
    const status = statuses.get(unit.id);
    if (status === undefined) throw new Error(`no status for unit ${unit.id}`);
    const baseRun = baseRunView(unit, plan, baseRuns);
    const amendment = amendments.find((a) => a.unitName === unit.name && a.state === "pending");
    return {
      ...unit,
      ...status,
      receipts: receipts.filter((r) => r.unitId === unit.id),
      ...(baseRun === undefined ? {} : { baseRun }),
      ...(amendment === undefined ? {} : { amendment }),
    };
  });
  const { rows, gaps } = coverage(spec, units);
  return { plan, budget, units: views, coverage: rows, gaps };
}

export type ExitQuery = {
  readonly changeId: ChangeId;
  readonly phase: {
    readonly id: string;
    readonly kind: PhaseKind;
    readonly checks: readonly string[];
  };
  readonly iteration: number;
};

/** The issues of the core checks a plan phase names; the size limit waiver is the gate's. */
async function planExitIssues(
  deps: UnitsServiceDeps,
  q: ExitQuery,
  state: UnitsState,
): Promise<readonly PlanIssue[]> {
  const { changeId } = q;
  const sized = q.phase.checks.includes("size-limits");
  return planIssues({
    checks: q.phase.checks,
    units: state.units,
    plan: state.plan,
    spec: await deps.spec.of(changeId),
    limits: await deps.limits.of(changeId),
    baseRuns: await baseRunsOf(deps, changeId),
    gateApproved: sized && (await deps.gates.approved(changeId, q.phase.id, q.iteration)),
  });
}

/** Whether each done unit's merge commit is on the change branch; a git failure names itself. */
async function mergesOnBranch(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  state: UnitsState,
  done: readonly Unit[],
): Promise<ReadonlyMap<UnitId, OnBranch>> {
  const out = new Map<UnitId, OnBranch>();
  for (const unit of done) {
    const sha = mergeShaOf(
      unit,
      state.receipts.filter((r) => r.unitId === unit.id),
    );
    if (sha === undefined) continue;
    const ancestor = await deps.workspace.isAncestor(changeId, sha);
    out.set(
      unit.id,
      ancestor.ok ? (ancestor.value ? "yes" : "no") : { failed: ancestor.error.message },
    );
  }
  return out;
}

/** Every unit not dropped is done and each done unit's merge is on the change branch. */
async function buildExitIssues(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  state: UnitsState,
): Promise<readonly PlanIssue[]> {
  if (state.plan === undefined) return [];
  const { fixRounds } = await deps.limits.of(changeId);
  const statuses = await statusesOf(deps, changeId, state, fixRounds);
  const done = state.units.filter((u) => !u.dropped && statuses.get(u.id)?.status === "done");
  return buildIssues(state.units, statuses, await mergesOnBranch(deps, changeId, state, done));
}

/** Exit issues of a phase: the named plan checks for `plan`, unit completion after it. */
export async function exitIssues(
  deps: UnitsServiceDeps,
  q: ExitQuery,
): Promise<readonly PlanIssue[]> {
  const state = await readState(deps, q.changeId);
  if (q.phase.kind === "plan") return planExitIssues(deps, q, state);
  if (q.phase.kind === "specify") return [];
  return buildExitIssues(deps, q.changeId, state);
}
