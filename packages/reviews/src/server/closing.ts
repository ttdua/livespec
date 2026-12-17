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
import { decideDisposition, type DispositionFacts } from "../domain/dispose.ts";
import type { BatchAnswer, ItemRefusal } from "../domain/errors.ts";
import type { Disposition, Finding, FindingLocation } from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import { findingIdOf } from "./findings.ts";
import type { ReviewRepository } from "./ports.ts";
import { errorNameOf, nowIso, runWrite, type Touch } from "./run-command.ts";

type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const field = (v: unknown, key: string): unknown => (isRecord(v) ? v[key] : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** Port facts of one item, read before the unit. */
type ItemFacts = Omit<DispositionFacts, "answeredUnrecorded"> & { touch: Touch };

/** A decision answered `new-change` or `shaping` whose follow-up is not yet recorded. */
const answeredUnrecorded = (f: Finding): boolean =>
  f.decisions.some(
    (d) =>
      typeof d.state === "object" &&
      (d.state.answered === "new-change" || d.state.answered === "shaping"),
  );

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
      answeredUnrecorded: answeredUnrecorded(finding),
    });
    if (decided.ok) latest.set(finding.id, close(finding, decided.value, itemFacts));
    else refused.push({ index, code: decided.error });
  }
  return { closed: [...latest.values()], refused };
}

const locationText = (loc: FindingLocation): string =>
  loc.kind === "file"
    ? `${loc.path}${loc.line === undefined ? "" : `:${loc.line}`}`
    : `${loc.ref}${loc.version === undefined ? "" : ` (version ${loc.version})`}`;

function handoffText(finding: Finding, reason: string): string {
  return [
    `Incoming finding from change ${finding.changeId}: ${finding.title}`,
    `Severity: ${finding.severity}`,
    `Location: ${locationText(finding.location)}`,
    `Evidence: ${finding.evidence}`,
    `Suggested fix: ${finding.fix}`,
    `Reason: ${reason}`,
  ].join("\n");
}

/** Enqueues the handoff Input when the target's context Input is already enqueued (D8). */
async function handOff(deps: ReviewsServiceDeps, closed: Closed): Promise<void> {
  const { finding, target } = closed;
  if (target === undefined || target.mainSession === undefined) return;
  try {
    if (!(await deps.handoff.contextDelivered(target.id))) return;
    await deps.handoff.enqueue({
      projectId: target.projectId,
      sessionId: target.mainSession,
      key: `finding:${finding.id}:handoff`,
      text: handoffText(finding, finding.disposition?.reason ?? ""),
    });
  } catch (error) {
    deps.logger.warn("reviews finding handoff not enqueued", {
      findingId: finding.id,
      changeId: target.id,
      code: "handoff-failed",
      errorName: errorNameOf(error),
    });
  }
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
): Async<BatchAnswer<Finding>, never> {
  return traced(deps.tracer, "reviews.closeFindings", { "change.id": changeId }, async () => {
    const done = await runWrite<Decided, never>(deps, `findings of ${changeId}`, async () => {
      const at = nowIso(deps);
      const facts = await Promise.all(items.map((item) => gatherItem(deps, changeId, item, at)));
      return ok(async (repo) => {
        const decided = await decideAll(repo, changeId, items, facts);
        for (const c of decided.closed) await repo.updateFinding(c.finding);
        return ok({ value: decided, touched: decided.closed.map((c) => c.touch) });
      });
    });
    if (!done.ok) throw new Error("closeFindings never refuses");
    for (const c of done.value.closed) {
      await withdrawDecisions(deps, c);
      await handOff(deps, c);
    }
    const accepted = done.value.closed.map((c) => c.finding);
    return ok({ accepted, refused: done.value.refused });
  });
}
