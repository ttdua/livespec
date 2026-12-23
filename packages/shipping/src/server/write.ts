import type { DomainEvent } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { checkState, samePull } from "../domain/pull-state.ts";
import type { ShipProblem, Shipment } from "../domain/shipment.ts";
import { unitRepo, type ShipInUnitDeps, type ShipmentUnit, type ShippingDeps } from "./deps.ts";

/** Whether two problems have the same step, code and message. */
export const sameProblem = (a: ShipProblem | undefined, b: ShipProblem | undefined): boolean =>
  a?.step === b?.step && a?.code === b?.code && a?.message === b?.message;

function eventsOf(
  deps: Pick<ShippingDeps, "clock" | "ids">,
  before: Shipment | undefined,
  next: Shipment,
): DomainEvent[] {
  const base = () => ({
    id: deps.ids.next("event"),
    occurredAt: deps.clock.now(),
    projectId: next.projectId,
  });
  const events: DomainEvent[] = [];
  if (before?.stage !== next.stage || !sameProblem(before.problem, next.problem)) {
    const payload = { changeId: next.changeId, version: next.version };
    events.push({ ...base(), type: "shipment.changed", payload });
  }
  if (before?.pull !== undefined && next.pull !== undefined && !samePull(before.pull, next.pull)) {
    const { number, checks } = next.pull;
    const payload = { changeId: next.changeId, number, state: checkState(checks) };
    events.push({ ...base(), type: "pull-request.checks-changed", payload });
  }
  return events;
}

/**
 * Stores `next` over `before` (`undefined` for a new shipment) in the caller's unit and records
 * its events. `false` when the stored version is not that of `before`; nothing is written then.
 */
export async function saveInUnit(
  deps: ShipInUnitDeps,
  unit: ShipmentUnit,
  before: Shipment | undefined,
  next: Shipment,
): Promise<boolean> {
  const repo = unitRepo(deps, unit);
  if (before === undefined) {
    if ((await repo.get(next.changeId)) !== undefined) return false;
    await repo.insert(next);
  } else if (!(await repo.save(next, before.version))) return false;
  for (const event of eventsOf(deps, before, next)) unit.recordEvent(event);
  return true;
}

/**
 * `saveInUnit` in its own unit, with the events published after commit. Answers the stored
 * shipment, or `"stale"` on a lost race. `next` being `before` itself writes nothing.
 */
export async function saveShipment(
  deps: ShippingDeps,
  before: Shipment | undefined,
  next: Shipment,
): Promise<Shipment | "stale"> {
  if (next === before) return next;
  const { value: saved, events } = await transact(deps.db, deps.clock, (unit: ShipmentUnit) =>
    saveInUnit(deps, unit, before, next),
  );
  await publishAfterCommit(deps.bus, events, deps.logger);
  return saved ? next : "stale";
}
