import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainError,
  type ForgeErrorCode,
} from "@livespec/contracts";
import { samePull, shippedPull } from "../domain/pull-state.ts";
import type { ShippedPull, Shipment } from "../domain/shipment.ts";
import { readPull as pullWasRead } from "../domain/transitions.ts";
import type { ShippingDeps } from "./deps.ts";
import { land } from "./land.ts";
import type { ForgeTarget } from "./ports.ts";
import { saveOrReload } from "./write.ts";

/** A pull request read from the forge; a merged one has its merge commit. */
export type PullRead = Readonly<{ pull: ShippedPull; mergeSha?: string }>;

/** `merge-commit-unknown`: the forge says merged but does not name the merge commit yet. */
export type PullReadErrorCode = ForgeErrorCode | "merge-commit-unknown";

/**
 * `stored` as closed, for a pull request the forge answered with `not-found` as `gone`. One stored
 * as merged stays merged and the read fails with `gone`; one stored as closed needs no other call.
 * An open one is closed only while the forge lists the open items of the repository, since the
 * access may be lost.
 */
async function goneFrom(
  { forge, repo }: ForgeTarget,
  stored: ShippedPull,
  gone: DomainError<ForgeErrorCode>,
): Async<PullRead, PullReadErrorCode> {
  if (stored.state === "merged") return err(gone);
  if (stored.state === "closed") return ok({ pull: stored });
  const items = await forge.listOpenItems(repo);
  return items.ok ? ok({ pull: { ...stored, state: "closed" } }) : items;
}

/**
 * Reads the pull request of `stored` without its checks; those of the same head are kept. One that
 * is gone from a repository the forge still lists is closed, unless it is stored as merged.
 */
export async function fetchPullState(
  deps: Pick<ShippingDeps, "clock">,
  target: ForgeTarget,
  stored: ShippedPull,
): Async<PullRead, PullReadErrorCode> {
  const pr = await target.forge.getPullRequest(target.repo, stored.number);
  if (!pr.ok) return pr.error.code === "not-found" ? goneFrom(target, stored, pr.error) : pr;
  const pull = shippedPull(pr.value, stored, deps.clock.now());
  if (pull.state !== "merged") return ok({ pull });
  const { mergeSha } = pr.value;
  return mergeSha === undefined
    ? err(domainError("merge-commit-unknown", "the forge does not name the merge commit"))
    : ok({ pull, mergeSha });
}

/** Reads the pull request of `stored` and, while it is open, its checks. */
export async function fetchPull(
  deps: Pick<ShippingDeps, "clock">,
  target: ForgeTarget,
  stored: ShippedPull,
): Async<PullRead, PullReadErrorCode> {
  const read = await fetchPullState(deps, target, stored);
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
  const fetched = target.ok ? await fetchPull(deps, target.value, s.pull) : target;
  if (!fetched.ok) {
    logFailedRead(deps, s.changeId, fetched.error.code);
    return { read: false, shipment: s };
  }
  const { pull, mergeSha } = fetched.value;
  if (pull.state !== "merged" && samePull(s.pull, pull)) return { read: true, shipment: s };
  const written = await saveOrReload(deps, s, pullWasRead(s, pull, mergeSha));
  const shipment = written.saved ? await land(deps, written.shipment) : written.shipment;
  return { read: true, shipment };
}
