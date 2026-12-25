import type { ChangeId } from "@livespec/contracts";

const LABEL_PREFIX = "livespec:";

/** The label an issue of the change named `changeName` carries. */
export const changeLabel = (changeName: string): string => `${LABEL_PREFIX}${changeName}`;

/** Whether merging a change closes an issue, else the names of the open changes that keep it open. */
export type IssueClosing = Readonly<{
  number: number;
  closes: boolean;
  keptOpenBy: readonly string[];
}>;

/** What the links of an issue need to know about a change. */
export type LinkableChange = Readonly<{
  id: ChangeId;
  name: string;
  stage: "not-started" | "started" | "merged" | "abandoned";
}>;

export type LabelledIssue = Readonly<{ number: number; labels: readonly string[] }>;

/** The issue numbers linked to each change in the store. */
export type IssueNumbers = ReadonlyMap<ChangeId, readonly number[]>;

/** The changes linked to `issue` by the store or by a label that names one of them exactly. */
export function linkedChanges<C extends LinkableChange>(
  issue: LabelledIssue,
  changes: readonly C[],
  links: IssueNumbers,
): readonly C[] {
  return changes.filter(
    (c) =>
      links.get(c.id)?.includes(issue.number) === true ||
      issue.labels.includes(changeLabel(c.name)),
  );
}

/** Whether `issue` closes with the merge of `merged`: no other change linked to it is still open. */
export function closingOf(
  issue: LabelledIssue,
  changes: readonly LinkableChange[],
  links: IssueNumbers,
  merged: ChangeId,
): IssueClosing {
  const keptOpenBy = linkedChanges(issue, changes, links)
    .filter((c) => c.id !== merged && (c.stage === "not-started" || c.stage === "started"))
    .map((c) => c.name);
  return { number: issue.number, closes: keptOpenBy.length === 0, keptOpenBy };
}
