import type { ChangeId } from "@livespec/contracts";
import type { Shipment } from "../domain/shipment.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import { land, landAgain } from "./land.ts";
import { publish } from "./publish.ts";
import { readPull } from "./read-pull.ts";
import { createReadSchedule, type ReadSchedule } from "./read-schedule.ts";
import { settleMerge, type Merging } from "./squash.ts";
import { announce } from "./write.ts";

/** Runs one step of a change in its queue and span; a throw is logged by its kind only. */
function syncChange(
  deps: ShippingDeps,
  changeId: ChangeId,
  step: () => Promise<Shipment | undefined>,
): Promise<Shipment | undefined> {
  return deps.tracer.span(
    "shipping.syncChange",
    async (span) => {
      try {
        const s = await deps.queue.run(changeId, step);
        if (s?.problem !== undefined) span.setAttribute("error.code", s.problem.code);
        return s;
      } catch (error) {
        const kind = error instanceof Error ? error.name : typeof error;
        const fields = { changeId, error: kind };
        deps.logger.error("shipping synchronisation of a change failed", fields);
        return undefined;
      }
    },
    { "change.id": changeId },
  );
}

/** Publishes new and unfinished approvals; answers the changes it tried. */
async function publishApprovals(deps: ShippingDeps): Promise<ReadonlySet<ChangeId>> {
  const tried = new Set<ChangeId>();
  for (const { id } of await deps.changes.inShip()) {
    if ((await syncChange(deps, id, () => publish(deps, id))) !== undefined) tried.add(id);
  }
  return tried;
}

/** Ends a merge whose command is gone, and publishes the approval that waited for its end. */
async function endMerge(deps: ShippingDeps, s: Merging): Promise<Shipment> {
  const ended = await settleMerge(deps, s);
  return ended.stage === "publishing" ? ((await publish(deps, s.changeId)) ?? ended) : ended;
}

/** The next step of a shipment whose merge is not recorded yet. */
async function continueMerge(deps: ShippingDeps, id: ChangeId): Promise<Shipment | undefined> {
  const s = await readRepo(deps).get(id);
  if (s?.stage === "merging") return endMerge(deps, s);
  if (s?.stage === "landing") return land(deps, s);
  return s?.stage === "unrecorded" ? landAgain(deps, s) : s;
}

async function readDue(
  deps: ShippingDeps,
  schedule: ReadSchedule,
  id: ChangeId,
): Promise<Shipment | undefined> {
  const s = await readRepo(deps).get(id);
  if (s?.stage !== "open" && s?.stage !== "publishing") return s;
  const { read, shipment } = await readPull(deps, s);
  const answersOtherwise = schedule.wasRead(shipment, read, deps.clock.now());
  if (answersOtherwise && shipment.version === s.version) await announce(deps, shipment);
  return shipment;
}

/**
 * One synchronisation per call: approvals, unfinished stages, then the pull requests that are
 * due. The due times are kept in memory between calls. A throw for one change is logged and does
 * not stop the others.
 */
export function createSync(deps: ShippingDeps): () => Promise<void> {
  const schedule = createReadSchedule();
  return async () => {
    const tried = await publishApprovals(deps);
    const unfinished = await readRepo(deps).inStages(["merging", "landing", "unrecorded"]);
    for (const { changeId } of unfinished) {
      if (!tried.has(changeId))
        await syncChange(deps, changeId, () => continueMerge(deps, changeId));
    }
    const stored = await readRepo(deps).inStages(["publishing", "open"]);
    const watched = stored.filter((s) => s.pull !== undefined);
    schedule.keepOnly(new Set(watched.map((s) => s.changeId)));
    for (const s of watched) {
      if (!schedule.isDue(s, deps.clock.now())) continue;
      await syncChange(deps, s.changeId, () => readDue(deps, schedule, s.changeId));
    }
  };
}
