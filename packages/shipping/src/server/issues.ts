import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type ForgeErrorCode,
  type ForgeIssue,
  type ForgeIssueSummary,
} from "@livespec/contracts";
import {
  changeLabel,
  closingOf,
  type IssueClosing,
  type LabelledIssue,
} from "../domain/issue-links.ts";
import type { ShippingDeps } from "./deps.ts";
import { isGone } from "./is-gone.ts";
import type { ForgeTarget, ShipChange } from "./ports.ts";

/** The issues of a change; `complete` is false when they are only those known from the store. */
export type ChangeIssues = Readonly<{ issues: readonly IssueClosing[]; complete: boolean }>;

/** Whether the forge can hold an open issue of `change`, whose stored issues are `linked`. */
export const mayHaveIssues = (change: ShipChange, linked: readonly number[]): boolean =>
  linked.length > 0 || change.fromShaping;

/**
 * The open issues of the repository, none when its issues are gone. A first `not-found` is read
 * again, since a forge also answers it for a moment when an access is lost.
 */
async function openOfRepository(
  target: ForgeTarget,
): Async<readonly ForgeIssueSummary[], ForgeErrorCode> {
  const open = await target.forge.listOpenIssues(target.repo);
  if (open.ok || !(await isGone(target, open))) return open;
  const again = await target.forge.listOpenIssues(target.repo);
  return again.ok || again.error.code !== "not-found" ? again : ok([]);
}

/**
 * The numbers of the issues of a change in ascending order: those `linked` in the store, open or
 * not, and for a change created by a Shaping the open ones with its label. A repository whose issues
 * are gone, while the forge still lists its open items, has only the linked ones.
 */
export async function issueNumbersOf(
  target: ForgeTarget,
  change: ShipChange,
  linked: readonly number[],
): Async<readonly number[], ForgeErrorCode> {
  const numbers = new Set(linked);
  if (change.fromShaping) {
    const open = await openOfRepository(target);
    if (!open.ok) return open;
    const label = changeLabel(change.name);
    for (const issue of open.value) if (issue.labels.includes(label)) numbers.add(issue.number);
  }
  return ok([...numbers].toSorted((a, b) => a - b));
}

/** The open issues of a change in ascending order; one that is gone from the forge is left out. */
async function openIssuesOf(
  target: ForgeTarget,
  change: ShipChange,
  linked: readonly number[],
): Async<readonly ForgeIssue[], ForgeErrorCode> {
  const numbers = await issueNumbersOf(target, change, linked);
  if (!numbers.ok) return numbers;
  const issues: ForgeIssue[] = [];
  for (const number of numbers.value) {
    const issue = await target.forge.getIssue(target.repo, number);
    if (issue.ok && issue.value.state === "open") issues.push(issue.value);
    if (!issue.ok && !(await isGone(target, issue))) return issue;
  }
  return ok(issues);
}

/** The open issues linked to a change and whether merging it closes them; never writes. */
export async function issuesOf(
  deps: ShippingDeps,
  changeId: ChangeId,
): Async<ChangeIssues, "change-not-found"> {
  const change = await deps.changes.get(changeId);
  if (change === undefined) {
    return err(domainError("change-not-found", "the change does not exist"));
  }
  const links = await deps.issueLinks.linked(change.projectId);
  const linked = links.get(changeId) ?? [];
  if (!mayHaveIssues(change, linked)) return ok({ issues: [], complete: true });
  const target = await deps.forge.forProject(change.projectId);
  const read = target.ok ? await openIssuesOf(target.value, change, linked) : target;
  if (!read.ok) {
    deps.logger.warn("issues of a change not read", { changeId, code: read.error.code });
  }
  const known: readonly LabelledIssue[] = read.ok
    ? read.value
    : linked.toSorted((a, b) => a - b).map((number) => ({ number, labels: [] }));
  const changes = await deps.changes.ofProject(change.projectId);
  const issues = known.map((issue) => closingOf(issue, changes, links, changeId));
  return ok({ issues, complete: read.ok });
}
