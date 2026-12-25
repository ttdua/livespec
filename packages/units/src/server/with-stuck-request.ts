import type { UnitsDecision } from "../domain/decision.ts";
import { stuckKey } from "../domain/stuck.ts";
import type { Unit } from "../domain/unit.ts";
import type { UnitRequestOpener } from "./ports.ts";

/**
 * Opens the Stuck request a decision asks for and returns the decision with the request id on the
 * unit; any other decision is returned unchanged. Rejects when the request cannot be opened.
 */
export async function withStuckRequest(
  open: UnitRequestOpener,
  units: readonly Unit[],
  d: UnitsDecision,
): Promise<UnitsDecision> {
  const { stuck, plan } = d;
  if (!stuck) return d;
  const isStuck = (u: Unit) => u.id === stuck.unitId;
  const unit = d.units.find(isStuck) ?? units.find(isStuck);
  if (!plan || !unit) throw new Error(`stuck unit ${stuck.unitId} has no plan or unit to store`);
  const requestId = await open.raiseStuck({
    projectId: plan.projectId,
    changeId: unit.changeId,
    unitId: unit.id,
    unitName: unit.name,
    rounds: stuck.rounds,
    key: stuckKey(unit.id, plan.version),
    planVersion: plan.version,
  });
  const others = d.units.filter((u) => u.id !== unit.id);
  return { ...d, units: [...others, { ...unit, stuckRequestId: requestId }] };
}
