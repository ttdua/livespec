import { isRecord, type ChangeId, type ProjectId } from "@livespec/contracts";

/** The work on the forge and the clone that follows the close of a change. */
export type ShippingEffectKind = "shipping.close-issues" | "shipping.clean-up" | "shipping.release";

/** A change that was closed or returned; also the payload of every shipping effect. */
export type Closed = Readonly<{ projectId: ProjectId; changeId: ChangeId }>;

export const isClosed = (v: unknown): v is Closed =>
  isRecord(v) && typeof v.projectId === "string" && typeof v.changeId === "string";

/** The effect of `kind` for one change; its key makes a second enqueue a no-op. */
export function shippingEffect(kind: ShippingEffectKind, { projectId, changeId }: Closed) {
  return {
    kind,
    idempotencyKey: `change:${changeId}:${kind.slice("shipping.".length)}`,
    payload: { projectId, changeId },
  };
}
