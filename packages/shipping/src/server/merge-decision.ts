import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type DomainError,
} from "@livespec/contracts";
import { checksVerdict, type ChecksVerdict } from "../domain/merge-checks.ts";
import type { ShippedPull, Shipment } from "../domain/shipment.ts";
import { readRepo, type ShippingDeps } from "./deps.ts";
import type { MergeRequest, ShipErrorCode } from "./merge.ts";
import { isCheckFailure, type PullRead } from "./merged-head.ts";
import type { ForgeTarget, ShipChange } from "./ports.ts";
import { fetchPull } from "./read-pull.ts";

/**
 * What the merge was allowed on; `read.mergeSha` is set when the forge already merged it, and
 * `docsInclude` are the changes of the project whose merge the docs check has seen.
 */
export type Allowed = Readonly<{
  target: ForgeTarget;
  read: PullRead;
  docsInclude: ReadonlySet<ChangeId>;
}>;

/** The changes among `shipments` that are recorded merged. */
export const recordedMerges = (shipments: readonly Shipment[]): ReadonlySet<ChangeId> =>
  new Set(shipments.filter((s) => s.stage === "merged").map((s) => s.changeId));

type Refusal = DomainError<ShipErrorCode>;

const MESSAGES = {
  "not-in-ship-phase": "the change is not in its ship phase",
  "worktree-dirty": "the change worktree has uncommitted changes",
  "pull-request-closed": "the pull request is closed",
  "base-changed": "the pull request does not target the integration branch",
  "head-moved": "the pull request, the change branch and the head you saw differ",
  "checks-failed": "a check failed",
  "checks-pending": "a check has not finished",
  "no-checks": "the pull request has no checks",
} as const;

const refusal = (code: keyof typeof MESSAGES): Refusal => domainError(code, MESSAGES[code]);

const workspaceFailed = (code: string): Refusal =>
  domainError("workspace-failed", "the change worktree or branch could not be read", { code });

const PULL_UNREADABLE = "the pull request could not be read from the forge";

const forgeUnavailable = (code: string, message = PULL_UNREADABLE): Refusal =>
  domainError("forge-unavailable", message, { code });

/**
 * The refusal for a failed read of the pull request: `workspace-failed` when its merge could not be
 * checked in the main clone, else `forge-unavailable` with `message`.
 */
export function readRefusal(error: DomainError<string>, message = PULL_UNREADABLE): Refusal {
  const { code } = error;
  return isCheckFailure(error)
    ? domainError("workspace-failed", "the merge could not be checked in the main clone", { code })
    : forgeUnavailable(code, message);
}

const phaseIncomplete = (issues: readonly unknown[]): Refusal =>
  domainError("phase-incomplete", "the change has failing exit conditions", { issues });

/** Why the change itself cannot be merged now. */
async function changeRefusal(deps: ShippingDeps, change: ShipChange): Promise<Refusal | undefined> {
  if (change.stage !== "started" || change.phase?.kind !== "ship") {
    return refusal("not-in-ship-phase");
  }
  const issues = await deps.changes.mergeIssues(change.id);
  if (!issues.ok) {
    const { code } = issues.error;
    return phaseIncomplete([{ code, message: "the exit conditions could not be read" }]);
  }
  if (issues.value.length > 0) return phaseIncomplete(issues.value);
  const clean = await deps.repo.clean(change.id);
  if (!clean.ok) return workspaceFailed(clean.error.code);
  return clean.value ? undefined : refusal("worktree-dirty");
}

function checksRefusal(verdict: ChecksVerdict, r: MergeRequest): Refusal | undefined {
  if (verdict === "ready") return undefined;
  return verdict === "no-checks" && r.withoutChecks === true ? undefined : refusal(verdict);
}

/** Why the approval of `approvedHead` does not cover the branch; without that head it covers none. */
async function approvalRefusal(
  deps: ShippingDeps,
  changeId: ChangeId,
  approvedHead: string | undefined,
): Promise<Refusal | undefined> {
  if (approvedHead === undefined) return refusal("head-moved");
  const others = await deps.repo.hasOtherCommits(changeId, approvedHead);
  if (!others.ok) return workspaceFailed(others.error.code);
  return others.value ? refusal("head-moved") : undefined;
}

/** Why the pull request, as just read, cannot be merged. */
async function pullRefusal(
  deps: ShippingDeps,
  r: MergeRequest,
  base: string,
  pull: ShippedPull,
  approvedHead: string | undefined,
): Promise<Refusal | undefined> {
  if (pull.state === "closed") return refusal("pull-request-closed");
  if (pull.base !== base) return refusal("base-changed");
  const head = await deps.repo.head(r.changeId);
  if (!head.ok) return workspaceFailed(head.error.code);
  if (pull.headSha !== head.value || pull.headSha !== r.headSha) return refusal("head-moved");
  const unapproved = await approvalRefusal(deps, r.changeId, approvedHead);
  if (unapproved !== undefined) return unapproved;
  return checksRefusal(checksVerdict(pull, deps.clock.now()), r);
}

/**
 * Decides the merge of an `open` shipment from the change, its worktree and the pull request as
 * the forge has it now. A pull request that is already merged is allowed.
 */
export async function decideMerge(
  deps: ShippingDeps,
  r: MergeRequest,
  s: Extract<Shipment, { stage: "open" | "merging" }>,
  change: ShipChange,
): Async<Allowed, ShipErrorCode> {
  const docsInclude = recordedMerges(await readRepo(deps).byProject(s.projectId));
  const blocked = await changeRefusal(deps, change);
  if (blocked !== undefined) return err(blocked);
  const target = await deps.forge.forProject(s.projectId);
  if (!target.ok) return err(forgeUnavailable(target.error.code));
  const read = await fetchPull(deps, target.value, s, s.pull);
  if (!read.ok) return err(readRefusal(read.error));
  const allowed = ok({ target: target.value, read: read.value, docsInclude });
  if (read.value.mergeSha !== undefined) return allowed;
  const { base } = target.value;
  const refused = await pullRefusal(deps, r, base, read.value.pull, s.approvedHead);
  return refused === undefined ? allowed : err(refused);
}
