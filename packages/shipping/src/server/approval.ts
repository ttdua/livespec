import type { ChangeId, RequestId } from "@livespec/contracts";
import { approvalUse } from "../domain/approval-use.ts";
import type { Shipment } from "../domain/shipment.ts";
import { abandoned, approvedAgain, beginPublish, publishOvertaken } from "../domain/transitions.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import { land } from "./land.ts";
import type { ShipChange } from "./ports.ts";
import { reload, saveOrReload, saveShipment, type Written } from "./write.ts";

export type Publishing = Extract<Shipment, { stage: "publishing" }>;
type Unrecorded = Extract<Shipment, { stage: "unrecorded" }>;
type Approval = Readonly<{ change: ShipChange; requestId: RequestId }>;
type Head = Awaited<ReturnType<ShippingDeps["repo"]["head"]>>;

/** A stored attempt to publish an approval, before its first forge call. */
export type Attempt = Readonly<{
  change: ShipChange;
  shipment: Publishing;
  /** The branch head before the export. */
  head: Head;
  /** Whether an earlier attempt stored this approval. */
  isKnownApproval: boolean;
  /** Whether an earlier attempt, of any approval, did not end; it may have lost a pull request. */
  followsUnfinished: boolean;
}>;

/** `stopped`: there is nothing to publish; `shipment` is the outcome, if the approval had one. */
export type Start =
  | Readonly<{ kind: "started"; attempt: Attempt }>
  | Readonly<{ kind: "stopped"; shipment?: Shipment }>;

const NOTHING: Start = { kind: "stopped" };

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
 * Decides what the approved Ship gate of the change's current phase iteration means for its
 * shipment, and stores the attempt when it is to be published. An approval met during a merge is
 * only stored. Call it inside the queue of the change.
 */
export async function startAttempt(deps: ShippingDeps, changeId: ChangeId): Promise<Start> {
  const stored = await readRepo(deps).get(changeId);
  const approval = await approvalOf(deps, changeId);
  if (approval === undefined) return NOTHING;
  const { change, requestId } = approval;
  const use = approvalUse(stored, requestId);
  if (use.kind === "none") return NOTHING;
  if (use.kind === "if-overtaken" && !(await isOvertaken(deps, use.shipment))) return NOTHING;
  const head = await deps.repo.head(changeId);
  if (use.kind === "store") {
    await storeApproval(deps, use.shipment, requestId, head);
    return NOTHING;
  }
  if (use.kind === "compare-head") {
    const met = await approveUnrecorded(deps, use.shipment, requestId, head);
    if (met !== "publish") return { kind: "stopped", shipment: met };
  }
  const { saved, shipment } = await begin(deps, approval, stored, head.ok ? head.value : undefined);
  if (!saved || shipment.stage !== "publishing") return { kind: "stopped", shipment };
  const withdrawn = await withdrawnAt(deps, shipment, requestId);
  if (withdrawn !== undefined) return { kind: "stopped", shipment: withdrawn };
  const isKnownApproval = stored?.requestId === requestId;
  const followsUnfinished = stored?.stage === "publishing";
  const attempt = { change, shipment, head, isKnownApproval, followsUnfinished };
  return { kind: "started", attempt };
}
