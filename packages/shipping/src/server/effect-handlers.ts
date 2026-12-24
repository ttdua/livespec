import type { DomainError, ForgeIssue, ForgePort, RepoRef, Result } from "@livespec/contracts";
import type { EffectHandler } from "@livespec/store";
import { changeBranch } from "../domain/branch.ts";
import { isClosed, type ShippingEffectKind } from "../domain/effects.ts";
import { changeLabel, closingOf, linkedChanges } from "../domain/issue-links.ts";
import type { Shipment } from "../domain/shipment.ts";
import { abandoned } from "../domain/transitions.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import { findPulls } from "./find-pull.ts";
import { mayHaveIssues, openIssuesOf } from "./issues.ts";
import type { ForgeTarget, ShipChange } from "./ports.ts";
import { saveShipment } from "./write.ts";

/** One delivery of an effect: its change as it is now, and the key its comments are found by. */
type Delivery = Readonly<{ kind: ShippingEffectKind; key: string; change: ShipChange }>;

/** The value of a step, or `undefined` when its target is gone; every other failure throws. */
function doneOr<T>(r: Result<T, DomainError<string>>, op: string): T | undefined {
  if (r.ok) return r.value;
  if (r.error.code === "not-found") return undefined;
  throw new Error(`${op} failed: ${r.error.code}`);
}

/** The forge of the change's project; `undefined`, logged, when the project was removed. */
async function targetOf(
  deps: ShippingDeps,
  { kind, change }: Delivery,
): Promise<ForgeTarget | undefined> {
  const target = doneOr(await deps.forge.forProject(change.projectId), "forProject");
  if (target === undefined) {
    deps.logger.info("project of a closed change is gone", { changeId: change.id, kind });
  }
  return target;
}

/** Adds `line` to `issue` unless this effect already did. */
async function commentOnce(
  { forge, repo }: ForgeTarget,
  key: string,
  issue: ForgeIssue,
  line: string,
): Promise<void> {
  const marker = `<!-- livespec:${key}:${issue.number} -->`;
  if (issue.comments.some((c) => c.body.includes(marker))) return;
  doneOr(await forge.comment(repo, issue.number, `${line}\n\n${marker}`), "comment");
}

async function linksOf(deps: ShippingDeps, change: ShipChange) {
  const links = await deps.issueLinks.linked(change.projectId);
  return { links, linked: links.get(change.id) ?? [] };
}

/** Closes the issues of a merged change that no other open change is linked to. */
async function closeIssues(deps: ShippingDeps, delivery: Delivery): Promise<void> {
  const { change, key } = delivery;
  const { links, linked } = await linksOf(deps, change);
  const shipment = await readRepo(deps).get(change.id);
  if (shipment?.pull === undefined || !mayHaveIssues(change, linked)) return;
  const target = await targetOf(deps, delivery);
  if (target === undefined) return;
  const issues = doneOr(await openIssuesOf(target, change, linked), "openIssues") ?? [];
  const changes = await deps.changes.ofProject(change.projectId);
  for (const issue of issues) {
    if (!closingOf(issue, changes, links, change.id).closes) continue;
    const names = linkedChanges(issue, changes, links)
      .filter((c) => c.stage === "merged")
      .map((c) => c.name)
      .toSorted();
    const line = `Merged in #${shipment.pull.number}: ${names.join(", ")}.`;
    await commentOnce(target, key, issue, line);
    doneOr(await target.forge.closeIssue(target.repo, issue.number), "closeIssue");
  }
}

/** Removes the worktrees and branches of a merged change; local work that was not merged stays. */
async function cleanUp(deps: ShippingDeps, delivery: Delivery): Promise<void> {
  const { change } = delivery;
  const shipment = await readRepo(deps).get(change.id);
  if (shipment?.pull === undefined) return;
  const target = await targetOf(deps, delivery);
  if (target === undefined) return;
  const local = doneOr(
    await deps.repo.removeLocal(change.id, shipment.pull.headSha),
    "removeLocal",
  );
  if (local === "kept") {
    deps.logger.warn("local work of a merged change kept", { changeId: change.id });
  }
  doneOr(await target.forge.deleteBranch(target.repo, changeBranch(change.name)), "deleteBranch");
}

/** The shipment of an abandoned change; one that an interrupted publish left is abandoned now. */
async function abandonedShipment(
  deps: ShippingDeps,
  change: ShipChange,
): Promise<Shipment | undefined> {
  const s = await readRepo(deps).get(change.id);
  if (s?.stage !== "publishing") return s;
  const saved = await saveShipment(deps, s, abandoned(s));
  if (saved === "stale") throw new Error(`shipment of change ${change.id} moved while released`);
  return saved;
}

async function closePull(forge: ForgePort, repo: RepoRef, number: number): Promise<void> {
  doneOr(await forge.closePullRequest(repo, number), "closePullRequest");
}

/** Closes the stored pull request while it is open, then every other open one of the branch. */
async function closePulls(target: ForgeTarget, change: ShipChange, s: Shipment): Promise<void> {
  const { forge, repo } = target;
  if (s.pull !== undefined) {
    const stored = doneOr(await forge.getPullRequest(repo, s.pull.number), "getPullRequest");
    if (stored?.state === "open") await closePull(forge, repo, stored.number);
  }
  const others = doneOr(await findPulls(target, changeBranch(change.name)), "findPulls") ?? [];
  for (const { number } of others) await closePull(forge, repo, number);
}

/** Closes the pull requests of an abandoned change and takes it off its open issues. */
async function release(deps: ShippingDeps, delivery: Delivery): Promise<void> {
  const { change, key } = delivery;
  const shipment = await abandonedShipment(deps, change);
  const { linked } = await linksOf(deps, change);
  if (shipment === undefined && !mayHaveIssues(change, linked)) return;
  const target = await targetOf(deps, delivery);
  if (target === undefined) return;
  if (shipment !== undefined) await closePulls(target, change, shipment);
  const label = changeLabel(change.name);
  const issues = doneOr(await openIssuesOf(target, change, linked), "openIssues") ?? [];
  for (const issue of issues) {
    await commentOnce(target, key, issue, `Change ${change.name} was abandoned.`);
    if (!issue.labels.includes(label)) continue;
    doneOr(await target.forge.removeLabel(target.repo, issue.number, label), "removeLabel");
  }
}

/** Runs `step` for the change of an effect; a change that is gone ends the effect. */
const handler =
  (
    deps: ShippingDeps,
    kind: ShippingEffectKind,
    step: (deps: ShippingDeps, delivery: Delivery) => Promise<void>,
  ): EffectHandler =>
  async ({ payload, idempotencyKey: key }) => {
    if (!isClosed(payload)) throw new Error(`malformed payload for ${kind}`);
    const change = await deps.changes.get(payload.changeId);
    if (change === undefined) {
      deps.logger.info("closed change is gone", { changeId: payload.changeId, kind });
      return;
    }
    await step(deps, { kind, key, change });
  };

/**
 * The work after the close of a change. Every handler can be repeated, treats what is gone as
 * done, and throws the failed operation and its code so that the outbox retries. `release` waits
 * for the running publish of its change, so `deps.queue` has to be the queue of the service.
 */
export function shippingEffectHandlers(
  deps: ShippingDeps,
): Readonly<Record<ShippingEffectKind, EffectHandler>> {
  return {
    "shipping.close-issues": handler(deps, "shipping.close-issues", closeIssues),
    "shipping.clean-up": handler(deps, "shipping.clean-up", cleanUp),
    "shipping.release": handler(deps, "shipping.release", (d, delivery) =>
      d.queue.run(delivery.change.id, () => release(d, delivery)),
    ),
  };
}
