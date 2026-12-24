import type { ChangeId, CheckRun, ProjectId, RequestId } from "@livespec/contracts";

/** The pull request of a shipment as last read from the forge; `pushedAt` is the last push. */
export type ShippedPull = Readonly<{
  number: number;
  url: string;
  headSha: string;
  base: string;
  state: "open" | "closed" | "merged";
  checks: readonly CheckRun[];
  pushedAt: Date;
}>;

export type ShipStep = "publish" | "main-clone" | "record";

/** Why a step failed: a code and a fixed message. */
export type ShipProblem = Readonly<{ step: ShipStep; code: string; message: string }>;

/** How one change is being shipped; `version` rises with every stored write. */
export type Shipment = Readonly<{
  changeId: ChangeId;
  projectId: ProjectId;
  requestId: RequestId;
  approvedHead?: string;
  version: number;
  problem?: ShipProblem;
}> &
  (
    | Readonly<{ stage: "publishing"; pull?: ShippedPull }>
    | Readonly<{ stage: "open"; pull: ShippedPull }>
    | Readonly<{ stage: "merging"; pull: ShippedPull; approvalWaiting?: true }>
    | Readonly<{ stage: "landing" | "merged"; pull: ShippedPull; mergeSha: string }>
    | Readonly<{
        stage: "unrecorded";
        pull: ShippedPull;
        mergeSha: string;
        problem: ShipProblem;
      }>
    | Readonly<{ stage: "abandoned"; pull?: ShippedPull }>
  );

/** Whether `s` is `merging` and holds an approval newer than its merge. */
export const isApprovalWaiting = (s: Shipment): boolean =>
  s.stage === "merging" && s.approvalWaiting === true;
