import { domainError, err, ok, type Async } from "@livespec/contracts";
import type { PullText } from "../domain/pull-text.ts";
import type { Shipment } from "../domain/shipment.ts";
import { mergeEnded } from "../domain/transitions.ts";
import type { ShippingDeps } from "./deps.ts";
import { landRead } from "./land.ts";
import { movedBy, type PullRead } from "./merged-head.ts";
import type { ShipErrorCode } from "./merge.ts";
import type { ForgeTarget } from "./ports.ts";
import { fetchPullState, logFailedRead } from "./read-pull.ts";
import { saveShipment } from "./write.ts";

/** Sent when no issue is linked: a forge may fill an empty message with the commit messages. */
const NO_ISSUE_MESSAGE = "No linked issue.";

export type Merging = Extract<Shipment, { stage: "open" | "merging" }>;

/**
 * Stores the end of a merge and lands a merged one.
 *
 * @throws when the shipment moved; it stays `merging` and a synchronisation reads the outcome.
 */
async function endMerge(deps: ShippingDeps, s: Merging, read: PullRead): Promise<Shipment> {
  const saved = await saveShipment(deps, s, movedBy(mergeEnded, s, read));
  if (saved === "stale") throw new Error(`shipment of change ${s.changeId} moved while merging`);
  return landRead(deps, saved);
}

/** Sends the one merge request of a `merging` shipment and stores its outcome. */
export async function squash(
  deps: ShippingDeps,
  target: ForgeTarget,
  s: Merging,
  text: PullText,
): Async<Shipment, ShipErrorCode> {
  const { number, headSha } = s.pull;
  const sent = await target.forge.squashMerge(target.repo, number, {
    expectedHeadSha: headSha,
    title: `${text.title} (#${number})`,
    message: text.refs === "" ? NO_ISSUE_MESSAGE : text.refs,
  });
  if (sent.ok) {
    const pull = { ...s.pull, state: "merged" } as const;
    return ok(await endMerge(deps, s, { pull, mergeSha: sent.value.sha }));
  }
  const { code } = sent.error;
  deps.logger.warn("merge request failed", { changeId: s.changeId, number, code });
  const read = await fetchPullState(deps, target, s, s.pull);
  if (!read.ok) {
    logFailedRead(deps, s.changeId, read.error.code);
    const message = "the outcome of the merge could not be read from the forge";
    return err(domainError("forge-unavailable", message, { code: read.error.code }));
  }
  const ended = await endMerge(deps, s, read.value);
  if (read.value.mergeSha !== undefined) return ok(ended);
  return err(
    code === "unavailable"
      ? domainError("forge-unavailable", "the forge did not answer the merge request", { code })
      : domainError("merge-refused", "the forge refused the merge", { code }),
  );
}

/**
 * Ends a `merging` shipment whose command is gone from what the forge says; it never sends a
 * merge request. An unreadable pull request keeps it `merging`.
 */
export async function settleMerge(deps: ShippingDeps, s: Merging): Promise<Shipment> {
  const target = await deps.forge.forProject(s.projectId);
  const read = target.ok ? await fetchPullState(deps, target.value, s, s.pull) : target;
  if (read.ok) return endMerge(deps, s, read.value);
  logFailedRead(deps, s.changeId, read.error.code);
  return s;
}
