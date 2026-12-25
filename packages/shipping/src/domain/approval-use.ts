import type { RequestId } from "@livespec/contracts";
import type { Shipment } from "./shipment.ts";

type Unrecorded = Extract<Shipment, { stage: "unrecorded" }>;

/**
 * What an approval means for the shipment of its change. `store`: a merge is running and the
 * approval is kept for its end. `compare-head`: the branch head tells whether the approval is for
 * the merged work. `if-overtaken`: it is published only when the landing overtook it.
 */
export type ApprovalUse =
  | Readonly<{ kind: "publish" }>
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "store"; shipment: Shipment }>
  | Readonly<{ kind: "compare-head" | "if-overtaken"; shipment: Unrecorded }>;

/** What the approval `requestId` means for `stored`, the shipment of the change if it has one. */
export function approvalUse(stored: Shipment | undefined, requestId: RequestId): ApprovalUse {
  if (stored === undefined || stored.stage === "publishing") return { kind: "publish" };
  const isStored = stored.requestId === requestId;
  if (stored.stage === "unrecorded") {
    return { kind: isStored ? "if-overtaken" : "compare-head", shipment: stored };
  }
  if (isStored) return { kind: "none" };
  if (stored.stage === "open") return { kind: "publish" };
  return stored.stage === "merging" || stored.stage === "landing"
    ? { kind: "store", shipment: stored }
    : { kind: "none" };
}
