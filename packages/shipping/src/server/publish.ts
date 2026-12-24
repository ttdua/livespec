import type { ChangeId, PullRequest, RequestId } from "@livespec/contracts";
import { approvalOutdated, publishFailed } from "../domain/problems.ts";
import { samePull, shippedPull } from "../domain/pull-state.ts";
import type { ShipProblem, Shipment } from "../domain/shipment.ts";
import {
  abandoned,
  approvedAgain,
  beginPublish,
  forgetMerged,
  foundMerged,
  publishOvertaken,
  published,
  readPull,
} from "../domain/transitions.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import { findMergedPull } from "./find-pull.ts";
import { land } from "./land.ts";
import type { ForgeTarget, ShipChange } from "./ports.ts";
import { putPull } from "./put-pull.ts";
import { fetchPullState, type PullRead } from "./read-pull.ts";
import { textOf } from "./text.ts";
import { reload, saveOrReload, saveProblem, saveShipment, type Written } from "./write.ts";

type Publishing = Extract<Shipment, { stage: "publishing" }>;
type Unrecorded = Extract<Shipment, { stage: "unrecorded" }>;
type Approval = Readonly<{ change: ShipChange; requestId: RequestId }>;

/** An attempt whose branch had the head `head` before the export; `isResumed` when one before it did not end. */
type Attempt = Readonly<{ change: ShipChange; head: string; isResumed: boolean }>;

type Head = Awaited<ReturnType<ShippingDeps["repo"]["head"]>>;

/** How often the final write is repeated on a shipment that a return moved. */
const STORE_ATTEMPTS = 3;

/** The approved Ship gate of the current phase iteration of a started change. */
async function approvalOf(deps: ShippingDeps, id: ChangeId): Promise<Approval | undefined> {
  const change = await deps.changes.get(id);
  if (change?.stage !== "started" || change.phase?.kind !== "ship") return undefined;
  const requestId = await deps.gates.approved(id, change.phase.id, change.phase.iteration);
  return requestId === undefined ? undefined : { change, requestId };
}

/** Whether the landing of `s` overtook its approval, which still covers every commit after the merge. */
async function isOvertaken(deps: ShippingDeps, s: Unrecorded): Promise<boolean> {
  const { changeId, approvedHead, pull } = s;
  if (approvedHead === undefined) return false;
  const sinceMerge = await deps.repo.hasOtherCommits(changeId, pull.headSha);
  if (sinceMerge.ok && !sinceMerge.value) return false;
  const others = sinceMerge.ok
    ? await deps.repo.hasOtherCommits(changeId, approvedHead)
    : sinceMerge;
  if (others.ok) return !others.value;
  deps.logger.warn("change branch not readable", { changeId, code: others.error.code });
  return false;
}

/** What `stored` lets an approval do now; one met during a merge is only stored. */
async function useOf(
  deps: ShippingDeps,
  stored: Shipment | undefined,
  requestId: RequestId,
): Promise<"publish" | "store" | "none"> {
  if (stored === undefined || stored.stage === "publishing") return "publish";
  if (stored.requestId === requestId) {
    return stored.stage === "unrecorded" && (await isOvertaken(deps, stored)) ? "publish" : "none";
  }
  if (stored.stage === "open" || stored.stage === "unrecorded") return "publish";
  return stored.stage === "merging" || stored.stage === "landing" ? "store" : "none";
}

/**
 * Stores the attempt before any forge call: `publishing`, with the branch head when it is known. A
 * repeated attempt keeps what the first one stored.
 */
async function begin(
  deps: ShippingDeps,
  { change, requestId }: Approval,
  stored: Shipment | undefined,
  head: string | undefined,
): Promise<Written> {
  if (stored === undefined) {
    const first: Shipment = {
      changeId: change.id,
      projectId: change.projectId,
      requestId,
      ...(head === undefined ? {} : { approvedHead: head }),
      version: 1,
      stage: "publishing",
    };
    const saved = await saveShipment(deps, undefined, first);
    return saved === "stale"
      ? { saved: false, shipment: await reload(deps, change.id) }
      : { saved: true, shipment: saved };
  }
  if (stored.requestId !== requestId) {
    const approval = head === undefined ? { requestId } : { requestId, head };
    return saveOrReload(deps, stored, beginPublish(stored, approval));
  }
  if (stored.stage === "unrecorded") return saveOrReload(deps, stored, publishOvertaken(stored));
  return { saved: true, shipment: stored };
}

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

/**
 * Keeps `publishing` when the pull request was closed or merged before its update, so that the next
 * attempt reads it. A merged one that was not stored yet is stored, and lands once the forge names
 * its merge commit; no later search would find it.
 */
async function meetEnded(deps: ShippingDeps, s: Publishing, pr: PullRequest): Promise<Shipment> {
  if (pr.state !== "merged" || pr.number === s.pull?.number) return s;
  const { mergeSha } = pr;
  const pull = shippedPull(pr, undefined, deps.clock.now());
  const written = await storeOverReturns(deps, s, (current) =>
    mergeSha === undefined ? foundMerged(current, pull) : readPull(current, pull, mergeSha),
  );
  return written.saved ? land(deps, written.shipment) : written.shipment;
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
  { change, head, isResumed }: Attempt,
  target: ForgeTarget,
  s: Publishing,
): Promise<Shipment> {
  if (!isResumed || s.pull?.state === "open") return pushAndOpen(deps, change, target, s);
  const lost = await findMergedPull(target, change.name, head);
  if (!lost.ok) return saveProblem(deps, s, publishFailed(lost.error.code));
  return lost.value === undefined
    ? pushAndOpen(deps, change, target, s)
    : meetEnded(deps, s, lost.value);
}

type MergedPull = PullRead & Readonly<{ mergeSha: string }>;

/** Lands a merged pull request that is the work of the branch, or whose approval is outdated. */
async function meetMerged(
  deps: ShippingDeps,
  s: Publishing,
  read: MergedPull,
  branch: Readonly<{ head: string; outdated: boolean }>,
): Promise<Written> {
  if (branch.head !== read.pull.headSha && !branch.outdated) {
    return saveOrReload(deps, s, forgetMerged(s));
  }
  const written = await saveOrReload(deps, s, readPull(s, read.pull, read.mergeSha));
  return written.saved ? { saved: true, shipment: await land(deps, written.shipment) } : written;
}

/** Publishes the approved head of `s`. */
async function publishHead(deps: ShippingDeps, attempt: Attempt, s: Publishing): Promise<Shipment> {
  const target = await deps.forge.forProject(s.projectId);
  if (!target.ok) return saveProblem(deps, s, repeatFailed(s, target.error.code));
  const read = s.pull === undefined ? undefined : await fetchPullState(deps, target.value, s.pull);
  if (read?.ok === false) return saveProblem(deps, s, repeatFailed(s, read.error.code));
  const open = (from: Publishing) => openCovered(deps, attempt, target.value, from);
  const uncovered = await coverageProblem(deps, s);
  const outdated = uncovered === approvalOutdated;
  if (uncovered !== undefined && !outdated) return saveProblem(deps, s, uncovered);
  if (read === undefined) {
    return outdated ? saveProblem(deps, s, approvalOutdated) : open(s);
  }
  const { pull, mergeSha } = read.value;
  if (mergeSha !== undefined) {
    const met = await meetMerged(deps, s, { pull, mergeSha }, { head: attempt.head, outdated });
    const goesOn = met.saved && met.shipment.stage === "publishing";
    return goesOn ? open(met.shipment) : met.shipment;
  }
  if (outdated) return saveProblem(deps, s, approvalOutdated);
  if (s.pull !== undefined && samePull(s.pull, pull)) return open(s);
  const seen = await saveOrReload(deps, s, readPull(s, pull));
  const goesOn = seen.saved && seen.shipment.stage === "publishing";
  return goesOn ? open(seen.shipment) : seen.shipment;
}

/** Stores an approval that met a merge, with the branch head of this moment when it is readable. */
async function storeApproval(
  deps: ShippingDeps,
  s: Shipment,
  requestId: RequestId,
  head: Head,
): Promise<Written> {
  if (head.ok) return saveOrReload(deps, s, approvedAgain(s, { requestId, head: head.value }));
  const { code } = head.error;
  deps.logger.warn("change branch not readable", { changeId: s.changeId, code });
  return saveOrReload(deps, s, approvedAgain(s, { requestId }));
}

/** A merged pull request that could not be recorded: the branch head decides what the approval means. */
async function approveUnrecorded(
  deps: ShippingDeps,
  s: Unrecorded,
  requestId: RequestId,
  head: Head,
): Promise<Shipment | "publish"> {
  if (head.ok && head.value !== s.pull.headSha) return "publish";
  const written = await storeApproval(deps, s, requestId, head);
  return written.saved && head.ok ? land(deps, written.shipment) : written.shipment;
}

/**
 * The shipment to stop at when the approval no longer holds once the attempt is stored. Before
 * that, an abandon or a return had no shipment to move; an abandoned change gets its here.
 */
async function withdrawnAt(
  deps: ShippingDeps,
  s: Publishing,
  requestId: RequestId,
): Promise<Shipment | undefined> {
  if ((await approvalOf(deps, s.changeId))?.requestId === requestId) return undefined;
  const isAbandoned = (await deps.changes.get(s.changeId))?.stage === "abandoned";
  return isAbandoned ? (await saveOrReload(deps, s, abandoned(s))).shipment : s;
}

/**
 * One attempt to publish the approved Ship gate of the change's current phase iteration. Answers
 * the shipment after the attempt, or `undefined` when there was nothing to publish; an approval
 * met during a merge is stored for its end. Call it inside the queue of the change.
 */
export async function publish(
  deps: ShippingDeps,
  changeId: ChangeId,
): Promise<Shipment | undefined> {
  const stored = await readRepo(deps).get(changeId);
  const approval = await approvalOf(deps, changeId);
  if (approval === undefined) return undefined;
  const use = await useOf(deps, stored, approval.requestId);
  if (use === "none") return undefined;
  const head = await deps.repo.head(changeId);
  if (use === "store" && stored !== undefined) {
    await storeApproval(deps, stored, approval.requestId, head);
    return undefined;
  }
  if (stored?.stage === "unrecorded" && stored.requestId !== approval.requestId) {
    const landed = await approveUnrecorded(deps, stored, approval.requestId, head);
    if (landed !== "publish") return landed;
  }
  const begun = await begin(deps, approval, stored, head.ok ? head.value : undefined);
  if (!begun.saved || begun.shipment.stage !== "publishing") return begun.shipment;
  const withdrawn = await withdrawnAt(deps, begun.shipment, approval.requestId);
  if (withdrawn !== undefined) return withdrawn;
  const isRepeated = stored?.requestId === approval.requestId;
  if (!head.ok) {
    const { code } = head.error;
    const problem = isRepeated ? repeatFailed(begun.shipment, code) : publishFailed(code);
    return saveProblem(deps, begun.shipment, problem);
  }
  const isResumed = stored?.stage === "publishing";
  const attempt: Attempt = { change: approval.change, head: head.value, isResumed };
  return publishHead(deps, attempt, begun.shipment);
}
