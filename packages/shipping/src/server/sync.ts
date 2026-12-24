import type { ChangeId } from "@livespec/contracts";
import type { Shipment } from "../domain/shipment.ts";
import { readApprovedHead, releaseApprovedHeads } from "./approval.ts";
import type { ApprovedHeads } from "./approved-heads.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import { land, landAgain } from "./land.ts";
import { publish } from "./publish.ts";
import { readPull } from "./read-pull.ts";
import { createReadSchedule, type ReadSchedule } from "./read-schedule.ts";
import { settleMerge, type Merging } from "./squash.ts";
import { announce } from "./write.ts";

/**
 * Runs `beforeQueue`, then one step of a change in its queue, both in one span. A throw is logged by
 * its kind only.
 */
function syncChange(
  deps: ShippingDeps,
  changeId: ChangeId,
  step: () => Promise<Shipment | undefined>,
  beforeQueue: () => Promise<void> = async () => {},
): Promise<Shipment | undefined> {
  return deps.tracer.span(
    "shipping.syncChange",
    async (span) => {
      try {
        await beforeQueue();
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
async function publishApprovals(
  deps: ShippingDeps,
  heads: ApprovedHeads,
): Promise<ReadonlySet<ChangeId>> {
  const tried = new Set<ChangeId>();
  for (const { id } of await deps.changes.inShip()) {
    const attempt = () => publish(deps, heads, id);
    const readHead = () => readApprovedHead(deps, heads, id);
    if ((await syncChange(deps, id, attempt, readHead)) !== undefined) tried.add(id);
  }
  return tried;
}

/** Ends a merge whose command is gone, and publishes the approval that waited for its end. */
async function endMerge(deps: ShippingDeps, heads: ApprovedHeads, s: Merging): Promise<Shipment> {
  const ended = await settleMerge(deps, s);
  return ended.stage === "publishing" ? ((await publish(deps, heads, s.changeId)) ?? ended) : ended;
}

/** The next step of a shipment whose merge is not recorded yet. */
async function continueMerge(
  deps: ShippingDeps,
  heads: ApprovedHeads,
  id: ChangeId,
): Promise<Shipment | undefined> {
  const s = await readRepo(deps).get(id);
  if (s?.stage === "merging") return endMerge(deps, heads, s);
  if (s?.stage === "landing") return land(deps, s);
  return s?.stage === "unrecorded" ? landAgain(deps, s) : s;
}

/** Drops the approved heads that no later attempt reads, also those no attempt came back to. */
async function releaseHeads(deps: ShippingDeps, heads: ApprovedHeads): Promise<void> {
  for (const changeId of heads.changes()) {
    await syncChange(deps, changeId, async () => {
      await releaseApprovedHeads(deps, heads, changeId);
      return undefined;
    });
  }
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
 * One synchronisation per call: approvals, unfinished stages, the pull requests that are due, then
 * the release of the approved heads that are no longer needed. The due times are kept in memory
 * between calls. A throw for one change is logged and does not stop the others.
 */
export function createSync(deps: ShippingDeps, heads: ApprovedHeads): () => Promise<void> {
  const schedule = createReadSchedule();
  return async () => {
    const tried = await publishApprovals(deps, heads);
    const unfinished = await readRepo(deps).inStages(["merging", "landing", "unrecorded"]);
    for (const { changeId } of unfinished) {
      if (!tried.has(changeId))
        await syncChange(deps, changeId, () => continueMerge(deps, heads, changeId));
    }
    const stored = await readRepo(deps).inStages(["publishing", "open"]);
    const watched = stored.filter((s) => s.pull !== undefined);
    schedule.keepOnly(new Set(watched.map((s) => s.changeId)));
    for (const s of watched) {
      if (!schedule.isDue(s, deps.clock.now())) continue;
      await syncChange(deps, s.changeId, () => readDue(deps, schedule, s.changeId));
    }
    await releaseHeads(deps, heads);
  };
}
