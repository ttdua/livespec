import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainError,
  type PullRequest,
  type Result,
} from "@livespec/contracts";
import { mergeUnseen } from "../domain/problems.ts";
import { shippedPull } from "../domain/pull-state.ts";
import type { ShippedPull, Shipment } from "../domain/shipment.ts";
import { approvalLeft, approvalUsed, unrecorded, type readPull } from "../domain/transitions.ts";
import type { ShippingDeps } from "./deps.ts";

/**
 * A pull request read from the forge; a merged one has its merge commit and the head that commit
 * holds. `isMergeUnseen`: the clone does not know the merge commit, so its head is not known.
 * `approvalLeft`: the approved head whose work the merge commit does not hold, as far as known.
 * `isApprovalUsed`: the approval covers no other pull request, because the merge holds its head or
 * no head that is known to be in the merge was found.
 */
export type PullRead = Readonly<{
  pull: ShippedPull;
  mergeSha?: string;
  isMergeUnseen?: true;
  approvalLeft?: string;
  isApprovalUsed?: true;
}>;

/** The change a pull request is read for, with the head of its approval when that is known. */
export type ReadFor = Pick<Shipment, "changeId" | "approvedHead">;

type HeadDeps = Pick<ShippingDeps, "clock" | "repo">;
type Merge = Readonly<{ changeId: ChangeId; mergeSha: string; named: string; stored?: string }>;

/** The head stored for a merge commit; `isInMerge` when the clone showed that it holds its work. */
type MergedHead = Readonly<{ sha: string; isInMerge: boolean }>;

/** What a merge leaves of an approval; `undefined` when the stored one can stay as it is. */
type ApprovalAfter = "left" | "used" | undefined;

const CHECKED_IN = "checkedIn";
const MAIN_CLONE = "main-clone";

/** `failure` with its code, marked as one of the main clone and not of the forge. */
const checkFailed = ({
  code,
  message,
  details,
}: DomainError<string>): Result<never, DomainError<string>> =>
  err(domainError(code, message, { ...details, [CHECKED_IN]: MAIN_CLONE }));

/** Whether a failed read of a pull request failed in the check of its merge in the main clone. */
export const isCheckFailure = ({ details }: DomainError<string>): boolean =>
  details?.[CHECKED_IN] === MAIN_CLONE;

/** The head stored before when the merge holds its work, else the merge commit itself. */
async function earlierHead({ repo }: HeadDeps, merge: Merge): Async<MergedHead, string> {
  const { changeId, mergeSha, named, stored } = merge;
  const none = ok({ sha: mergeSha, isInMerge: false });
  if (stored === undefined || stored === named) return none;
  const held = await repo.holdsWork(changeId, mergeSha, stored);
  if (!held.ok) return held.error.code === "not-found" ? none : held;
  return held.value ? ok({ sha: stored, isInMerge: true }) : none;
}

/**
 * The head whose work the merge commit holds: the named one, also when the clone does not know it,
 * else the stored one, else the merge commit itself. `undefined` when the clone does not know the
 * merge commit.
 */
async function heldHead(deps: HeadDeps, merge: Merge): Async<MergedHead | undefined, string> {
  const { changeId, mergeSha, named } = merge;
  if (named === mergeSha) return ok({ sha: named, isInMerge: true });
  const seen = await deps.repo.holdsWork(changeId, mergeSha, mergeSha);
  if (!seen.ok) return seen.error.code === "not-found" ? ok(undefined) : seen;
  const held = await deps.repo.holdsWork(changeId, mergeSha, named);
  if (!held.ok) {
    return held.error.code === "not-found" ? ok({ sha: named, isInMerge: false }) : held;
  }
  return held.value ? ok({ sha: named, isInMerge: true }) : earlierHead(deps, merge);
}

/**
 * What the merge leaves of the approval of `approved`. It is left while the merge commit is unseen,
 * or when its head follows a head that is in the merge; it is used up when its head is in the merge
 * below the merged head, or when no head is known to be in the merge.
 */
async function approvalAfter(
  { repo }: HeadDeps,
  { changeId, approvedHead: approved }: ReadFor,
  mergeSha: string,
  merged: MergedHead | undefined,
): Async<ApprovalAfter, string> {
  if (approved === undefined) return ok(undefined);
  if (merged === undefined) return ok("left");
  if (!merged.isInMerge) return ok("used");
  if (approved === merged.sha) return ok(undefined);
  const held = await repo.holdsWork(changeId, mergeSha, approved);
  if (!held.ok) return held.error.code === "not-found" ? ok("used") : held;
  if (held.value) return ok("used");
  const follows = await repo.holdsWork(changeId, approved, merged.sha);
  if (!follows.ok) return follows.error.code === "not-found" ? ok("used") : follows;
  if (follows.value) return ok("left");
  const isOlder = await repo.holdsWork(changeId, merged.sha, approved);
  if (!isOlder.ok) return isOlder.error.code === "not-found" ? ok("used") : isOlder;
  return ok(isOlder.value ? "used" : undefined);
}

/**
 * `pr` as it is stored over `stored`. A merged one gets the head its merge commit holds, because a
 * forge can name one that was pushed while it merged. Fails with the code of a failed fetch or
 * check, see `isCheckFailure`.
 */
export async function pullReadOf(
  deps: HeadDeps,
  readFor: ReadFor,
  pr: PullRequest,
  stored: ShippedPull | undefined,
): Async<PullRead, string> {
  const { mergeSha } = pr;
  const at = (headSha: string) => shippedPull({ ...pr, headSha }, stored, deps.clock.now());
  if (pr.state !== "merged" || mergeSha === undefined) return ok({ pull: at(pr.headSha) });
  const previous = stored?.number === pr.number ? { stored: stored.headSha } : {};
  const { changeId, approvedHead } = readFor;
  const head = await heldHead(deps, { changeId, mergeSha, named: pr.headSha, ...previous });
  if (!head.ok) return checkFailed(head.error);
  const approval = await approvalAfter(deps, readFor, mergeSha, head.value);
  if (!approval.ok) return checkFailed(approval.error);
  return ok({
    pull: at(head.value?.sha ?? mergeSha),
    mergeSha,
    ...(head.value === undefined ? { isMergeUnseen: true } : {}),
    ...(approval.value === "left" && approvedHead !== undefined
      ? { approvalLeft: approvedHead }
      : {}),
    ...(approval.value === "used" ? { isApprovalUsed: true } : {}),
  });
}

/**
 * What `move` makes of `s` with `read`: `unrecorded` when the merge commit is unseen, and with the
 * approved head only as far as the merge left it.
 */
export function movedBy(move: typeof readPull, s: Shipment, read: PullRead): Shipment {
  const moved = move(s, read.pull, read.mergeSha);
  if (read.isApprovalUsed) return approvalUsed(moved);
  const next = read.approvalLeft === undefined ? moved : approvalLeft(moved, read.approvalLeft);
  return read.isMergeUnseen ? unrecorded(next, mergeUnseen) : next;
}
