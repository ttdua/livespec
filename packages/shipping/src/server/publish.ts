import type { ChangeId, DomainError, PullRequest, Result } from "@livespec/contracts";
import { approvalOutdated, publishFailed } from "../domain/problems.ts";
import { samePull, shippedPull } from "../domain/pull-state.ts";
import type { ShipProblem, Shipment } from "../domain/shipment.ts";
import { forgetMerged, foundMerged, published, readPull } from "../domain/transitions.ts";
import { releaseApprovedHeads, startAttempt, type Attempt, type Publishing } from "./approval.ts";
import type { ApprovedHeads } from "./approved-heads.ts";
import type { ShippingDeps } from "./deps.ts";
import { findMergedPull } from "./find-pull.ts";
import { isGone } from "./is-gone.ts";
import { landRead } from "./land.ts";
import { movedBy, pullReadOf, type PullRead } from "./merged-head.ts";
import type { ForgeTarget, ShipChange } from "./ports.ts";
import { putPull } from "./put-pull.ts";
import { fetchPullState } from "./read-pull.ts";
import { textOf } from "./text.ts";
import { saveOrReload, saveProblem, type Written } from "./write.ts";

/** An attempt whose branch has the head `head`. */
type HeadAttempt = Omit<Attempt, "head"> & Readonly<{ head: string }>;

/** How often the final write is repeated on a shipment that a return moved. */
const STORE_ATTEMPTS = 3;

/** Closes the pull request of a change that was abandoned while it was being published. */
async function closeAbandoned(
  deps: ShippingDeps,
  target: ForgeTarget,
  changeId: ChangeId,
  number: number,
): Promise<void> {
  const closed = await target.forge.closePullRequest(target.repo, number);
  if (closed.ok) return;
  const { code } = closed.error;
  deps.logger.warn("pull request of an abandoned change not closed", { changeId, number, code });
}

/**
 * Stores what `move` makes of a `publishing` shipment, repeated on the reloaded one when a return
 * moved it. `saved` is false when the change was abandoned instead.
 */
async function storeOverReturns(
  deps: ShippingDeps,
  s: Publishing,
  move: (current: Publishing) => Shipment,
): Promise<Written> {
  let current = s;
  for (let attempt = 0; attempt < STORE_ATTEMPTS; attempt++) {
    const written = await saveOrReload(deps, current, move(current));
    if (written.saved || written.shipment.stage !== "publishing") return written;
    current = written.shipment;
  }
  throw new Error(`shipment of change ${s.changeId} kept changing`);
}

/** Opens the shipment with its pull request, which is closed when the change was abandoned. */
async function storePublished(
  deps: ShippingDeps,
  target: ForgeTarget,
  s: Publishing,
  pr: PullRequest,
): Promise<Shipment> {
  const pull = shippedPull(pr, s.pull, deps.clock.now());
  const { shipment } = await storeOverReturns(deps, s, (current) => published(current, pull));
  if (shipment.stage === "abandoned") {
    await closeAbandoned(deps, target, s.changeId, pull.number);
  }
  return shipment;
}

/** Stores a merged pull request that was not stored yet; it lands once the forge names its merge commit. */
async function meetFound(deps: ShippingDeps, s: Publishing, read: PullRead): Promise<Shipment> {
  const written = await storeOverReturns(deps, s, (current) =>
    read.mergeSha === undefined
      ? foundMerged(current, read.pull)
      : movedBy(readPull, current, read),
  );
  return written.saved ? landRead(deps, written.shipment) : written.shipment;
}

/**
 * Keeps `publishing` when the pull request was closed or merged before its update, so that the next
 * attempt reads it. A merged one that was not stored yet is stored, unless its head cannot be
 * checked; the next attempt searches for it then.
 */
async function meetEnded(deps: ShippingDeps, s: Publishing, pr: PullRequest): Promise<Shipment> {
  if (pr.state !== "merged" || pr.number === s.pull?.number) return s;
  const read = await pullReadOf(deps, s, pr, undefined);
  return read.ok
    ? meetFound(deps, s, read.value)
    : saveProblem(deps, s, publishFailed(read.error.code));
}

/** Why a repeated attempt of `s` stopped; an approval without a head stays outdated whatever failed. */
const repeatFailed = (s: Publishing, code: string): ShipProblem =>
  s.approvedHead === undefined ? approvalOutdated : publishFailed(code);

/** Why the branch cannot be published under the approval of `s`; without a head it covers nothing. */
async function coverageProblem(
  deps: ShippingDeps,
  { changeId, approvedHead }: Publishing,
): Promise<ShipProblem | undefined> {
  if (approvedHead === undefined) return approvalOutdated;
  const others = await deps.repo.hasOtherCommits(changeId, approvedHead);
  if (!others.ok) return publishFailed(others.error.code);
  return others.value ? approvalOutdated : undefined;
}

/**
 * Pushes the branch and opens its pull request. A commit the approval does not cover stops it, also
 * one that was made since the caller checked or that joined the push.
 */
async function pushAndOpen(
  deps: ShippingDeps,
  change: ShipChange,
  target: ForgeTarget,
  s: Publishing,
): Promise<Shipment> {
  const uncovered = await coverageProblem(deps, s);
  if (uncovered !== undefined) return saveProblem(deps, s, uncovered);
  const pushed = await deps.repo.exportAndPush(change.id);
  if (!pushed.ok) return saveProblem(deps, s, publishFailed(pushed.error.code));
  const joined = await coverageProblem(deps, s);
  if (joined !== undefined) return saveProblem(deps, s, joined);
  const text = await textOf(deps, target, change);
  if (!text.ok) return saveProblem(deps, s, publishFailed(text.error.code));
  const pr = await putPull(target, change.name, text.value, s.pull);
  if (!pr.ok) return saveProblem(deps, s, publishFailed(pr.error.code));
  return pr.value.state === "open"
    ? storePublished(deps, target, s, pr.value)
    : meetEnded(deps, s, pr.value);
}

/**
 * Publishes a covered head. Without an open pull request, an attempt that did not end may have
 * created one that was merged since; it is met instead of pushing its branch again.
 */
async function openCovered(
  deps: ShippingDeps,
  { change, head, followsUnfinished }: HeadAttempt,
  target: ForgeTarget,
  s: Publishing,
): Promise<Shipment> {
  if (!followsUnfinished || s.pull?.state === "open") return pushAndOpen(deps, change, target, s);
  const lost = await findMergedPull(deps, target, change, head);
  if (!lost.ok) return saveProblem(deps, s, publishFailed(lost.error.code));
  return lost.value === undefined
    ? pushAndOpen(deps, change, target, s)
    : meetFound(deps, s, lost.value);
}

/**
 * Lands a merged pull request that is the work of the branch, or whose approval is outdated or used
 * up; any other is forgotten.
 */
async function meetMerged(
  deps: ShippingDeps,
  s: Publishing,
  read: PullRead,
  branch: Readonly<{ head: string; outdated: boolean }>,
): Promise<Written> {
  const isOtherWork = !read.isMergeUnseen && branch.head !== read.pull.headSha;
  if (isOtherWork && !branch.outdated && !read.isApprovalUsed) {
    return saveOrReload(deps, s, forgetMerged(s));
  }
  const written = await saveOrReload(deps, s, movedBy(readPull, s, read));
  return written.saved
    ? { saved: true, shipment: await landRead(deps, written.shipment) }
    : written;
}

/**
 * The problem that keeps the pull request after its read failed. `undefined` leaves it behind: it
 * is stored as merged and gone, and the approval covers the branch while neither is at the merged
 * head.
 */
async function keptProblem(
  deps: ShippingDeps,
  target: ForgeTarget,
  { shipment: s, head }: HeadAttempt,
  read: Extract<Result<unknown, DomainError<string>>, { ok: false }>,
): Promise<ShipProblem | undefined> {
  const failed = repeatFailed(s, read.error.code);
  if (s.pull?.state !== "merged" || !(await isGone(target, read))) return failed;
  const uncovered = await coverageProblem(deps, s);
  if (uncovered !== undefined) return uncovered;
  const { headSha } = s.pull;
  return s.approvedHead === headSha || head === headSha ? failed : undefined;
}

/** Publishes the approved head of the shipment of `attempt`. */
async function publishHead(deps: ShippingDeps, attempt: HeadAttempt): Promise<Shipment> {
  const s = attempt.shipment;
  const target = await deps.forge.forProject(s.projectId);
  if (!target.ok) return saveProblem(deps, s, repeatFailed(s, target.error.code));
  const read =
    s.pull === undefined ? undefined : await fetchPullState(deps, target.value, s, s.pull);
  const open = (from: Publishing) => openCovered(deps, attempt, target.value, from);
  const goOn = ({ saved, shipment }: Written) =>
    saved && shipment.stage === "publishing" ? open(shipment) : shipment;
  if (read?.ok === false) {
    const problem = await keptProblem(deps, target.value, attempt, read);
    return problem === undefined
      ? goOn(await saveOrReload(deps, s, forgetMerged(s)))
      : saveProblem(deps, s, problem);
  }
  const uncovered = await coverageProblem(deps, s);
  const outdated = uncovered === approvalOutdated;
  if (uncovered !== undefined && !outdated) return saveProblem(deps, s, uncovered);
  if (read === undefined) {
    return outdated ? saveProblem(deps, s, approvalOutdated) : open(s);
  }
  const { pull, mergeSha } = read.value;
  if (mergeSha !== undefined) {
    return goOn(await meetMerged(deps, s, read.value, { head: attempt.head, outdated }));
  }
  if (outdated) return saveProblem(deps, s, approvalOutdated);
  if (s.pull !== undefined && samePull(s.pull, pull)) return open(s);
  return goOn(await saveOrReload(deps, s, readPull(s, pull)));
}

async function attemptPublish(
  deps: ShippingDeps,
  heads: ApprovedHeads,
  changeId: ChangeId,
): Promise<Shipment | undefined> {
  const start = await startAttempt(deps, heads, changeId);
  if (start.kind === "stopped") return start.shipment;
  const { shipment, head, isKnownApproval } = start.attempt;
  if (head.ok) return publishHead(deps, { ...start.attempt, head: head.value });
  const { code } = head.error;
  const problem = isKnownApproval ? repeatFailed(shipment, code) : publishFailed(code);
  return saveProblem(deps, shipment, problem);
}

/**
 * One attempt to publish the approved Ship gate of the change's current phase iteration. Answers
 * the shipment after the attempt, or `undefined` when there was nothing to publish; an approval
 * met during a merge is stored for its end. Call it inside the queue of the change, after
 * `readApprovedHead` outside it.
 */
export async function publish(
  deps: ShippingDeps,
  heads: ApprovedHeads,
  changeId: ChangeId,
): Promise<Shipment | undefined> {
  const shipment = await attemptPublish(deps, heads, changeId);
  await releaseApprovedHeads(deps, heads, changeId);
  return shipment;
}
