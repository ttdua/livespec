import type { UnitId } from "@livespec/contracts";
import { checkContracts } from "./contract.ts";
import type { BaseRunFact, SpecFacts } from "./facts.ts";
import { inferTags } from "./tags.ts";
import type { CoverageRow, PlanIssue, Unit, UnitPlan, UnitStatusView } from "./unit.ts";

export type PlanLimitFacts = {
  readonly fixRounds: number;
  readonly maxUnits: number;
  readonly maxCapabilities: number;
};

const active = (units: readonly Unit[]) => units.filter((u) => !u.dropped);

const issue = (code: PlanIssue["code"], message: string, subject?: string): PlanIssue => ({
  source: "units",
  code,
  message,
  ...(subject === undefined ? {} : { subject }),
});

/** Requirement × scenario rows of the delta with the units covering each, and the uncovered rows. */
export function coverage(
  spec: SpecFacts,
  units: readonly Unit[],
): { rows: readonly CoverageRow[]; gaps: readonly CoverageRow[] } {
  const live = active(units);
  const rows = spec.delta.flatMap((req) =>
    req.scenarios.map((scenario): CoverageRow => ({
      requirementId: req.requirementId,
      requirement: req.name,
      scenario,
      unitIds: live
        .filter((u) =>
          u.contract.scenarios.some(
            (s) => s.requirementId === req.requirementId && s.name === scenario,
          ),
        )
        .map((u) => u.id),
    })),
  );
  return { rows, gaps: rows.filter((r) => r.unitIds.length === 0) };
}

function formatIssues(units: readonly Unit[], spec: SpecFacts): PlanIssue[] {
  const live = active(units);
  if (live.length === 0) return [issue("no-units", "the plan has no unit")];
  return checkContracts(
    live.map((u) => ({ name: u.name, contract: u.contract })),
    { known: spec.known },
  ).map((i) => {
    const at = Number(i.path.split(".")[0]);
    return issue("invalid-unit", `${i.path}: ${i.message}`, live[at]?.id);
  });
}

function classificationIssues(units: readonly Unit[]): PlanIssue[] {
  return active(units).flatMap((u) => {
    const missingTag = inferTags(u.contract.files).some((t) => !u.classification.tags.includes(t));
    return missingTag
      ? [issue("unclassified", `unit ${u.name} lacks its inferred tags`, u.id)]
      : [];
  });
}

/** What a base run is matched by: the unit name and its current command. */
export type BaseRunTarget = {
  readonly name: string;
  readonly contract: { readonly verify: string };
};

/** The latest base run of `unit` on the plan's base sha with the unit's current command. */
export function latestBaseRun(
  unit: BaseRunTarget,
  plan: UnitPlan | undefined,
  runs: readonly BaseRunFact[],
): BaseRunFact | undefined {
  return runs
    .filter(
      (r) =>
        r.unit === unit.name && r.baseSha === plan?.baseSha && r.command === unit.contract.verify,
    )
    .at(-1);
}

function baseIssue(unit: Unit, plan: UnitPlan | undefined, runs: readonly BaseRunFact[]) {
  const run = latestBaseRun(unit, plan, runs);
  if (!run || (run.state === "finished" && !run.result)) {
    return issue("base-run-missing", `no base run for ${unit.name}`, unit.id);
  }
  if (run.state === "running") {
    return issue("base-run-pending", `base run of ${unit.name} is still running`, unit.id);
  }
  const outcome = run.result?.outcome;
  if (outcome === "green") {
    return issue("green-on-base", `${unit.name} already passes on the base`, unit.id);
  }
  if (outcome === "cannot-run") {
    return issue("base-run-cannot-run", `base run of ${unit.name} could not run`, unit.id);
  }
  return undefined;
}

/** The size limits the plan exceeds; a change without a spec delta has none. */
export function sizeIssues(
  units: readonly Unit[],
  spec: SpecFacts,
  limits: PlanLimitFacts,
): PlanIssue[] {
  if (!spec.hasDelta) return [];
  const out: PlanIssue[] = [];
  const count = active(units).length;
  if (count > limits.maxUnits) {
    out.push(issue("too-many-units", `${count} units exceed the limit of ${limits.maxUnits}`));
  }
  if (spec.capabilities > limits.maxCapabilities) {
    out.push(
      issue(
        "too-many-capabilities",
        `${spec.capabilities} capabilities exceed the limit of ${limits.maxCapabilities}`,
      ),
    );
  }
  return out;
}

export type PlanIssueFacts = {
  readonly checks: readonly string[];
  readonly units: readonly Unit[];
  readonly spec: SpecFacts;
  readonly limits: PlanLimitFacts;
  readonly baseRuns: readonly BaseRunFact[];
  readonly gateApproved: boolean;
  readonly plan: UnitPlan | undefined;
};

/**
 * Issues of the core checks the phase names, and only those; none once the gate is approved,
 * because the approval checked the plan and closed it.
 */
export function planIssues(f: PlanIssueFacts): readonly PlanIssue[] {
  if (f.gateApproved) return [];
  const named = new Set(f.checks);
  return [
    ...(named.has("units-format") ? formatIssues(f.units, f.spec) : []),
    ...(named.has("coverage")
      ? coverage(f.spec, f.units).gaps.map((g) =>
          issue(
            "coverage-gap",
            `requirement "${g.requirement}" scenario "${g.scenario}" is not covered by any unit`,
          ),
        )
      : []),
    ...(named.has("unit-classification") ? classificationIssues(f.units) : []),
    ...(named.has("verify-red-on-base")
      ? active(f.units).flatMap((u) => baseIssue(u, f.plan, f.baseRuns) ?? [])
      : []),
    ...(named.has("size-limits") ? sizeIssues(f.units, f.spec, f.limits) : []),
  ];
}

export type OnBranch = "yes" | "no" | { readonly failed: string };

/** Build, review and ship exit: every unit done and every done unit's merge on the branch. */
export function buildIssues(
  units: readonly Unit[],
  statuses: ReadonlyMap<UnitId, UnitStatusView>,
  onBranch: ReadonlyMap<UnitId, OnBranch>,
): readonly PlanIssue[] {
  return active(units).flatMap((u) => {
    const status = statuses.get(u.id)?.status;
    if (status !== "done") {
      return [issue("unit-not-done", `unit ${u.name} is ${status ?? "unknown"}`, u.id)];
    }
    const where = onBranch.get(u.id) ?? "no";
    if (where === "yes") return [];
    const why = where === "no" ? "its merge is not on the change branch" : where.failed;
    return [issue("unit-not-merged", `unit ${u.name}: ${why}`, u.id)];
  });
}
