import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import { planIssues, type PlanIssueFacts } from "./checks.ts";
import { editLines, type ClassificationEdit } from "./edits.ts";
import { inferTags } from "./tags.ts";
import type { ContractIssue, PlanIssue, Unit } from "./unit.ts";

export type PlanGateIssues = {
  /** Issues that stop the gate from being requested and approved. */
  readonly failing: readonly PlanIssue[];
  /** Exceeded size limits, which an approval accepts. */
  readonly waivable: readonly PlanIssue[];
};

const isWaivable = ({ code }: PlanIssue): boolean =>
  code === "too-many-units" || code === "too-many-capabilities";

/**
 * What stands between the plan and its gate, as it is before any approval: `no-plan` without a
 * stored plan, else every issue of the checks the phase names.
 */
export function planGateIssues(f: Omit<PlanIssueFacts, "gateApproved">): PlanGateIssues {
  if (f.plan === undefined) {
    return {
      failing: [{ source: "units", code: "no-plan", message: "no plan is stored" }],
      waivable: [],
    };
  }
  const issues = planIssues({ ...f, gateApproved: false });
  return {
    failing: issues.filter((i) => !isWaivable(i)),
    waivable: issues.filter(isWaivable),
  };
}

/** The units the edits change, and one line per changed field naming its unit. */
export type EditedUnits = {
  readonly units: readonly Unit[];
  readonly lines: readonly string[];
};

function editIssues(
  unit: Unit | undefined,
  edit: ClassificationEdit,
  at: number,
): readonly ContractIssue[] {
  if (unit === undefined) {
    return [{ path: `${at}.unit`, message: `no unit "${edit.unit}" in the plan` }];
  }
  const missing = inferTags(unit.contract.files).filter((tag) => !edit.tags.includes(tag));
  return missing.length === 0
    ? []
    : [
        {
          path: `${at}.tags`,
          message: `unit ${unit.name} needs the tags its files infer: ${missing.join(", ")}`,
        },
      ];
}

function edited(unit: Unit, edit: ClassificationEdit): Unit {
  const { buildMode, buildModeBy } = unit.classification;
  return {
    ...unit,
    classification: {
      difficulty: edit.difficulty,
      tags: edit.tags,
      buildMode: edit.buildMode,
      buildModeBy: edit.buildMode === buildMode ? buildModeBy : "user",
    },
  };
}

/**
 * The edits of an approval applied to the units not dropped. Refuses with `invalid-edits` an edit
 * of no such unit or one that leaves out a tag inferred from the unit's files.
 */
export function decideEdits(
  units: readonly Unit[],
  edits: readonly ClassificationEdit[],
): Result<EditedUnits, DomainError<"invalid-edits">> {
  const live = new Map<string, Unit>(units.filter((u) => !u.dropped).map((u) => [u.id, u]));
  const issues = edits.flatMap((edit, i) => editIssues(live.get(edit.unit), edit, i));
  if (issues.length > 0) {
    const message = issues.map((i) => i.message).join("; ");
    return err(domainError("invalid-edits", message, { issues }));
  }
  const changed = edits.flatMap((edit) => {
    const unit = live.get(edit.unit);
    if (unit === undefined) return [];
    const lines = editLines(unit, edit).map((line) => `${unit.name}: ${line}`);
    return lines.length === 0 ? [] : [{ unit: edited(unit, edit), lines }];
  });
  return ok({ units: changed.map((c) => c.unit), lines: changed.flatMap((c) => c.lines) });
}
