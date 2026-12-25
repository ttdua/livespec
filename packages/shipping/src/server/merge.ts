import { domainError, err, ok, type Async, type ChangeId } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import type { Shipment } from "../domain/shipment.ts";
import { beginMerge, readPull } from "../domain/transitions.ts";
import { readRepo, unitRepo, type ShipmentUnit, type ShippingDeps } from "./deps.ts";
import { landRead } from "./land.ts";
import { decideMerge, recordedMerges, type Allowed } from "./merge-decision.ts";
import { movedBy } from "./merged-head.ts";
import type { ShipChange } from "./ports.ts";
import { squash, type Merging } from "./squash.ts";
import { textOf } from "./text.ts";
import { saveInUnit, saveOrReload } from "./write.ts";

export type ShipErrorCode =
  | "actor-not-allowed"
  | "confirmation-required"
  | "not-published"
  | "not-in-ship-phase"
  | "phase-incomplete"
  | "worktree-dirty"
  | "pull-request-closed"
  | "base-changed"
  | "head-moved"
  | "checks-failed"
  | "checks-pending"
  | "no-checks"
  | "other-merge-in-progress"
  | "change-moved"
  | "merge-refused"
  | "change-not-found"
  | "forge-unavailable"
  | "workspace-failed";

export type MergeRequest = Readonly<{
  changeId: ChangeId;
  actor: "user" | "agent" | "application";
  /** The head the user saw. */
  headSha: string;
  confirmed: boolean;
  /** Merges a pull request that has no check. */
  withoutChecks?: boolean;
}>;

type Answer = Awaited<Async<Shipment, ShipErrorCode>>;

/** Decisions of one command before a shipment that keeps moving is an error. */
const DECISIONS = 3;

const refuse = (code: ShipErrorCode, message: string): Answer => err(domainError(code, message));

type Begun =
  | Readonly<{ kind: "merging"; shipment: Merging }>
  | Readonly<{ kind: "other"; changeId: ChangeId }>
  | Readonly<{ kind: "stale" }>;

/**
 * Stores `merging` unless another merge of the project is not recorded yet. A merge recorded
 * since the docs were checked makes the decision stale.
 */
async function beginInUnit(
  deps: ShippingDeps,
  unit: ShipmentUnit,
  s: Merging,
  next: Merging,
  docsInclude: Allowed["docsInclude"],
): Promise<Begun> {
  const shipments = await unitRepo(deps, unit).byProject(s.projectId);
  const other = shipments.find(
    (o) => o.changeId !== s.changeId && (o.stage === "merging" || o.stage === "landing"),
  );
  if (other !== undefined) return { kind: "other", changeId: other.changeId };
  if (!recordedMerges(shipments).isSubsetOf(docsInclude)) return { kind: "stale" };
  const saved = await saveInUnit(deps, unit, s, next);
  return saved ? { kind: "merging", shipment: next } : { kind: "stale" };
}

async function begin(deps: ShippingDeps, s: Merging, allowed: Allowed): Promise<Begun> {
  const next = beginMerge(s, allowed.read.pull);
  if (next.stage !== "merging") throw new Error(`unexpected stage ${next.stage}`);
  const { value, events } = await transact(deps.db, deps.clock, (unit: ShipmentUnit) =>
    beginInUnit(deps, unit, s, next, allowed.docsInclude),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  return value;
}

async function otherInProgress(deps: ShippingDeps, changeId: ChangeId): Promise<Answer> {
  const name = (await deps.changes.get(changeId))?.name ?? changeId;
  const message = `the merge of change ${name} is not recorded yet`;
  return err(domainError("other-merge-in-progress", message, { changeId }));
}

/** One decision and, when it is allowed, the merge; `"stale"` when the shipment moved meanwhile. */
async function decideAndMerge(
  deps: ShippingDeps,
  r: MergeRequest,
  s: Merging,
  change: ShipChange,
): Promise<Answer | "stale"> {
  const decided = await decideMerge(deps, r, s, change);
  if (!decided.ok) return decided;
  const { target, read } = decided.value;
  if (read.mergeSha !== undefined) {
    const written = await saveOrReload(deps, s, movedBy(readPull, s, read));
    return written.saved ? ok(await landRead(deps, written.shipment)) : "stale";
  }
  const text = await textOf(deps, target, change);
  if (!text.ok) {
    const message = "the issues of the change could not be read from the forge";
    return err(domainError("forge-unavailable", message, { code: text.error.code }));
  }
  const begun = await begin(deps, s, decided.value);
  if (begun.kind === "stale") return "stale";
  if (begun.kind === "other") return otherInProgress(deps, begun.changeId);
  return squash(deps, target, begun.shipment, text.value);
}

const sameIteration = (a: ShipChange, b: ShipChange): boolean =>
  a.stage === b.stage && a.phase?.id === b.phase?.id && a.phase?.iteration === b.phase?.iteration;

/** Decides on an `open` shipment, again when only the shipment moved or another merge was recorded. */
async function mergeOpen(deps: ShippingDeps, r: MergeRequest, first: Merging): Promise<Answer> {
  const decidedOn = await deps.changes.get(r.changeId);
  if (decidedOn === undefined) return refuse("change-not-found", "the change does not exist");
  let s = first;
  for (let attempt = 0; attempt < DECISIONS; attempt++) {
    const answer = await decideAndMerge(deps, r, s, decidedOn);
    if (answer !== "stale") return answer;
    const stored = await readRepo(deps).get(r.changeId);
    const change = await deps.changes.get(r.changeId);
    const moved = change === undefined || !sameIteration(change, decidedOn);
    if (moved || stored?.stage !== "open") {
      return refuse("change-moved", "the change moved while the merge was decided");
    }
    s = stored;
  }
  throw new Error(`shipment of change ${r.changeId} kept changing`);
}

/**
 * Merges the pull request of a change. A shipment that is already `merging` or later is answered
 * as it is. Call it inside the queue of the change.
 *
 * @throws when every decision was stale.
 */
export async function merge(deps: ShippingDeps, r: MergeRequest): Async<Shipment, ShipErrorCode> {
  if (r.actor !== "user") return refuse("actor-not-allowed", "only the user merges a change");
  if (!r.confirmed) return refuse("confirmation-required", "the merge was not confirmed");
  const s = await readRepo(deps).get(r.changeId);
  if (s === undefined) {
    const known = (await deps.changes.get(r.changeId)) !== undefined;
    return known
      ? refuse("not-published", "the change has no published pull request")
      : refuse("change-not-found", "the change does not exist");
  }
  if (s.stage === "open") return mergeOpen(deps, r, s);
  return s.stage === "publishing" || s.stage === "abandoned"
    ? refuse("not-published", "the change has no published pull request")
    : ok(s);
}
