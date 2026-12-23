import { ok, type Result } from "@livespec/contracts";
import { cancelled, type UnitsRefusal } from "../domain/decision.ts";
import { checkFinish, type FinishResults, type UnitState } from "../domain/evidence.ts";
import type { Receipt, Unit, UnitPlan, VerifyResult } from "../domain/unit.ts";
import type { UnitsServiceDeps } from "./deps.ts";

/** What a finish needs after its pre-decide: the unit state and the sha its start ran at. */
export type FinishPlan = {
  readonly state: UnitState;
  readonly plan: UnitPlan;
  readonly unit: Unit;
  readonly startSha: string;
};

type Effect<T> = Promise<Result<T, UnitsRefusal>>;
type MergeResult = NonNullable<Receipt["merge"]>;

/** Reads both worktrees and the unit's commits, then applies the finish checks. */
async function checkWorktrees(
  deps: UnitsServiceDeps,
  p: FinishPlan,
): Effect<{ head: string; commits: readonly string[] }> {
  const { changeId, name } = p.unit;
  const unitStatus = await deps.workspace.status(changeId, name);
  if (!unitStatus.ok) return unitStatus;
  const changeStatus = await deps.workspace.status(changeId);
  if (!changeStatus.ok) return changeStatus;
  const commits = await deps.workspace.commits(changeId, name, p.startSha);
  if (!commits.ok) return commits;
  const head = unitStatus.value.head;
  const checked = checkFinish({
    ...p.state,
    unitClean: unitStatus.value.clean,
    changeClean: changeStatus.value.clean,
    head,
    commits: commits.value,
  });
  return checked.ok ? ok({ head, commits: checked.value.commits }) : checked;
}

/** Merges the unit, or records its head when a merge whose receipt was lost already landed. */
async function mergeUnit(deps: UnitsServiceDeps, unit: Unit, head: string): Effect<MergeResult> {
  const landed = await deps.workspace.isAncestor(unit.changeId, head);
  if (!landed.ok) return landed;
  if (landed.value) return ok({ sha: head, skipped: true });
  return deps.workspace.merge(unit.changeId, unit.name);
}

const runVerify = (
  deps: UnitsServiceDeps,
  p: FinishPlan,
  target: { kind: "unit"; unit: string } | { kind: "change" },
  signal: AbortSignal | undefined,
): Promise<VerifyResult> =>
  deps.verify.run({
    projectId: p.plan.projectId,
    changeId: p.unit.changeId,
    target,
    command: p.unit.contract.verify,
    ...(signal === undefined ? {} : { signal }),
  });

/**
 * The finish effects, run once outside any unit: worktree checks, the unit run and, when green,
 * the merge and the change run. A refusal here records nothing and counts no round; an abort seen
 * before the merge is refused with `cancelled`.
 */
export async function finishEffects(
  deps: UnitsServiceDeps,
  p: FinishPlan,
  signal: AbortSignal | undefined,
): Effect<FinishResults> {
  const checked = await checkWorktrees(deps, p);
  if (!checked.ok) return checked;
  const { head, commits } = checked.value;
  const unitRun = await runVerify(deps, p, { kind: "unit", unit: p.unit.name }, signal);
  if (unitRun.outcome !== "green") return ok({ head, commits, unitRun });
  if (signal?.aborted === true) return { ok: false, error: cancelled() };
  const merge = await mergeUnit(deps, p.unit, head);
  if (!merge.ok) return merge;
  if (!("sha" in merge.value)) return ok({ head, commits, unitRun, merge: merge.value });
  const changeRun = await runVerify(deps, p, { kind: "change" }, signal);
  return ok({ head, commits, unitRun, merge: merge.value, changeRun });
}
