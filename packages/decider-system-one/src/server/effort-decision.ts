import {
  domainError,
  err,
  ok,
  validateEffortDecision,
  type DomainError,
  type EffortDecision,
  type EffortDecisionRequest,
  type Logger,
  type Result,
  TIMELINE_MAX_EVENTS,
  type TimelineEvents,
  type Tracer,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { knownSignals } from "@livespec/decider";
import type { EffortParameters } from "../domain/effort-params.ts";
import { effortLevel } from "../domain/effort-level.ts";
import { offerableEfforts } from "../domain/offered.ts";
import { effortScore } from "../domain/effort-score.ts";
import { riskFloor } from "../domain/risk-floor.ts";
import { SESSION_RUBRIC } from "../domain/rubric.ts";
import { decideRedecision, type RedecisionOutcome } from "../domain/redecision.ts";
import type { DecisionRecord } from "../domain/records.ts";
import { decidedEvents, mergeTimeline } from "../domain/timeline.ts";
import type { EffortTrigger } from "../domain/triggers.ts";
import type { AskEntries } from "./ask-entries.ts";
import type { DecisionRecorder } from "./decision-events.ts";
import { answeredDraft, outcomeOfRecord, ruledDraft } from "./effort-record.ts";
import { inFlightKey, pendingTriggers } from "./effort-dedupe.ts";
import type { DeciderStore } from "./ports.ts";
import { effortRequestFor } from "./requests.ts";
import type {
  DecisionContext,
  DecisionError,
  DecisionOutcome,
  DecisionResult,
  EffortChoice,
} from "./types.ts";

type Deps = {
  store: DeciderStore;
  ask: AskEntries;
  recorder: DecisionRecorder;
  tracer: Tracer;
  logger: Logger;
};
type Outcome = Result<DecisionOutcome<EffortChoice>, DecisionError>;
type Draft = Parameters<DecisionRecorder["commit"]>[0];

/** A `decision-exists` conflict re-filters; this bounds a store that keeps reporting one. */
const MAX_REFILTERS = 3;

const storeFailed = (): DomainError<"store-failed"> =>
  domainError("store-failed", "the effort parameters are not available");

const keptOutcome = (level: EffortChoice["level"], reason: string): Outcome => {
  const kept: EffortChoice = { level, noop: true, reason };
  return ok({ value: kept, source: "kept", entry: "rules", failedEntries: [], recordId: "" });
};

export function createEffortDecision(deps: Deps) {
  const { store, ask, recorder, tracer, logger } = deps;
  const running = new Map<string, Promise<Outcome>>();

  /**
   * One decision per key at a time; a later caller waits, then re-filters its ids. Without a
   * session the key is the ids themselves and the store cannot dedupe, so the caller shares the
   * running decision.
   */
  async function exclusive(ctx: DecisionContext, run: () => Promise<Outcome>): Promise<Outcome> {
    if (ctx.sessionId === undefined && ctx.triggers.length === 0) return run();
    const key = inFlightKey(ctx);
    const previous = running.get(key);
    if (ctx.sessionId === undefined && previous !== undefined) return previous;
    const mine = (previous ?? Promise.resolve()).then(run, run);
    running.set(key, mine);
    try {
      return await mine;
    } finally {
      if (running.get(key) === mine) running.delete(key);
    }
  }

  async function parametersOf(ctx: DecisionContext): Promise<EffortParameters | undefined> {
    const stored = await store.getParameters(ctx.mode);
    if (stored !== undefined) return stored;
    await store.seed();
    return store.getParameters(ctx.mode);
  }

  /** What the store already knows of the batch: the latest record and the ids still to decide. */
  async function recordedOutcome(
    ctx: DecisionContext,
  ): Promise<{ readonly latest?: DecisionRecord; readonly pending: readonly EffortTrigger[] }> {
    if (ctx.sessionId === undefined || ctx.triggers.length === 0) {
      return { pending: ctx.triggers };
    }
    const ids = ctx.triggers.map((t) => t.id);
    const found = await store.findDecisionsByTriggers(ctx.sessionId, ids);
    const pending = pendingTriggers(found.decided, ctx.triggers);
    return found.latest === undefined ? { pending } : { latest: found.latest, pending };
  }

  /** Commits; a `decision-exists` conflict re-filters through `again`. */
  async function commitBatch(
    draft: Draft,
    choice: EffortChoice,
    source: DecisionOutcome<EffortChoice>["source"],
    again: () => Promise<Outcome>,
  ): Promise<Outcome> {
    const stored = await recorder.commit(draft);
    if (stored.ok) {
      const outcome: DecisionOutcome<EffortChoice> = {
        value: choice,
        source,
        entry: draft.entry,
        failedEntries: draft.failedEntries,
        recordId: stored.value.id,
      };
      return ok(outcome);
    }
    if (stored.error.code === "decision-exists") return again();
    return err(domainError("store-failed", stored.error.message));
  }

  /** The timeline of the session's own records and the caller's events; a failed read leaves the records out. */
  async function timelineOf(
    req: EffortDecisionRequest,
    ctx: DecisionContext,
  ): Promise<TimelineEvents> {
    if (ctx.sessionId === undefined) return mergeTimeline([], req.events, false);
    const read = await store
      .sessionRecords(ctx.sessionId, TIMELINE_MAX_EVENTS)
      .catch((error: unknown) => {
        logger.warn("decider session records unreadable", {
          part: "timeline",
          err: error instanceof Error ? error.name : "unknown",
        });
        return undefined;
      });
    if (read === undefined) return mergeTimeline([], req.events, false);
    return mergeTimeline(decidedEvents(read.session, read.efforts), req.events, read.truncated);
  }

  async function askBatch(
    req: EffortDecisionRequest,
    ctx: DecisionContext,
    params: EffortParameters,
    again: () => Promise<Outcome>,
  ): Promise<Outcome> {
    const request = effortRequestFor(req, ctx, await timelineOf(req, ctx));
    const base = { ctx, requestId: req.requestId, params };
    const w = await ask("effort", (port) =>
      port.decideEffort(request).then((r) => (r.ok ? validateEffortDecision(request, r.value) : r)),
    );
    if (w.value === undefined) {
      const kept: EffortChoice = {
        level: ctx.current,
        noop: true,
        reason: "every decider entry failed; the current level is kept",
      };
      return commitBatch(ruledDraft(base, w.failed, kept, false), kept, "kept", again);
    }
    const answer: EffortDecision = w.value;
    const offered = request.offeredEfforts;
    const score = effortScore(answer.probabilities, offered);
    const mapped = effortLevel({
      score,
      answered: answer.effort,
      params,
      offered,
      current: ctx.current,
    });
    const floored = riskFloor({
      level: mapped.level,
      offered,
      signals: knownSignals(ctx.riskSignals),
      probabilities: answer.riskProbabilities,
      threshold: SESSION_RUBRIC.riskThreshold,
    });
    const choice: EffortChoice = {
      level: floored.level,
      noop: floored.level === ctx.current,
      risk: floored.block,
      reason: answer.reason,
      ...(mapped.score === undefined ? {} : { score: mapped.score }),
      ...(answer.probabilities === undefined ? {} : { probabilities: answer.probabilities }),
    };
    if (w.entry === undefined) throw new Error("walk answered without naming an entry");
    const draft = answeredDraft(base, w.entry, w.failed, answer, choice);
    return commitBatch(draft, choice, "decider", again);
  }

  async function fixedBatch(
    req: EffortDecisionRequest,
    ctx: DecisionContext,
    params: EffortParameters,
    level: EffortChoice["level"],
    reason: string,
    again: () => Promise<Outcome>,
  ): Promise<Outcome> {
    const choice: EffortChoice = { level, noop: level === ctx.current, reason };
    const draft = ruledDraft({ ctx, requestId: req.requestId, params }, [], choice, true);
    return commitBatch(draft, choice, "rules", again);
  }

  /** Decides the ids of the batch the store does not know; the latest record when none is left. */
  async function decideBatch(
    req: EffortDecisionRequest,
    ctx: DecisionContext,
    policy: Exclude<RedecisionOutcome, { action: "keep" }>,
    attempt: number,
  ): Promise<Outcome> {
    const { latest, pending } = await recordedOutcome(ctx);
    if (pending.length === 0 && latest !== undefined)
      return ok({ ...outcomeOfRecord(latest), replayed: true });
    if (attempt >= MAX_REFILTERS) return err(storeFailed());
    const params = await parametersOf(ctx);
    if (params === undefined) return err(storeFailed());
    const batch: DecisionContext = { ...ctx, triggers: pending };
    const again = () => decideBatch(req, ctx, policy, attempt + 1);
    return policy.action === "fixed"
      ? fixedBatch(req, batch, params, policy.level, policy.reason, again)
      : askBatch(req, batch, params, again);
  }

  return (req: EffortDecisionRequest, ctx: DecisionContext): DecisionResult<EffortChoice> =>
    traced(tracer, "deciders.effort", {}, async (span) => {
      const policy = decideRedecision({
        ...ctx,
        offered: offerableEfforts(ctx.supportedEfforts),
      });
      const result =
        policy.action === "keep"
          ? keptOutcome(ctx.current, policy.reason)
          : await exclusive(ctx, () => decideBatch(req, ctx, policy, 0));
      if (result.ok) span.setAttribute("decider.entry", result.value.entry);
      return result;
    });
}
