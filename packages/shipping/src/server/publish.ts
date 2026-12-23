import type { ChangeId } from "@livespec/contracts";
import type { Shipment } from "../domain/shipment.ts";
import type { ShippingDeps } from "./deps.ts";

/**
 * One attempt to publish the approved Ship gate of the change's current phase iteration. Answers
 * the shipment after the attempt, or `undefined` when there was nothing to publish. Call it
 * inside the queue of the change.
 */
export async function publish(
  _deps: ShippingDeps,
  _changeId: ChangeId,
): Promise<Shipment | undefined> {
  throw new Error("not implemented");
}
