import type { ChangeId, DomainEvent } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { sameProblem } from "../domain/problems.ts";
import { checkState, samePull } from "../domain/pull-state.ts";
import { isApprovalWaiting, type ShipProblem, type Shipment } from "../domain/shipment.ts";
import { failed } from "../domain/transitions.ts";
import {
  readRepo,
  unitRepo,
  type ShipInUnitDeps,
  type ShipmentUnit,
  type ShippingDeps,
} from "./deps.ts";

type EventDeps = Pick<ShippingDeps, "clock" | "ids">;

const baseEvent = (deps: EventDeps, s: Shipment) => ({
  id: deps.ids.next("event"),
  occurredAt: deps.clock.now(),
  projectId: s.projectId,
});

const changedEvent = (deps: EventDeps, s: Shipment): DomainEvent => ({
  ...baseEvent(deps, s),
  type: "shipment.changed",
  payload: { changeId: s.changeId, version: s.version },
});

/**
 * Whether the write of `next` over `before` is announced as `shipment.changed`: the stage or the
 * problem differs, or an approval starts or stops waiting, also though the shown reason then stays
 * the same. A difference in the pull request alone does not count.
 */
const isAnnounced = (before: Shipment, next: Shipment): boolean =>
  before.stage !== next.stage ||
  isApprovalWaiting(before) !== isApprovalWaiting(next) ||
  !sameProblem(before.problem, next.problem);

function eventsOf(deps: EventDeps, before: Shipment | undefined, next: Shipment): DomainEvent[] {
  const events: DomainEvent[] = [];
  if (before === undefined || isAnnounced(before, next)) {
    events.push(changedEvent(deps, next));
  }
  if (before?.pull !== undefined && next.pull !== undefined && !samePull(before.pull, next.pull)) {
    const { number, checks } = next.pull;
    const payload = { changeId: next.changeId, number, state: checkState(checks) };
    events.push({ ...baseEvent(deps, next), type: "pull-request.checks-changed", payload });
  }
  return events;
}

/** Publishes `shipment.changed` for a stored shipment that is shown otherwise without a write. */
export async function announce(deps: ShippingDeps, s: Shipment): Promise<void> {
  await publishAfterCommit(deps.bus, [changedEvent(deps, s)], deps.logger);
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

/** The shipment of a change that has one. */
export async function reload(deps: ShippingDeps, changeId: ChangeId): Promise<Shipment> {
  const s = await readRepo(deps).get(changeId);
  if (s === undefined) throw new Error(`change ${changeId} has no shipment`);
  return s;
}

/** The stored shipment after a write; `saved` is false when a lost race kept the write out. */
export type Written = Readonly<{ saved: boolean; shipment: Shipment }>;

/** `saveShipment` that answers the winner's shipment on a lost race. */
export async function saveOrReload(
  deps: ShippingDeps,
  before: Shipment,
  next: Shipment,
): Promise<Written> {
  const saved = await saveShipment(deps, before, next);
  return saved === "stale"
    ? { saved: false, shipment: await reload(deps, before.changeId) }
    : { saved: true, shipment: saved };
}

/** Stores and logs why a step of a `publishing` or `landing` shipment failed; a repeat does neither. */
export async function saveProblem(
  deps: ShippingDeps,
  s: Shipment,
  problem: ShipProblem,
): Promise<Shipment> {
  const next = failed(s, problem);
  if (next === s) return s;
  const { step, code } = problem;
  deps.logger.warn("shipping step failed", { changeId: s.changeId, step, code });
  return (await saveOrReload(deps, s, next)).shipment;
}
