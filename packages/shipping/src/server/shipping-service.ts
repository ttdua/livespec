import type { Async, ChangeId, ProjectId, Span } from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { ShipReason } from "../domain/reasons.ts";
import type { Shipment } from "../domain/shipment.ts";
import { readApprovedHead } from "./approval.ts";
import { createApprovedHeads } from "./approved-heads.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import { issuesOf, type ChangeIssues } from "./issues.ts";
import { merge, type MergeRequest, type ShipErrorCode } from "./merge.ts";
import { publish } from "./publish.ts";
import { signals } from "./signals.ts";
import { createSync } from "./sync.ts";

export type { MergeRequest, ShipErrorCode } from "./merge.ts";

export type ShippingService = {
  /** Publishes the latest approved Ship gate of the change when it is new. */
  publishApproved(changeId: ChangeId): Promise<void>;
  merge(r: MergeRequest): Async<Shipment, ShipErrorCode>;
  /** One synchronisation: approvals, unfinished stages, then the pull requests that are due. */
  sync(): Promise<void>;
  shipments(projectId: ProjectId): Promise<readonly Shipment[]>;
  /**
   * The open issues linked to the change and whether its merge closes them. `complete` is false
   * when the forge could not be read; the issues are then those known from the store.
   */
  issuesOf(changeId: ChangeId): Async<ChangeIssues, "change-not-found">;
  /** The status reasons of the project's changes from the store; a change without one is absent. */
  signals(projectId: ProjectId): Promise<ReadonlyMap<ChangeId, readonly ShipReason[]>>;
};

export function createShippingService(deps: ShippingDeps): ShippingService {
  const { queue, tracer } = deps;
  const heads = createApprovedHeads(deps);
  const sync = createSync(deps, heads);
  return {
    publishApproved: (changeId) =>
      tracer.span(
        "shipping.publishApproved",
        async (span: Span) => {
          await readApprovedHead(deps, heads, changeId);
          const s = await queue.run(changeId, () => publish(deps, heads, changeId));
          if (s?.problem !== undefined) span.setAttribute("error.code", s.problem.code);
        },
        { "change.id": changeId },
      ),
    merge: (r) =>
      traced(tracer, "shipping.merge", { "change.id": r.changeId }, () =>
        queue.run(r.changeId, () => merge(deps, r)),
      ),
    sync: () => tracer.span("shipping.sync", () => sync()),
    shipments: (projectId) =>
      tracer.span("shipping.shipments", () => readRepo(deps).byProject(projectId), {
        "project.id": projectId,
      }),
    issuesOf: (changeId) =>
      traced(tracer, "shipping.issuesOf", { "change.id": changeId }, () =>
        issuesOf(deps, changeId),
      ),
    signals: (projectId) =>
      tracer.span("shipping.signals", () => signals(deps, projectId), { "project.id": projectId }),
  };
}
