import type { Unit, UnitsView } from "@livespec/units";
import { plainText } from "#lib/features/references/domain.ts";
import type { RequirementCoverage } from "./types.ts";

/** The coverage rows grouped by requirement, and how many scenarios no unit covers. */
export function coverageView(
  rows: UnitsView["coverage"],
  units: readonly Pick<Unit, "id" | "name">[],
): Readonly<{ coverage: readonly RequirementCoverage[]; gaps: number }> {
  const unitNames = new Map<string, string>(units.map(({ id, name }) => [id, name]));
  const coverage = [...Map.groupBy(rows, (row) => row.requirementId).values()].map((group) => ({
    requirement: plainText(group[0]?.requirement ?? ""),
    scenarios: group.map(({ scenario, unitIds }) => ({
      name: plainText(scenario),
      units: unitIds.flatMap((id) => unitNames.get(id) ?? []),
    })),
  }));
  return { coverage, gaps: rows.filter(({ unitIds }) => unitIds.length === 0).length };
}
