import { ok, type Async, type ChangeId, type PullRequest } from "@livespec/contracts";
import { misfitProblem } from "../domain/problems.ts";
import { shippedPull } from "../domain/pull-state.ts";
import type { ShippedPull, Shipment } from "../domain/shipment.ts";
import { approvalLeft, unrecorded, type readPull } from "../domain/transitions.ts";
import type { ShippingDeps } from "./deps.ts";

/**
 * A pull request read from the forge; a merged one has its merge commit and the head that commit
 * holds. `isMergeUnseen`: the clone does not know the merge commit, so its head is not known.
 * `approvalLeft`: the approved head whose work the merge commit does not hold, as far as known.
 */
export type PullRead = Readonly<{
  pull: ShippedPull;
  mergeSha?: string;
  isMergeUnseen?: true;
  approvalLeft?: string;
}>;

/** The change a pull request is read for, with the head of its approval when that is known. */
export type ReadFor = Pick<Shipment, "changeId" | "approvedHead">;

type HeadDeps = Pick<ShippingDeps, "clock" | "repo">;
type Merge = Readonly<{ changeId: ChangeId; mergeSha: string; named: string; stored?: string }>;

/** The head for a merge commit without the work of any head we know: only its own is certain. */
const ownHead = ({ mergeSha }: Merge): string => mergeSha;

/** The head stored before when the merge holds its work, else the merge commit itself. */
async function earlierHead({ repo }: HeadDeps, merge: Merge): Async<string, string> {
  const { changeId, mergeSha, named, stored } = merge;
  if (stored === undefined || stored === named) return ok(ownHead(merge));
  const held = await repo.holdsWork(changeId, mergeSha, stored);
  if (!held.ok && held.error.code !== "not-found") return held;
  return ok(held.ok && held.value ? stored : ownHead(merge));
}

/**
 * The head whose work the merge commit holds: the named one, also when the clone does not know it,
 * else the stored one, else the merge commit itself. `undefined` when the clone does not know the
 * merge commit.
 */
async function heldHead(deps: HeadDeps, merge: Merge): Async<string | undefined, string> {
  const { changeId, mergeSha, named } = merge;
  if (named === mergeSha) return ok(named);
  const seen = await deps.repo.holdsWork(changeId, mergeSha, mergeSha);
  if (!seen.ok) return seen.error.code === "not-found" ? ok(undefined) : seen;
  const held = await deps.repo.holdsWork(changeId, mergeSha, named);
  if (!held.ok) return held.error.code === "not-found" ? ok(named) : held;
  return held.value ? ok(named) : earlierHead(deps, merge);
}

/**
 * The approved head when it still has work to publish: the merge does not hold it, and it follows the
 * merged head or that head is not known. `undefined` when the merge used the approval up.
 */
async function leftOf(
  { repo }: HeadDeps,
  { changeId, approvedHead }: ReadFor,
  mergeSha: string,
  mergedHead: string | undefined,
): Async<string | undefined, string> {
  if (approvedHead === undefined || approvedHead === mergedHead) return ok(undefined);
  if (mergedHead === undefined) return ok(approvedHead);
  const held = await repo.holdsWork(changeId, mergeSha, approvedHead);
  if (!held.ok) return held.error.code === "not-found" ? ok(undefined) : held;
  if (held.value) return ok(undefined);
  if (mergedHead === mergeSha) return ok(approvedHead);
  const follows = await repo.holdsWork(changeId, approvedHead, mergedHead);
  if (!follows.ok) return follows.error.code === "not-found" ? ok(undefined) : follows;
  return ok(follows.value ? approvedHead : undefined);
}

/**
 * `pr` as it is stored over `stored`. A merged one gets the head its merge commit holds, because a
 * forge can name one that was pushed while it merged. Fails with the code of a failed fetch or
 * check.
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
  const { changeId } = readFor;
  const head = await heldHead(deps, { changeId, mergeSha, named: pr.headSha, ...previous });
  if (!head.ok) return head;
  const left = await leftOf(deps, readFor, mergeSha, head.value);
  if (!left.ok) return left;
  return ok({
    pull: at(head.value ?? mergeSha),
    mergeSha,
    ...(head.value === undefined ? { isMergeUnseen: true } : {}),
    ...(left.value === undefined ? {} : { approvalLeft: left.value }),
  });
}

/**
 * What `move` makes of `s` with `read`: `unrecorded` when the merge commit is unseen, and with the
 * approved head when the merge does not hold its work.
 */
export function movedBy(move: typeof readPull, s: Shipment, read: PullRead): Shipment {
  const moved = move(s, read.pull, read.mergeSha);
  const next = read.approvalLeft === undefined ? moved : approvalLeft(moved, read.approvalLeft);
  return read.isMergeUnseen ? unrecorded(next, misfitProblem("merge-commit-missing")) : next;
}
