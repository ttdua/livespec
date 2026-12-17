import {
  ok,
  parseId,
  type Async,
  type ChangeId,
  type FindingId,
  type RequestId,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { ChangeFact } from "../domain/change-fact.ts";
import { decideDisposition, dispositionIssues, type DispositionFacts } from "../domain/dispose.ts";
import { isTooLarge } from "../domain/limits.ts";
import { field, str } from "../domain/raw.ts";
import type { BatchAnswer, ItemRefusal } from "../domain/errors.ts";
import { awaitingFollowUp } from "../domain/decision.ts";
import type { Disposition, Finding } from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import { findingIdOf, tooLarge } from "./findings.ts";
import { handOff } from "./handoff.ts";
import type { ReviewRepository } from "./ports.ts";
import { errorNameOf, nowIso, runWrite, type Touch } from "./run-command.ts";

/** Port facts of one item, read before the unit. */
type ItemFacts = Omit<DispositionFacts, "answeredUnrecorded"> & { touch: Touch };

async function fixFacts(
  deps: ReviewsServiceDeps,
  finding: Finding,
  round: Round,
  item: unknown,
): Promise<Pick<DispositionFacts, "commitVerified" | "refVersion">> {
  const evidence = field(item, "evidence");
  const commit = str(field(evidence, "commit"));
  const ref = str(field(evidence, "ref"));
  if (finding.location.kind === "file" && commit !== undefined) {
    const verified = await deps.fixEvidence.commitVerified(round.changeId, commit, round.headSha);
    return { commitVerified: verified };
  }
  if (finding.location.kind === "reference" && ref !== undefined) {
    const version = await deps.fixEvidence.refVersion(round.projectId, ref);
    return version === undefined ? {} : { refVersion: version };
  }
  return {};
}

async function targetOf(deps: ReviewsServiceDeps, item: unknown): Promise<ChangeFact | undefined> {
  if (field(item, "kind") !== "moved-to-change") return undefined;
  const id = parseId("change", str(field(item, "changeId")) ?? "");
  return id.ok ? deps.changes.get(id.value) : undefined;
}

/** `undefined` when the item names no stored finding of the change. */
async function gatherItem(
  deps: ReviewsServiceDeps,
  changeId: ChangeId,
  item: unknown,
  at: string,
): Promise<ItemFacts | undefined> {
  const repo = readRepo(deps);
  const id = findingIdOf(item);
  const finding = id === undefined ? undefined : await repo.getFinding(id);
  if (finding?.changeId !== changeId) return undefined;
  const round = await repo.getRound(finding.roundId);
  if (round === undefined) return undefined;
  const target = await targetOf(deps, item);
  return {
    at,
    originChangeId: changeId,
    originProjectId: round.projectId,
    touch: { changeId, projectId: round.projectId },
    ...(target === undefined ? {} : { targetChange: target }),
    ...(await fixFacts(deps, finding, round, item)),
  };
}

/** A finding closed in this call, with what runs after commit. */
type Closed = {
  finding: Finding;
  touch: Touch;
  withdraw: readonly RequestId[];
  target?: ChangeFact;
};

function close(finding: Finding, disposition: Disposition, facts: ItemFacts): Closed {
  const pending = finding.decisions.filter((d) => d.state === "pending").map((d) => d.requestId);
  const target = disposition.kind === "moved-to-change" ? facts.targetChange : undefined;
  return {
    finding: { ...finding, disposition, itemVersion: finding.itemVersion + 1 },
    touch: facts.touch,
    withdraw: disposition.kind === "fixed" ? pending : [],
    ...(target === undefined ? {} : { target }),
  };
}

type Decided = { closed: Closed[]; refused: ItemRefusal[] };

/** The field issues behind an `invalid-disposition` refusal. */
function issuesOf(code: ItemRefusal["code"], item: unknown): Pick<ItemRefusal, "issues"> {
  const issues = code === "invalid-disposition" ? dispositionIssues(item) : [];
  return issues.length > 0 ? { issues } : {};
}

/** Decides every item on the findings reloaded in the unit; items apply in order. */
async function decideAll(
  repo: ReviewRepository,
  changeId: ChangeId,
  items: readonly unknown[],
  facts: readonly (ItemFacts | undefined)[],
): Promise<Decided> {
  const latest = new Map<FindingId, Closed>();
  const refused: ItemRefusal[] = [];
  for (const [index, item] of items.entries()) {
    const id = findingIdOf(item);
    const known = id === undefined ? undefined : latest.get(id)?.finding;
    const finding = known ?? (id === undefined ? undefined : await repo.getFinding(id));
    const itemFacts = facts[index];
    if (finding?.changeId !== changeId || itemFacts === undefined) {
      refused.push({ index, code: "finding-not-found" });
      continue;
    }
    const decided = decideDisposition(finding, item, {
      ...itemFacts,
      answeredUnrecorded: awaitingFollowUp(finding) !== undefined,
    });
    if (decided.ok) latest.set(finding.id, close(finding, decided.value, itemFacts));
    else refused.push({ index, code: decided.error, ...issuesOf(decided.error, item) });
  }
  return { closed: [...latest.values()], refused };
}

/** Withdraws the decision requests a `fixed` disposition ended. */
async function withdrawDecisions(deps: ReviewsServiceDeps, closed: Closed): Promise<void> {
  for (const id of closed.withdraw) {
    try {
      await deps.decisions.withdraw(id, "the finding was fixed");
    } catch (error) {
      deps.logger.warn("reviews finding decision not withdrawn", {
        findingId: closed.finding.id,
        requestId: id,
        code: "withdraw-failed",
        errorName: errorNameOf(error),
      });
    }
  }
}

/** Records dispositions in one unit; withdrawals and handoffs run after commit. */
export function closeFindings(
  deps: ReviewsServiceDeps,
  changeId: ChangeId,
  items: readonly unknown[],
): Async<BatchAnswer<Finding>, "batch-too-large"> {
  if (isTooLarge(items)) return Promise.resolve(tooLarge());
  return traced(deps.tracer, "reviews.closeFindings", { "change.id": changeId }, async () => {
    const done = await runWrite<Decided, never>(deps, `findings of ${changeId}`, async () => {
      const at = nowIso(deps);
      const facts: (ItemFacts | undefined)[] = [];
      // One item after another: a call must not fan out into unbounded git processes.
      for (const item of items) facts.push(await gatherItem(deps, changeId, item, at));
      return ok(async (repo) => {
        const decided = await decideAll(repo, changeId, items, facts);
        for (const c of decided.closed) await repo.updateFinding(c.finding);
        return ok({ value: decided, touched: decided.closed.map((c) => c.touch) });
      });
    });
    if (!done.ok) throw new Error("closeFindings never refuses");
    for (const c of done.value.closed) {
      await withdrawDecisions(deps, c);
      await handOff(deps, c.finding, c.target);
    }
    const accepted = done.value.closed.map((c) => c.finding);
    return ok({ accepted, refused: done.value.refused });
  });
}
