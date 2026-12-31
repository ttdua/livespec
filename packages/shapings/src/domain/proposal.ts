import { err, isRecord, ok, type ChangeId, type Priority, type Result } from "@livespec/contracts";
import { checkGraph, dependencies, type Dependency } from "./brief-graph.ts";
import { finish, invalidBrief, joinPath, priorityOf, text, unknownFields } from "./issues.ts";
import { baseNameProblem } from "./names.ts";
import type { Brief, InvalidBrief, ProposedChange, ShapingIssue } from "./shaping.ts";

export { approvalOrder } from "./approval.ts";

/** The editable fields of one proposed change, in brief order. */
export type ProposalEdit = Readonly<{
  base: string;
  priority: Priority;
  dependsOn: ProposedChange["dependsOn"];
}>;

/** A proposal entry as the user submits it: the edits plus the final name shown for the change. */
export type ReviewedChange = ProposalEdit & Readonly<{ name: string }>;

export type ProposalComment = Readonly<{ target: string; label: string; text: string }>;

/** The comment target of a proposed change: `proposed/<base name in the submitted brief>`. */
export const proposedTarget = (base: string): string => `proposed/${base}`;

const REVIEWED_KEYS = ["base", "name", "priority", "dependsOn"];

function reviewedChange(raw: unknown, path: string, issues: ShapingIssue[]): ReviewedChange {
  if (!isRecord(raw)) {
    issues.push({ path, message: "must be an object" });
    return { base: "", name: "", priority: "normal", dependsOn: [] };
  }
  unknownFields(raw, REVIEWED_KEYS, path, issues);
  const problem = baseNameProblem(raw.base);
  if (problem !== undefined) issues.push({ path: joinPath(path, "base"), message: problem });
  if (raw.dependsOn === undefined) {
    issues.push({ path: joinPath(path, "dependsOn"), message: "is required" });
  }
  return {
    base: typeof raw.base === "string" ? raw.base : "",
    name: text(raw.name, joinPath(path, "name"), issues),
    priority: priorityOf(raw.priority, joinPath(path, "priority"), issues),
    dependsOn: dependencies(raw.dependsOn, joinPath(path, "dependsOn"), issues),
  };
}

/**
 * The brief with the proposal applied, and the final names in brief order.
 * `undefined` is refused only when the brief proposes changes; a brief of amendments needs none.
 */
export function applyProposal(
  brief: Brief,
  raw: unknown,
): Result<{ brief: Brief; names: readonly string[] }, InvalidBrief> {
  if (raw === undefined) {
    return brief.changes.length === 0
      ? ok({ brief, names: [] })
      : err(
          invalidBrief([
            { path: "changes", message: "is required when the brief proposes changes" },
          ]),
        );
  }
  if (!Array.isArray(raw))
    return err(invalidBrief([{ path: "changes", message: "must be a list" }]));
  const issues: ShapingIssue[] = [];
  const reviewed = raw.map((r, i) => reviewedChange(r, `changes.${i}`, issues));
  if (issues.length > 0) return err(invalidBrief(issues));
  const edited = editBrief(brief, reviewed);
  if (!edited.ok) return err(edited.error);
  return ok({ brief: edited.value, names: reviewed.map((c) => c.name) });
}

/**
 * The brief with the edits applied to its proposed changes, in brief order.
 * Refuses a count other than the brief's, a dependency on an existing change the brief does not
 * name, and whatever breaks the brief's rules on base names and dependencies.
 */
export function editBrief(
  brief: Brief,
  edits: readonly ProposalEdit[],
): Result<Brief, InvalidBrief> {
  if (edits.length !== brief.changes.length) {
    return err(
      invalidBrief([{ path: "changes", message: `must hold ${brief.changes.length} entries` }]),
    );
  }
  const issues: ShapingIssue[] = [];
  const named = new Set<ChangeId>([
    ...brief.changes.flatMap((c) => c.dependsOn.flatMap((d) => ("change" in d ? [d.change] : []))),
    ...brief.amendments.map((a) => a.changeId),
  ]);
  edits.forEach((edit, i) => {
    edit.dependsOn.forEach((d, j) => {
      if ("change" in d && !named.has(d.change)) {
        issues.push({
          path: `changes.${i}.dependsOn.${j}`,
          message: "must name a proposed change or a change the brief already names",
        });
      }
    });
  });
  const changes = brief.changes.flatMap((c, i) => {
    const edit = edits[i];
    if (edit === undefined) return [];
    return [{ ...c, base: edit.base, priority: edit.priority, dependsOn: edit.dependsOn }];
  });
  checkGraph(changes, issues);
  return finish(issues, { ...brief, changes }, invalidBrief);
}

const dependencyKey = (d: Dependency): string =>
  "change" in d ? `change:${d.change}` : `proposed:${d.proposed}`;

function sameDependencies(a: readonly Dependency[], b: readonly Dependency[]): boolean {
  const left = new Set(a.map(dependencyKey));
  const right = new Set(b.map(dependencyKey));
  return left.size === right.size && [...left].every((k) => right.has(k));
}

function dependencyNames(
  deps: readonly Dependency[],
  edits: readonly ProposalEdit[],
  nameOf: (id: ChangeId) => string,
): string[] {
  return deps.flatMap((d) => {
    if ("change" in d) return [nameOf(d.change)];
    const target = edits[d.proposed];
    return target === undefined ? [] : [target.base];
  });
}

/**
 * One comment per edited field of each proposed change, labelled with the base name in the
 * submitted brief. Unedited fields give none. A dependency on a proposed change is named by the
 * base name entered for it, not by the name it will get.
 */
export function proposalComments(
  brief: Brief,
  edits: readonly ProposalEdit[],
  nameOf: (id: ChangeId) => string,
): readonly ProposalComment[] {
  return brief.changes.flatMap((change, i) => {
    const edit = edits[i];
    if (edit === undefined) return [];
    const target = proposedTarget(change.base);
    const lines: string[] = [];
    if (edit.base !== change.base) lines.push(`Name: ${edit.base}`);
    if (edit.priority !== change.priority) lines.push(`Priority: ${edit.priority}`);
    if (!sameDependencies(change.dependsOn, edit.dependsOn)) {
      const names = dependencyNames(edit.dependsOn, edits, nameOf);
      lines.push(`Depends on: ${names.length === 0 ? "nothing" : names.join(", ")}`);
    }
    return lines.map((line) => ({ target, label: change.base, text: line }));
  });
}
