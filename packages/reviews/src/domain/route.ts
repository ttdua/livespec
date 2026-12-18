import type { UnitId } from "@livespec/contracts";
import type { FindingCategory, Route, Severity } from "./finding.ts";
import type { ReviewSubject } from "./round.ts";

export type UnitFileSet = { unitId: UnitId; files: string[] };

export type RouteInput = {
  category: FindingCategory;
  severity: Severity;
  path?: string;
  subject: ReviewSubject;
  units: readonly UnitFileSet[];
};

const withoutDotSlash = (path: string): string => (path.startsWith("./") ? path.slice(2) : path);

const entryMatches = (entry: string, path: string): boolean =>
  entry === path || (entry.endsWith("/") && path.startsWith(entry));

function unitOfPath(path: string, units: readonly UnitFileSet[]): UnitId | undefined {
  const clean = withoutDotSlash(path);
  return units.find((u) => u.files.some((f) => entryMatches(withoutDotSlash(f), clean)))?.unitId;
}

function defectRoute(input: RouteInput): Route {
  if (input.subject.kind === "unit") return { kind: "reopen-unit", unitId: input.subject.unitId };
  const unitId = input.path === undefined ? undefined : unitOfPath(input.path, input.units);
  return unitId === undefined ? { kind: "fix-here" } : { kind: "reopen-unit", unitId };
}

/** Routing proposal of a finding; never closes it. */
export function route(input: RouteInput): { route: Route; severity: Severity } {
  if (input.category === "decision")
    return { route: { kind: "question" }, severity: input.severity };
  if (input.category === "out-of-scope") {
    return { route: { kind: "follow-up" }, severity: input.severity };
  }
  const severity = input.category === "lowered-standards" ? "critical" : input.severity;
  return { route: defectRoute(input), severity };
}
