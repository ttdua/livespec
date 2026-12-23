import { shippingEffect, type Closed } from "../domain/effects.ts";
import type { Shipment } from "../domain/shipment.ts";
import { abandoned, merged } from "../domain/transitions.ts";
import { unitRepo, type ShipInUnitDeps, type ShipmentUnit } from "./deps.ts";
import { saveInUnit } from "./write.ts";

/** `merge-in-progress`: the merge may already be on the forge; nothing was written. */
export type CloseAnswer = "done" | "merge-in-progress";

async function store(
  deps: ShipInUnitDeps,
  unit: ShipmentUnit,
  before: Shipment,
  next: Shipment,
): Promise<void> {
  if (!(await saveInUnit(deps, unit, before, next))) {
    throw new Error(`shipment of change ${before.changeId} changed inside its unit`);
  }
}

const isMerging = (s: Shipment | undefined): boolean =>
  s?.stage === "merging" || s?.stage === "landing";

/**
 * Moves the shipment of a change that is recorded merged and enqueues the closing of its issues
 * and its clean-up, in the caller's unit. A change without a shipment is left alone.
 *
 * @throws when the shipment is neither `landing` nor `unrecorded`.
 */
export async function shipmentMergedInUnit(
  deps: ShipInUnitDeps,
  unit: ShipmentUnit,
  r: Closed,
): Promise<void> {
  const s = await unitRepo(deps, unit).get(r.changeId);
  if (s === undefined) return;
  await store(deps, unit, s, merged(s));
  await unit.enqueueEffect(shippingEffect("shipping.close-issues", r));
  await unit.enqueueEffect(shippingEffect("shipping.clean-up", r));
}

/**
 * Abandons the shipment of an abandoned change, if it has one, and enqueues the release of its
 * pull request and issues, in the caller's unit.
 *
 * @throws when the shipment is `merged`.
 */
export async function shipmentAbandonedInUnit(
  deps: ShipInUnitDeps,
  unit: ShipmentUnit,
  r: Closed,
): Promise<CloseAnswer> {
  const s = await unitRepo(deps, unit).get(r.changeId);
  if (isMerging(s)) return "merge-in-progress";
  if (s !== undefined && s.stage !== "abandoned") await store(deps, unit, s, abandoned(s));
  await unit.enqueueEffect(shippingEffect("shipping.release", r));
  return "done";
}

/**
 * Raises the version of the shipment of a returned change, in the caller's unit, so that a merge
 * decided before the return is not sent.
 */
export async function shipmentReturnedInUnit(
  deps: ShipInUnitDeps,
  unit: ShipmentUnit,
  r: Closed,
): Promise<CloseAnswer> {
  const s = await unitRepo(deps, unit).get(r.changeId);
  if (isMerging(s)) return "merge-in-progress";
  if (s !== undefined) await store(deps, unit, s, { ...s, version: s.version + 1 });
  return "done";
}
