import { isOneOf, PRIORITIES, type ChangeId } from "@livespec/contracts";
import type { Brief } from "@livespec/shapings";
import { proposalComments, type ProposalEdit } from "@livespec/shapings/proposal";
import * as v from "valibot";
import type { ShownContent } from "#lib/features/requests/domain.ts";
import { proposalEditsSchema } from "../schemas/proposal.schema.ts";
import { editIssues } from "./edit-issues.ts";

export type Dependency = ProposalEdit["dependsOn"][number];

export const dependencyKey = (dependency: Dependency): string =>
  "change" in dependency ? dependency.change : `proposed-${dependency.proposed}`;

/** The values the brief proposes, as edits. */
export const ownEdits = (brief: Brief): readonly ProposalEdit[] =>
  brief.changes.map(({ base, priority, dependsOn }) => ({ base, priority, dependsOn }));

/** What change `index` may depend on: the other proposed ones and the changes the brief names. */
export function offeredDependencies(brief: Brief, index: number): readonly Dependency[] {
  const existing = new Set<ChangeId>([
    ...brief.changes.flatMap((c) => c.dependsOn.flatMap((d) => ("change" in d ? [d.change] : []))),
    ...brief.amendments.map(({ changeId }) => changeId),
  ]);
  return [
    ...brief.changes.flatMap((_, proposed) => (proposed === index ? [] : [{ proposed }])),
    ...[...existing].map((change) => ({ change })),
  ];
}

/** The stored edits of a draft, or the brief's own values when they do not fit the brief. */
export function fittingEdits(brief: Brief, stored: unknown): readonly ProposalEdit[] {
  const read = v.safeParse(proposalEditsSchema, stored);
  if (!read.success || read.output.length !== brief.changes.length) return ownEdits(brief);
  const fits = read.output.every((edit, index) => {
    const offered = new Set(offeredDependencies(brief, index).map(dependencyKey));
    return edit.dependsOn.every((dependency) => offered.has(dependencyKey(dependency)));
  });
  return fits ? read.output : ownEdits(brief);
}

/** What the review says about an approval, at the submit and at the brief. */
export const APPROVAL_COPY = {
  invalid: "Correct the proposed changes before approving.",
  reading: "Reading the final names…",
  unread: "The final names could not be read.",
  noChange: "No change receives your notes. They stay on this review.",
} as const;

type Reviewed = Readonly<{
  brief: Brief;
  edits: readonly ProposalEdit[];
  /** The final names of these edits in brief order; `undefined` while they are not known. */
  names: readonly string[] | undefined;
  namesFailed: boolean;
  nameOf: (id: ChangeId) => string;
}>;

type Report = Pick<Extract<ShownContent, { state: "shown" }>, "approval" | "changesComments">;

function approvalOf({ brief, edits, names, namesFailed }: Reviewed, invalid: boolean) {
  if (brief.changes.length === 0) {
    return brief.noChangeReason === undefined ? {} : { hint: APPROVAL_COPY.noChange };
  }
  if (invalid) return { blocked: APPROVAL_COPY.invalid };
  if (names === undefined)
    return { blocked: namesFailed ? APPROVAL_COPY.unread : APPROVAL_COPY.reading };
  return { proposal: JSON.stringify(edits.map((edit, i) => ({ ...edit, name: names[i] }))) };
}

/**
 * `edits` with each value that has an issue put back to the brief's, again until none has one: a
 * value put back can clash with a valid edit.
 */
function withoutIssues(brief: Brief, edits: readonly ProposalEdit[]): readonly ProposalEdit[] {
  const issues = editIssues(brief, edits);
  if (issues.size === 0) return edits;
  const own = ownEdits(brief);
  const reverted = edits.map((edit, i) => ({
    base: issues.get(i)?.name === undefined ? edit.base : (own[i]?.base ?? edit.base),
    priority: edit.priority,
    dependsOn:
      issues.get(i)?.dependsOn === undefined
        ? edit.dependsOn
        : (own[i]?.dependsOn ?? edit.dependsOn),
  }));
  return withoutIssues(brief, reverted);
}

/**
 * What an answer takes from the edits: the proposal of an approval, or why it cannot be given, and
 * the comments of Request changes, which leave out every invalid value.
 */
export function reportOf(reviewed: Reviewed): Report {
  const { brief, edits, nameOf } = reviewed;
  return {
    approval: approvalOf(reviewed, editIssues(brief, edits).size > 0),
    changesComments: proposalComments(brief, withoutIssues(brief, edits), nameOf),
  };
}

const withEdit = (
  edits: readonly ProposalEdit[],
  index: number,
  change: Partial<ProposalEdit>,
): readonly ProposalEdit[] => edits.map((edit, i) => (i === index ? { ...edit, ...change } : edit));

export const withName = (edits: readonly ProposalEdit[], index: number, base: string) =>
  withEdit(edits, index, { base });

/** `edits` unchanged for a text that is no priority. */
export const withPriority = (edits: readonly ProposalEdit[], index: number, priority: string) =>
  isOneOf(PRIORITIES, priority) ? withEdit(edits, index, { priority }) : edits;

export function withDependency(
  edits: readonly ProposalEdit[],
  index: number,
  dependency: Dependency,
  on: boolean,
): readonly ProposalEdit[] {
  const key = dependencyKey(dependency);
  const others = (edits[index]?.dependsOn ?? []).filter((d) => dependencyKey(d) !== key);
  return withEdit(edits, index, { dependsOn: on ? [...others, dependency] : others });
}

/** Changes exactly when other final names may result, or a refusal says the old ones are wrong. */
export const namesKey = (edits: readonly ProposalEdit[], refusals: number): string =>
  JSON.stringify([
    refusals,
    edits.map(({ base, dependsOn }) => [base, dependsOn.map(dependencyKey).toSorted()]),
  ]);

/** The names read with the content, while they still are those of `edits`. */
export function seededNames({
  brief,
  edits,
  seed,
  refusals,
}: Readonly<{
  brief: Brief;
  edits: readonly ProposalEdit[];
  seed: readonly string[];
  refusals: number;
}>): readonly string[] | undefined {
  const unchanged = namesKey(edits, refusals) === namesKey(ownEdits(brief), 0);
  return unchanged && seed.length === brief.changes.length ? seed : undefined;
}
