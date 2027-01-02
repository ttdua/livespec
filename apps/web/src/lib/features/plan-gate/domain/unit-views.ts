import type { UnitView } from "@livespec/units";
import { inferTags } from "@livespec/units/edits";
import { plainText } from "#lib/features/references/domain.ts";
import type { PlanUnitView, RunView } from "./types.ts";

export const unitTarget = (unitId: string): string => `unit/${unitId}`;

const UNKNOWN_REQUIREMENT = "Unknown requirement";

function runView(run: UnitView["baseRun"]): RunView {
  if (run.state !== "finished") return { state: run.state, output: "" };
  const { outcome, reason, outputTail } = run.result;
  return { state: outcome, ...(reason === undefined ? {} : { reason }), output: outputTail };
}

/** The covered requirements by name, each with the covered scenarios. */
function coveredBy(
  { covers, scenarios }: UnitView["contract"],
  names: ReadonlyMap<string, string>,
): PlanUnitView["covered"] {
  return covers.map((id) => ({
    requirement: plainText(names.get(id) ?? UNKNOWN_REQUIREMENT),
    scenarios: scenarios
      .filter((scenario) => scenario.requirementId === id)
      .map((scenario) => plainText(scenario.name)),
  }));
}

function unitView(unit: UnitView, names: ReadonlyMap<string, string>): PlanUnitView {
  const { contract, classification } = unit;
  return {
    id: unit.id,
    name: unit.name,
    target: unitTarget(unit.id),
    covers: contract.scenarios.length,
    after: contract.depends,
    files: contract.files,
    verify: contract.verify,
    covered: coveredBy(contract, names),
    difficulty: classification.difficulty,
    tags: classification.tags,
    inferred: inferTags(contract.files),
    buildMode: classification.buildMode,
    proposedBy: classification.buildModeBy,
    run: runView(unit.baseRun),
  };
}

/** The units not dropped, in plan order. `names` holds the name of each requirement by id. */
export const unitViews = (
  units: readonly UnitView[],
  names: ReadonlyMap<string, string>,
): readonly PlanUnitView[] =>
  units
    .filter((unit) => !unit.dropped)
    .toSorted((a, b) => a.position - b.position)
    .map((unit) => unitView(unit, names));
