import type { RequestId } from "@livespec/contracts";
import { approvalOutdated, sameProblem } from "./problems.ts";
import {
  isApprovalWaiting,
  isMergeUnseen,
  type ShipProblem,
  type ShippedPull,
  type Shipment,
} from "./shipment.ts";

function refuse(transition: string, s: Shipment): never {
  throw new Error(`${transition} from ${s.stage} is not allowed`);
}

/** A Ship gate approval; without `head` the branch could not be read and it covers no commit. */
export type StoredApproval = Readonly<{ requestId: RequestId; head?: string }>;

/** What every stage carries, one version on; the problem is left behind. */
function next(s: Shipment) {
  return {
    changeId: s.changeId,
    projectId: s.projectId,
    requestId: s.requestId,
    ...(s.approvedHead === undefined ? {} : { approvedHead: s.approvedHead }),
    version: s.version + 1,
  };
}

/**
 * Lands a merged pull request. The approved head is kept only for an approval that was not
 * published yet; a published one is used up by the merge and covers no other pull request.
 */
function landing(s: Shipment, pull: ShippedPull, mergeSha: string | undefined): Shipment {
  if (mergeSha === undefined) {
    throw new Error(`pull request ${pull.number} is merged without a merge commit`);
  }
  const { approvedHead, ...base } = next(s);
  const isUnpublished = s.stage === "publishing" || isApprovalWaiting(s);
  return {
    ...base,
    ...(isUnpublished && approvedHead !== undefined ? { approvedHead } : {}),
    stage: "landing",
    pull,
    mergeSha,
  };
}

/**
 * Starts publishing the approval `requestId`, with the branch head when it could be read.
 * Without a head the approval covers nothing: no later attempt of the request stores one.
 * A pull request is kept, except that of an `unrecorded` shipment, which is merged.
 *
 * @throws for the stored request, and from `unrecorded` unless `head` differs from the merged head.
 */
export function beginPublish(s: Shipment, approval: StoredApproval): Shipment {
  if (s.stage !== "publishing" && s.stage !== "open" && s.stage !== "unrecorded") {
    return refuse("beginPublish", s);
  }
  const { requestId, head } = approval;
  if (requestId === s.requestId) {
    throw new Error(`beginPublish from ${s.stage}: request ${requestId} is already stored`);
  }
  if (s.stage === "unrecorded" && (head === undefined || head === s.pull.headSha)) {
    throw new Error("beginPublish from unrecorded needs a head other than the merged one");
  }
  const { approvedHead: _previous, ...base } = next(s);
  const pull = s.stage === "unrecorded" ? undefined : s.pull;
  return {
    ...base,
    requestId,
    ...(head === undefined ? {} : { approvedHead: head }),
    stage: "publishing",
    ...(pull === undefined ? {} : { pull }),
  };
}

/**
 * Starts publishing the approval stored with an `unrecorded` shipment, whose landing overtook it.
 * The merged pull request, its merge commit and the problem are dropped.
 */
export function publishOvertaken(s: Shipment): Shipment {
  if (s.stage !== "unrecorded") return refuse("publishOvertaken", s);
  return { ...next(s), stage: "publishing" };
}

/** Drops the merged pull request of a `publishing` shipment, and its problem. */
export function forgetMerged(s: Shipment): Shipment {
  if (s.stage !== "publishing") return refuse("forgetMerged", s);
  return { ...next(s), stage: "publishing" };
}

/** Opens a `publishing` shipment with the pull request the forge returned. */
export function published(s: Shipment, pull: ShippedPull): Shipment {
  if (s.stage !== "publishing") return refuse("published", s);
  return { ...next(s), stage: "open", pull };
}

/**
 * Stores a pull request read from the forge. A merged one moves the shipment to `landing`.
 *
 * @throws when `pull` is merged and `mergeSha` is absent.
 */
export function readPull(s: Shipment, pull: ShippedPull, mergeSha?: string): Shipment {
  if (s.stage !== "publishing" && s.stage !== "open") return refuse("readPull", s);
  if (pull.state === "merged") return landing(s, pull, mergeSha);
  return { ...s, pull, version: s.version + 1 };
}

/**
 * Stores a merged pull request whose merge commit the forge does not name yet, so that a later
 * read finds it by its number.
 */
export function foundMerged(s: Shipment, pull: ShippedPull): Shipment {
  if (s.stage !== "publishing") return refuse("foundMerged", s);
  return { ...s, pull, version: s.version + 1 };
}

/** Starts the merge of an `open` shipment with the pull request the decision was made on. */
export function beginMerge(s: Shipment, pull: ShippedPull): Shipment {
  if (s.stage !== "open") return refuse("beginMerge", s);
  return { ...next(s), stage: "merging", pull };
}

/**
 * Ends a merge with the pull request as the forge has it: `landing` when merged, else `open`, or
 * `publishing` when an approval was stored during the merge.
 *
 * @throws when `pull` is merged and `mergeSha` is absent.
 */
export function mergeEnded(s: Shipment, pull: ShippedPull, mergeSha?: string): Shipment {
  if (s.stage !== "merging") return refuse("mergeEnded", s);
  if (pull.state === "merged") return landing(s, pull, mergeSha);
  const stage = isApprovalWaiting(s) ? "publishing" : "open";
  return { ...next(s), stage, pull };
}

/** The change is recorded merged. */
export function merged(s: Shipment): Shipment {
  if (s.stage !== "landing" && s.stage !== "unrecorded") return refuse("merged", s);
  return { ...next(s), stage: "merged", pull: s.pull, mergeSha: s.mergeSha };
}

/** The merge cannot be recorded, for the reason `problem`. */
export function unrecorded(s: Shipment, problem: ShipProblem): Shipment {
  if (s.stage !== "landing" && s.stage !== "unrecorded") return refuse("unrecorded", s);
  return { ...next(s), stage: "unrecorded", pull: s.pull, mergeSha: s.mergeSha, problem };
}

/** Keeps the approved head `head` for a landed merge that does not hold its work. */
export function approvalLeft(s: Shipment, head: string): Shipment {
  if (s.stage !== "landing" && s.stage !== "unrecorded") return refuse("approvalLeft", s);
  return { ...s, approvedHead: head };
}

/** Drops the approved head of a landed merge that used the approval up. */
export function approvalUsed(s: Shipment): Shipment {
  if (s.stage !== "landing" && s.stage !== "unrecorded") return refuse("approvalUsed", s);
  const { approvedHead: _used, ...kept } = s;
  return kept;
}

/**
 * Stores the merged head of an `unrecorded` shipment, whose merge commit was not known before. The
 * approved head is dropped; `approvalLeft` keeps it.
 */
export function mergeSeen(s: Shipment, pull: ShippedPull, problem: ShipProblem): Shipment {
  if (s.stage !== "unrecorded") return refuse("mergeSeen", s);
  const { approvedHead: _used, ...kept } = s;
  return { ...kept, pull, problem, version: s.version + 1 };
}

/**
 * Stores why a step of a `publishing` or `landing` shipment failed. Returns `s` itself when that
 * problem is already stored, so that nothing is written.
 */
export function failed(s: Shipment, problem: ShipProblem): Shipment {
  if (s.stage !== "publishing" && s.stage !== "landing") return refuse("failed", s);
  return sameProblem(s.problem, problem) ? s : { ...s, problem, version: s.version + 1 };
}

/** The change was abandoned; the pull request is kept for the clean-up. */
export function abandoned(s: Shipment): Shipment {
  if (s.stage !== "publishing" && s.stage !== "open" && s.stage !== "unrecorded") {
    return refuse("abandoned", s);
  }
  return { ...next(s), stage: "abandoned", ...(s.pull === undefined ? {} : { pull: s.pull }) };
}

/**
 * Stores an approval that is newer than the merge of `s`, and keeps the stage and the pull request.
 * A `merging` shipment is marked `approvalWaiting`; an `unrecorded` one without a head needs a new
 * gate, unless its merge commit is unseen. Every other problem is kept.
 */
export function approvedAgain(s: Shipment, { requestId, head }: StoredApproval): Shipment {
  if (s.stage !== "merging" && s.stage !== "landing" && s.stage !== "unrecorded") {
    return refuse("approvedAgain", s);
  }
  const { approvedHead: _previous, ...kept } = s;
  const approved = {
    ...kept,
    requestId,
    ...(head === undefined ? {} : { approvedHead: head }),
    version: s.version + 1,
  };
  if (approved.stage === "merging") return { ...approved, approvalWaiting: true };
  const isOutdated = s.stage === "unrecorded" && head === undefined && !isMergeUnseen(s);
  return isOutdated ? { ...approved, problem: approvalOutdated } : approved;
}
