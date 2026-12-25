import type { ChangeId, DomainError, ForgeIssue, Logger, Result } from "@livespec/contracts";
import type { EffectHandler } from "@livespec/store";
import { changeBranch } from "../domain/branch.ts";
import { isClosed, shippingEffect, type ShippingEffectKind } from "../domain/effects.ts";
import { changeLabel, closingOf, linkedChanges } from "../domain/issue-links.ts";
import type { Shipment } from "../domain/shipment.ts";
import { abandoned } from "../domain/transitions.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import { findPulls, unreadableMerge } from "./find-pull.ts";
import { isGone } from "./is-gone.ts";
import { issueNumbersOf, mayHaveIssues } from "./issues.ts";
import type { ForgeTarget, ShipChange } from "./ports.ts";
import { saveShipment } from "./write.ts";

/** One delivery of an effect: its change as it is now, and the key its comments are found by. */
type Delivery = Readonly<{ kind: ShippingEffectKind; key: string; change: ShipChange }>;

/** A step that failed, by its operation and code. */
class StepFailed extends Error {
  constructor(
    readonly operation: string,
    readonly code: string,
  ) {
    super(`${operation} failed: ${code}`);
  }
}

/** What a failed step is reported as; a step whose target is gone did not fail. */
function failureOf(r: Result<unknown, DomainError<string>>, op: string): string | undefined {
  return r.ok || r.error.code === "not-found" ? undefined : `${op} failed: ${r.error.code}`;
}

/** The value of a step, or `undefined` when its target is gone; every other failure throws. */
function doneOr<T>(r: Result<T, DomainError<string>>, op: string): T | undefined {
  if (r.ok) return r.value;
  if (r.error.code === "not-found") return undefined;
  throw new StepFailed(op, r.error.code);
}

/** The value of a step; every failure throws, also `not-found`. */
function valueOf<T>(r: Result<T, DomainError<string>>, op: string): T {
  if (!r.ok) throw new StepFailed(op, r.error.code);
  return r.value;
}

/** The value of a step on one forge object, or `undefined` when that object is gone. */
async function goneOr<T>(
  target: ForgeTarget,
  r: Result<T, DomainError<string>>,
  op: string,
): Promise<T | undefined> {
  return (await isGone(target, r)) ? undefined : valueOf(r, op);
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

const markerOf = (key: string, issue: ForgeIssue): string =>
  `<!-- livespec:${key}:${issue.number} -->`;

/** Adds `line` with the markers of `keys` to `issue`, unless a comment has the marker of `key`. */
async function commentOnce(
  target: ForgeTarget,
  key: string,
  issue: ForgeIssue,
  line: string,
  keys: readonly string[] = [key],
): Promise<void> {
  const { forge, repo } = target;
  const own = markerOf(key, issue);
  if (issue.comments.some((c) => c.body.includes(own))) return;
  const markers = keys.map((k) => markerOf(k, issue)).join("\n");
  await goneOr(target, await forge.comment(repo, issue.number, `${line}\n\n${markers}`), "comment");
}

/** What was caught while the step of issue `issue` ran. */
type IssueFailure = Readonly<{ issue: number; error: unknown }>;

function warnIssueFailed(logger: Logger, changeId: ChangeId, { issue, error }: IssueFailure): void {
  const failed =
    error instanceof StepFailed
      ? { operation: error.operation, code: error.code }
      : { error: error instanceof Error ? error.name : typeof error };
  logger.warn("issue step failed", { changeId, issue, ...failed });
}

/**
 * Runs `step` for every open issue of `change`, also after one failed. Once every issue was tried,
 * each failure after the first is logged as a warning with the issue number and the failed
 * operation and code, or else the error name.
 *
 * @throws the first failure.
 */
async function forEachOpenIssue(
  logger: Logger,
  target: ForgeTarget,
  change: ShipChange,
  linked: readonly number[],
  step: (issue: ForgeIssue) => Promise<void>,
): Promise<void> {
  const numbers = valueOf(await issueNumbersOf(target, change, linked), "listOpenIssues");
  const failures: IssueFailure[] = [];
  for (const number of numbers) {
    try {
      const read = await target.forge.getIssue(target.repo, number);
      const issue = await goneOr(target, read, "getIssue");
      if (issue?.state === "open") await step(issue);
    } catch (error) {
      failures.push({ issue: number, error });
    }
  }
  const [first, ...further] = failures;
  if (first === undefined) return;
  for (const failure of further) warnIssueFailed(logger, change.id, failure);
  throw first.error instanceof Error ? first.error : new Error("issue step failed");
}

const linkedTo = async (deps: ShippingDeps, change: ShipChange): Promise<readonly number[]> =>
  (await deps.issueLinks.linked(change.projectId)).get(change.id) ?? [];

/**
 * The merged changes linked to `issue`, by name, when `change` is one of them and no open change
 * is; else none. Decided on the links and changes as they are now.
 */
async function closedBy(
  deps: ShippingDeps,
  change: ShipChange,
  issue: ForgeIssue,
): Promise<readonly ShipChange[]> {
  const links = await deps.issueLinks.linked(change.projectId);
  const changes = await deps.changes.ofProject(change.projectId);
  if (!closingOf(issue, changes, links, change.id).closes) return [];
  const mergedChanges = linkedChanges(issue, changes, links).filter((c) => c.stage === "merged");
  return mergedChanges.some((c) => c.id === change.id)
    ? mergedChanges.toSorted((a, b) => a.name.localeCompare(b.name))
    : [];
}

/**
 * Closes the issues of a merged change that no other open change is linked to. The comment carries
 * the marker of every change it names, so that their own effects do not comment again.
 */
async function closeIssues(deps: ShippingDeps, delivery: Delivery): Promise<void> {
  const { change, key } = delivery;
  const linked = await linkedTo(deps, change);
  const pull = (await readRepo(deps).get(change.id))?.pull;
  if (pull === undefined || !mayHaveIssues(change, linked)) return;
  const target = await targetOf(deps, delivery);
  if (target === undefined) return;
  await forEachOpenIssue(deps.logger, target, change, linked, async (issue) => {
    const closing = await closedBy(deps, change, issue);
    if (closing.length === 0) return;
    const line = `Merged in #${pull.number}: ${closing.map((c) => c.name).join(", ")}.`;
    const keys = closing.map(
      ({ id: changeId, projectId }) =>
        shippingEffect("shipping.close-issues", { projectId, changeId }).idempotencyKey,
    );
    await commentOnce(target, key, issue, line, keys);
    await goneOr(target, await target.forge.closeIssue(target.repo, issue.number), "closeIssue");
  });
}

/**
 * Removes the worktrees and branches of a merged change; local work that was not merged stays.
 *
 * @throws every failure of the remote and the local step, once both were tried.
 */
async function cleanUp(deps: ShippingDeps, delivery: Delivery): Promise<void> {
  const { change } = delivery;
  const shipment = await readRepo(deps).get(change.id);
  if (shipment?.pull === undefined) return;
  const target = await targetOf(deps, delivery);
  if (target === undefined) return;
  const remote = await target.forge.deleteBranch(target.repo, changeBranch(change.name));
  const local = await deps.repo.removeLocal(change.id, shipment.pull.headSha);
  if (local.ok && local.value === "kept") {
    deps.logger.warn("local work of a merged change kept", { changeId: change.id });
  }
  const failures = [failureOf(remote, "deleteBranch"), failureOf(local, "removeLocal")].filter(
    (failure) => failure !== undefined,
  );
  if (failures.length > 0) throw new Error(failures.join("; "));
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

async function closePull(target: ForgeTarget, number: number): Promise<void> {
  const closed = await target.forge.closePullRequest(target.repo, number);
  await goneOr(target, closed, "closePullRequest");
}

/** Whether pull request `number` is open; one that is gone or has an unreadable merged head is not. */
async function isOpen(target: ForgeTarget, number: number): Promise<boolean> {
  const read = await target.forge.getPullRequest(target.repo, number);
  if (!read.ok && unreadableMerge(read.error) !== undefined) return false;
  return (await goneOr(target, read, "getPullRequest"))?.state === "open";
}

/**
 * Closes the stored pull request while it is open, then every other open one of the branch. One
 * stored as merged is not read, since it stays merged.
 */
async function closePulls(target: ForgeTarget, change: ShipChange, s: Shipment): Promise<void> {
  if (s.pull !== undefined && s.pull.state !== "merged" && (await isOpen(target, s.pull.number))) {
    await closePull(target, s.pull.number);
  }
  const others = valueOf(await findPulls(target, changeBranch(change.name)), "findPulls");
  for (const { number } of others) await closePull(target, number);
}

/** Closes the pull requests of an abandoned change and takes it off its open issues. */
async function release(deps: ShippingDeps, delivery: Delivery): Promise<void> {
  const { change, key } = delivery;
  const shipment = await abandonedShipment(deps, change);
  const linked = await linkedTo(deps, change);
  if (shipment === undefined && !mayHaveIssues(change, linked)) return;
  const target = await targetOf(deps, delivery);
  if (target === undefined) return;
  if (shipment !== undefined) await closePulls(target, change, shipment);
  const label = changeLabel(change.name);
  await forEachOpenIssue(deps.logger, target, change, linked, async (issue) => {
    await commentOnce(target, key, issue, `Change ${change.name} was abandoned.`);
    if (!issue.labels.includes(label)) return;
    const removed = await target.forge.removeLabel(target.repo, issue.number, label);
    await goneOr(target, removed, "removeLabel");
  });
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
