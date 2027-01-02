import { ok } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ChangePlans, PlannedUnitArg, PlanWritten } from "@livespec/mcp";
import { formatReference } from "@livespec/references";
import type { PlanWrite } from "@livespec/units";
import { UnitsToken } from "../tokens.ts";
import { unitPlanReference } from "./draft-references.ts";

const contractOf = ({ covers, scenarios, ...unit }: PlannedUnitArg) => ({
  ...unit,
  covers,
  scenarios: scenarios.map(({ requirement, name }) => ({ requirementId: requirement, name })),
});

type Run = PlanWritten["units"][number]["baseRun"];

function runOf(runs: PlanWrite["runs"], name: string): Run {
  const run = runs.find((r) => r.unit === name);
  if (run === undefined) return { state: "not-started" };
  const { unit: _unit, ...state } = run;
  return state;
}

function writtenOf({ view, runs, reportFollows }: PlanWrite): PlanWritten {
  const { plan, units, gaps } = view;
  if (plan === undefined) throw new Error("a written plan is not stored");
  return {
    units: units
      .filter((unit) => !unit.dropped)
      .map(({ name, classification: { tags, buildMode, buildModeBy } }) => ({
        name,
        tags,
        buildMode,
        proposedBy: buildModeBy,
        baseRun: runOf(runs, name),
      })),
    gaps: gaps.map(({ requirement, scenario }) => ({ requirement, scenario })),
    messageFollows: reportFollows,
    reference: formatReference(unitPlanReference(plan.changeId, plan.revision)),
  };
}

/** Writes of the plan through the units service, resolved at each call. */
export function changePlansOf(r: Resolver): ChangePlans {
  return {
    write: async (by, units) => {
      const written = await r.resolve(UnitsToken).writePlan(by.changeId, units.map(contractOf), {
        actor: "agent",
        sessionId: by.sessionId,
      });
      return written.ok ? ok(writtenOf(written.value)) : written;
    },
  };
}
