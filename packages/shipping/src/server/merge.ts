import type { Async, ChangeId } from "@livespec/contracts";
import type { Shipment } from "../domain/shipment.ts";
import type { ShippingDeps } from "./deps.ts";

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

/** Merges the pull request of a change; call it inside the queue of the change. */
export async function merge(_deps: ShippingDeps, _r: MergeRequest): Async<Shipment, ShipErrorCode> {
  throw new Error("not implemented");
}
