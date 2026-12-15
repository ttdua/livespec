import type { ChangeId } from "@livespec/contracts";
import { coverage, latestBaseRun } from "../domain/checks.ts";
import { deriveStatuses } from "../domain/status.ts";
import type { UnitsView, UnitView } from "../domain/unit.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import { baseRunsOf } from "./base-runs.ts";
import { readState } from "./run-command.ts";

/** The plan, every unit with its status, receipts, base run and pending amendment, and coverage. */
export async function listUnits(deps: UnitsServiceDeps, changeId: ChangeId): Promise<UnitsView> {
  const { plan, units, receipts, amendments } = await readState(deps, changeId);
  const { fixRounds: budget } = await deps.limits.of(changeId);
  if (plan === undefined) return { plan, budget, units: [], coverage: [], gaps: [] };
  const reviews = await deps.reviews.ofChange(changeId);
  const baseRuns = await baseRunsOf(deps, changeId);
  const spec = await deps.spec.of(changeId);
  const statuses = deriveStatuses(units, receipts, {
    locked: plan.lock !== undefined,
    budget,
    reviews,
  });
  const views = units.map((unit): UnitView => {
    const status = statuses.get(unit.id);
    if (status === undefined) throw new Error(`no status for unit ${unit.id}`);
    const run = latestBaseRun(unit, plan, baseRuns);
    const amendment = amendments.find((a) => a.unitName === unit.name && a.state === "pending");
    return {
      ...unit,
      ...status,
      receipts: receipts.filter((r) => r.unitId === unit.id),
      ...(run?.result === undefined ? {} : { baseRun: { ...run.result, state: run.state } }),
      ...(amendment === undefined ? {} : { amendment }),
    };
  });
  const { rows, gaps } = coverage(spec, units);
  return { plan, budget, units: views, coverage: rows, gaps };
}
