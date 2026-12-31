import { isRecord, parseId } from "@livespec/contracts";
import { joinPath } from "./issues.ts";
import type { ProposedChange, ShapingIssue } from "./shaping.ts";

export type Dependency = ProposedChange["dependsOn"][number];

/** A dependency on a proposed change by index or an existing change by id; reports and returns undefined otherwise. */
function dependency(raw: unknown, path: string, issues: ShapingIssue[]): Dependency | undefined {
  if (isRecord(raw) && typeof raw.proposed === "number" && Number.isInteger(raw.proposed)) {
    return { proposed: raw.proposed };
  }
  if (isRecord(raw) && typeof raw.change === "string") {
    const parsed = parseId("change", raw.change);
    if (parsed.ok) return { change: parsed.value };
  }
  issues.push({ path, message: "must name a proposed change by index or an existing change id" });
  return undefined;
}

/** A list of dependencies; unreadable entries are reported and skipped. */
export function dependencies(raw: unknown, path: string, issues: ShapingIssue[]): Dependency[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    issues.push({ path, message: "must be a list" });
    return [];
  }
  const out: Dependency[] = [];
  raw.forEach((d, i) => {
    const dep = dependency(d, joinPath(path, i), issues);
    if (dep) out.push(dep);
  });
  return out;
}

/** Indexes of proposed changes that sit on a dependency cycle. */
export function cyclic(changes: readonly ProposedChange[]): ReadonlySet<number> {
  const edges = changes.map((c) =>
    c.dependsOn.flatMap((d) =>
      "proposed" in d && d.proposed >= 0 && d.proposed < changes.length ? [d.proposed] : [],
    ),
  );
  const onCycle = new Set<number>();
  const reaches = (from: number, target: number, seen: Set<number>): boolean => {
    for (const next of edges[from] ?? []) {
      if (next === target) return true;
      if (seen.has(next)) continue;
      seen.add(next);
      if (reaches(next, target, seen)) return true;
    }
    return false;
  };
  changes.forEach((_, i) => {
    if (reaches(i, i, new Set())) onCycle.add(i);
  });
  return onCycle;
}

/** Duplicate base names, dependencies on no proposed change, and cycles among proposed changes. */
export function checkGraph(changes: readonly ProposedChange[], issues: ShapingIssue[]): void {
  const seen = new Map<string, number>();
  changes.forEach((c, i) => {
    const first = seen.get(c.base);
    if (first !== undefined && c.base !== "") {
      issues.push({ path: `changes.${i}.base`, message: `duplicates changes.${first}.base` });
    } else seen.set(c.base, i);
    c.dependsOn.forEach((d, j) => {
      if ("proposed" in d && (d.proposed < 0 || d.proposed >= changes.length)) {
        issues.push({ path: `changes.${i}.dependsOn.${j}`, message: "names no proposed change" });
      }
    });
  });
  for (const i of cyclic(changes)) {
    issues.push({
      path: `changes.${i}.dependsOn`,
      message: "proposed dependencies must not form a cycle",
    });
  }
}
