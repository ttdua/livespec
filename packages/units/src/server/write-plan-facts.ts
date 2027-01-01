import { domainError, err, ok, type ChangeId, type Result, type UnitId } from "@livespec/contracts";
import { mergeTags, needsAdvice, type AdvisedBuildMode } from "../domain/classification.ts";
import { checkContracts } from "../domain/contract.ts";
import { refuse, type UnitsRefusal } from "../domain/decision.ts";
import type { ChangeInfo, PlanState } from "../domain/facts.ts";
import { planStateRefusal, writePlanRefusal, type WritePlanFacts } from "../domain/plan.ts";
import type { PlannedUnit, Unit } from "../domain/unit.ts";
import { parsePlannedUnits } from "../validate/validate-plan.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import type { UnitsState } from "./run-command.ts";

export type WritePlanInput = {
  readonly planned: readonly PlannedUnit[];
  readonly f: WritePlanFacts;
};

/** Ids for the planned units, existing ones kept; new ids in plan order (as `decideWritePlan` takes them). */
function assignIds(
  deps: UnitsServiceDeps,
  stored: readonly Unit[],
  planned: readonly PlannedUnit[],
): { byName: ReadonlyMap<string, UnitId>; newIds: readonly UnitId[] } {
  const known = new Map(stored.map((u) => [u.name, u.id]));
  const byName = new Map<string, UnitId>();
  const newIds: UnitId[] = [];
  for (const p of planned) {
    const id = known.get(p.name) ?? deps.ids.next("unit");
    if (!known.has(p.name)) newIds.push(id);
    byName.set(p.name, id);
  }
  return { byName, newIds };
}

/** Asks the advisor, one unit at a time, for every unit without a given or `user` build mode. */
async function adviseBuildModes(
  deps: UnitsServiceDeps,
  change: ChangeInfo,
  changeId: ChangeId,
  stored: readonly Unit[],
  planned: readonly PlannedUnit[],
  ids: ReadonlyMap<string, UnitId>,
  digests: ReadonlyMap<string, string>,
): Promise<ReadonlyMap<string, AdvisedBuildMode>> {
  const storedByName = new Map(stored.map((u) => [u.name, u]));
  const advice = new Map<string, AdvisedBuildMode>();
  const storedCount = stored.filter((u) => !u.dropped).length;
  for (const p of planned) {
    const unitId = ids.get(p.name);
    const digest = digests.get(p.name);
    if (unitId === undefined || digest === undefined) continue;
    const same = { digest, unitCount: planned.length, storedCount };
    if (!needsAdvice(p, storedByName.get(p.name), same)) continue;
    const answer = await deps.advisor.decide({
      projectId: change.projectId,
      changeId,
      unitId,
      difficulty: p.difficulty,
      tags: mergeTags(p.tags ?? [], p.files),
      unitCount: planned.length,
    });
    advice.set(p.name, answer);
  }
  return advice;
}

const invalidPlan = (issues: readonly { path: string; message: string }[]) =>
  refuse("invalid-plan", "the plan is invalid", { issues });

/** Whether the gate of the current phase iteration is approved, as read outside the write. */
async function planStateOf(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  change: ChangeInfo,
): Promise<PlanState> {
  const phase = change.phase;
  if (phase === undefined) return "left-plan";
  const approved = await deps.gates.approved(changeId, phase.id, phase.iteration);
  return approved ? "approved" : "writable";
}

/**
 * Gathers a plan write outside any unit, refusing in spec order: change state, then the shape
 * and contracts of every unit, then a failing change branch read; the advisor runs last.
 */
export async function gatherWritePlan(
  deps: UnitsServiceDeps,
  changeId: ChangeId,
  raw: unknown,
  state: UnitsState,
): Promise<Result<WritePlanInput, UnitsRefusal>> {
  const change = await deps.changes.get(changeId);
  const allowed = writePlanRefusal(state.plan, change);
  if (!allowed.ok) return allowed;
  const open = planStateRefusal(await planStateOf(deps, changeId, allowed.value));
  if (!open.ok) return open;
  const parsed = parsePlannedUnits(raw);
  if (!parsed.ok) return invalidPlan(parsed.error);
  const planned = parsed.value;
  const spec = await deps.spec.of(changeId);
  const issues = checkContracts(
    planned.map((p) => ({ name: p.name, contract: p })),
    { known: spec.known },
  );
  if (issues.length > 0) return invalidPlan(issues);
  const head = await deps.workspace.changeHead(changeId);
  if (!head.ok) return err(domainError("workspace-failed", head.error.message));
  const { byName, newIds } = assignIds(deps, state.units, planned);
  const digests = new Map(planned.map((p) => [p.name, deps.digest(p)]));
  const advisor = await adviseBuildModes(
    deps,
    allowed.value,
    changeId,
    state.units,
    planned,
    byName,
    digests,
  );
  return ok({
    planned,
    f: { changeId, change, spec, advisor, digests, newIds, baseSha: head.value },
  });
}
