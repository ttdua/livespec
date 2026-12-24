import {
  domainError,
  err,
  ok,
  parseId,
  type Async,
  type ChangeId,
  type FindingId,
  type ReviewId,
  type SessionId,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { BatchAnswer, ItemRefusal, ItemRefusalCode } from "../domain/errors.ts";
import type { Finding, NewFinding, Verdict } from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import { route, type UnitFileSet } from "../domain/route.ts";
import { isTooLarge, MAX_BATCH_ITEMS, MAX_TEXT, tooLong } from "../domain/limits.ts";
import { isRecord, text } from "../domain/raw.ts";
import { validateFindings } from "../domain/validate-finding.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import type { ReviewRepository } from "./ports.ts";
import { nowIso, runWrite, type Touch } from "./run-command.ts";

type Indexed<T> = { index: number; value: T };

/** The refusal of a batch with more items than one call may carry. */
export const tooLarge = () =>
  err(domainError("batch-too-large", `at most ${MAX_BATCH_ITEMS} items per call`));

/** The finding id of a batch item, when it parses as one. */
export function findingIdOf(item: unknown): FindingId | undefined {
  if (!isRecord(item) || typeof item["findingId"] !== "string") return undefined;
  const parsed = parseId("finding", item["findingId"]);
  return parsed.ok ? parsed.value : undefined;
}

const touchOf = (round: Round): Touch => ({ changeId: round.changeId, projectId: round.projectId });

/** Resolves reference locations to their current version; unresolved ones are refused. */
async function withRefVersions(
  deps: ReviewsServiceDeps,
  round: Round,
  valid: readonly Indexed<NewFinding>[],
): Promise<{ ready: Indexed<NewFinding>[]; refused: ItemRefusal[] }> {
  const ready: Indexed<NewFinding>[] = [];
  const refused: ItemRefusal[] = [];
  for (const item of valid) {
    const loc = item.value.location;
    if (loc.kind === "file") {
      ready.push(item);
      continue;
    }
    const version = await deps.fixEvidence.refVersion(round.projectId, loc.ref);
    if (version === undefined) {
      const issues = [{ path: "location.ref", message: "reference does not resolve" }];
      refused.push({ index: item.index, code: "invalid-finding", issues });
    } else {
      ready.push({ ...item, value: { ...item.value, location: { ...loc, version } } });
    }
  }
  return { ready, refused };
}

function newFinding(
  deps: ReviewsServiceDeps,
  round: Round,
  item: NewFinding,
  units: readonly UnitFileSet[],
): Finding {
  const path = item.location.kind === "file" ? item.location.path : undefined;
  const routed = route({
    category: item.category,
    severity: item.severity,
    subject: round.subject,
    units,
    ...(path === undefined ? {} : { path }),
  });
  return {
    ...item,
    severity: routed.severity,
    id: deps.ids.next("finding"),
    roundId: round.id,
    changeId: round.changeId,
    route: routed.route,
    itemVersion: 1,
    verdicts: [],
    rebuttals: [],
    decisions: [],
  };
}

const byIndex = (a: ItemRefusal, b: ItemRefusal) => a.index - b.index;

/** Stores the valid findings of a batch in one unit; the round must still be open. */
export function submitFindings(
  deps: ReviewsServiceDeps,
  roundId: ReviewId,
  items: readonly unknown[],
): Async<BatchAnswer<Finding>, "round-not-found" | "round-not-open" | "batch-too-large"> {
  if (isTooLarge(items)) return Promise.resolve(tooLarge());
  return traced(deps.tracer, "reviews.submitFindings", { "review.id": roundId }, (span) =>
    runWrite(deps, `review round ${roundId}`, async () => {
      const round = await readRepo(deps).getRound(roundId);
      if (round === undefined) return err(domainError("round-not-found", "unknown round"));
      span.setAttribute("change.id", round.changeId);
      const checked = validateFindings(items);
      const resolved = await withRefVersions(deps, round, checked.valid);
      const units = resolved.ready.length === 0 ? [] : await deps.unitFiles.of(round.changeId);
      const refused = [...checked.refused, ...resolved.refused].toSorted(byIndex);
      return ok(async (repo: ReviewRepository) => {
        const current = await repo.getRound(roundId);
        if (current?.state !== "open")
          return err(domainError("round-not-open", "round is not open"));
        const accepted = resolved.ready.map((i) => newFinding(deps, current, i.value, units));
        await repo.insertFindings(accepted);
        const touched = accepted.length === 0 ? [] : [touchOf(current)];
        return ok({ value: { accepted, refused }, touched });
      });
    }),
  );
}

/** A per-item change of an open finding, or the refusal of the item. */
type ItemUpdate = (finding: Finding) => Finding;
type ParsedItem =
  | { findingId: FindingId; update: ItemUpdate }
  | { code: ItemRefusalCode; issues?: ItemRefusal["issues"] };

/**
 * Applies per-item updates to open findings in one unit. A finding of another change (when
 * `changeId` is given) is not found. Items on the same finding apply in order.
 */
export async function updateFindings(
  deps: ReviewsServiceDeps,
  what: string,
  changeId: ChangeId | undefined,
  parsed: readonly ParsedItem[],
): Promise<BatchAnswer<Finding>> {
  const done = await runWrite<BatchAnswer<Finding>, never>(deps, what, async () =>
    ok(async (repo) => {
      const latest = new Map<FindingId, Finding>();
      const refused: ItemRefusal[] = [];
      for (const [index, item] of parsed.entries()) {
        if ("code" in item) {
          refused.push({ index, code: item.code, ...(item.issues ? { issues: item.issues } : {}) });
          continue;
        }
        const finding = latest.get(item.findingId) ?? (await repo.getFinding(item.findingId));
        const code = refusalOf(finding, changeId);
        if (code !== undefined || finding === undefined) {
          refused.push({ index, code: code ?? "finding-not-found" });
          continue;
        }
        latest.set(finding.id, item.update(finding));
      }
      return ok(await saveUpdated(repo, latest, refused));
    }),
  );
  if (!done.ok) throw new Error("finding updates never refuse");
  return done.value;
}

function refusalOf(f: Finding | undefined, changeId: ChangeId | undefined) {
  if (f === undefined || (changeId !== undefined && f.changeId !== changeId)) {
    return "finding-not-found";
  }
  return f.disposition === undefined ? undefined : "finding-closed";
}

async function saveUpdated(
  repo: ReviewRepository,
  latest: ReadonlyMap<FindingId, Finding>,
  refused: ItemRefusal[],
) {
  const accepted = [...latest.values()];
  const touched: Touch[] = [];
  const rounds = new Map<ReviewId, Round | undefined>();
  for (const f of accepted) {
    await repo.updateFinding(f);
    if (!rounds.has(f.roundId)) rounds.set(f.roundId, await repo.getRound(f.roundId));
    const round = rounds.get(f.roundId);
    if (round !== undefined) touched.push(touchOf(round));
  }
  return { value: { accepted, refused }, touched };
}

const VERDICTS = ["confirmed", "refuted", "unclear"] as const;

function parseVerdict(item: unknown, sessionId: SessionId, at: string): ParsedItem {
  const findingId = findingIdOf(item);
  if (findingId === undefined || !isRecord(item)) return { code: "finding-not-found" };
  const verdict = VERDICTS.find((x) => x === item["verdict"]);
  const reason = text(item["reason"]);
  const issues = tooLong("reason", reason, MAX_TEXT);
  if (verdict === undefined || reason === undefined || issues.length > 0) {
    return { code: "invalid-verdict", ...(issues.length > 0 ? { issues } : {}) };
  }
  const entry: Verdict = { verdict, reason, sessionId, at };
  return { findingId, update: (f) => ({ ...f, verdicts: [...f.verdicts, entry] }) };
}

/** Records verdicts; the latest per finding wins and the history is kept. */
export function submitVerdicts(
  deps: ReviewsServiceDeps,
  sessionId: SessionId,
  items: readonly unknown[],
): Async<BatchAnswer<Finding>, "batch-too-large"> {
  if (isTooLarge(items)) return Promise.resolve(tooLarge());
  return traced(
    deps.tracer,
    "reviews.submitVerdicts",
    { "session.id": sessionId },
    async (span) => {
      const at = nowIso(deps);
      const parsed = items.map((item) => parseVerdict(item, sessionId, at));
      const answer = await updateFindings(deps, "review verdicts", undefined, parsed);
      const changeId = answer.accepted[0]?.changeId;
      if (changeId !== undefined) span.setAttribute("change.id", changeId);
      return ok(answer);
    },
  );
}

function parseRebuttal(item: unknown, at: string): ParsedItem {
  const findingId = findingIdOf(item);
  if (findingId === undefined || !isRecord(item)) return { code: "finding-not-found" };
  const evidence = text(item["evidence"]);
  const issues = tooLong("evidence", evidence, MAX_TEXT);
  if (evidence === undefined || issues.length > 0) {
    return { code: "invalid-rebuttal", ...(issues.length > 0 ? { issues } : {}) };
  }
  return { findingId, update: (f) => ({ ...f, rebuttals: [...f.rebuttals, { evidence, at }] }) };
}

/** Records rebuttals of the change's findings; evidence only, never closes. */
export function rebutFindings(
  deps: ReviewsServiceDeps,
  changeId: ChangeId,
  items: readonly unknown[],
): Async<BatchAnswer<Finding>, "batch-too-large"> {
  if (isTooLarge(items)) return Promise.resolve(tooLarge());
  return traced(deps.tracer, "reviews.rebutFindings", { "change.id": changeId }, async () => {
    const at = nowIso(deps);
    const parsed = items.map((item) => parseRebuttal(item, at));
    return ok(await updateFindings(deps, "review rebuttals", changeId, parsed));
  });
}
