import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainError,
} from "@livespec/contracts";
import { samePull } from "../domain/pull-state.ts";
import type { ShippedPull, Shipment } from "../domain/shipment.ts";
import { readPull as pullWasRead } from "../domain/transitions.ts";
import type { ShippingDeps } from "./deps.ts";
import { landRead } from "./land.ts";
import { movedBy, pullReadOf, type PullRead, type ReadFor } from "./merged-head.ts";
import type { ForgeTarget } from "./ports.ts";
import { saveOrReload } from "./write.ts";

/**
 * `stored` as closed, for a pull request the forge answered with `not-found` as `gone`. One stored
 * as merged stays merged and the read fails with `gone`; one stored as closed needs no other call.
 * An open one is closed only while the forge lists the open items of the repository, since the
 * access may be lost.
 */
async function goneFrom(
  { forge, repo }: ForgeTarget,
  stored: ShippedPull,
  gone: DomainError<string>,
): Async<PullRead, string> {
  if (stored.state === "merged") return err(gone);
  if (stored.state === "closed") return ok({ pull: stored });
  const items = await forge.listOpenItems(repo);
  return items.ok ? ok({ pull: { ...stored, state: "closed" } }) : items;
}

/**
 * Reads the pull request of `stored` without its checks; those of the same head are kept. One that
 * is gone from a repository the forge still lists is closed, unless it is stored as merged. A merged
 * one has the head its merge commit holds. Fails with `merge-commit-unknown` while the forge says
 * merged but does not name the merge commit.
 */
export async function fetchPullState(
  deps: Pick<ShippingDeps, "clock" | "repo">,
  target: ForgeTarget,
  readFor: ReadFor,
  stored: ShippedPull,
): Async<PullRead, string> {
  const pr = await target.forge.getPullRequest(target.repo, stored.number);
  if (!pr.ok) return pr.error.code === "not-found" ? goneFrom(target, stored, pr.error) : pr;
  return pr.value.state === "merged" && pr.value.mergeSha === undefined
    ? err(domainError("merge-commit-unknown", "the forge does not name the merge commit"))
    : pullReadOf(deps, readFor, pr.value, stored);
}

/** Reads the pull request of `stored` and, while it is open, its checks. */
export async function fetchPull(
  deps: Pick<ShippingDeps, "clock" | "repo">,
  target: ForgeTarget,
  readFor: ReadFor,
  stored: ShippedPull,
): Async<PullRead, string> {
  const read = await fetchPullState(deps, target, readFor, stored);
  if (!read.ok || read.value.pull.state !== "open") return read;
  const summary = await target.forge.getChecks(target.repo, stored.number);
  if (!summary.ok) return summary;
  return ok({ pull: { ...read.value.pull, checks: summary.value.checks } });
}

export function logFailedRead(
  deps: Pick<ShippingDeps, "logger">,
  changeId: ChangeId,
  code: string,
): void {
  deps.logger.warn("pull request read failed", { changeId, code });
}

/**
 * Stores what the forge says about the pull request of a watched shipment and lands a merged one.
 * `read` is false when the forge could not be read; the stored state is kept then. Call it inside
 * the queue of the change.
 */
export async function readPull(
  deps: ShippingDeps,
  s: Shipment,
): Promise<Readonly<{ read: boolean; shipment: Shipment }>> {
  if (s.pull === undefined) return { read: false, shipment: s };
  const target = await deps.forge.forProject(s.projectId);
  const fetched = target.ok ? await fetchPull(deps, target.value, s, s.pull) : target;
  if (!fetched.ok) {
    logFailedRead(deps, s.changeId, fetched.error.code);
    return { read: false, shipment: s };
  }
  const { pull } = fetched.value;
  if (pull.state !== "merged" && samePull(s.pull, pull)) return { read: true, shipment: s };
  const written = await saveOrReload(deps, s, movedBy(pullWasRead, s, fetched.value));
  const shipment = written.saved ? await landRead(deps, written.shipment) : written.shipment;
  return { read: true, shipment };
}
