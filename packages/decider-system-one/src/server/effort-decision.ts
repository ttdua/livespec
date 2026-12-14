import {
  domainError,
  err,
  ok,
  validateEffortDecision,
  type DomainError,
  type EffortDecision,
  type EffortDecisionRequest,
  type Result,
  type Tracer,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import type { EffortParameters } from "../domain/effort-params.ts";
import { effortLevel } from "../domain/effort-level.ts";
import { effortScore } from "../domain/effort-score.ts";
import { decideRedecision } from "../domain/redecision.ts";
import type { DecisionRecord } from "../domain/records.ts";
import type { AskEntries } from "./ask-entries.ts";
import type { DecisionRecorder } from "./decision-events.ts";
import { answeredDraft, outcomeOfRecord, ruledDraft } from "./effort-record.ts";
import type { DeciderStore } from "./ports.ts";
import { effortRequestFor } from "./requests.ts";
import type {
  DecisionContext,
  DecisionError,
  DecisionOutcome,
  DecisionResult,
  EffortChoice,
} from "./types.ts";

type Deps = { store: DeciderStore; ask: AskEntries; recorder: DecisionRecorder; tracer: Tracer };
type Outcome = Result<DecisionOutcome<EffortChoice>, DecisionError>;

const storeFailed = (): DomainError<"store-failed"> =>
  domainError("store-failed", "the effort parameters are not available");

export function createEffortDecision(deps: Deps) {
  const { store, ask, recorder, tracer } = deps;
  const inFlight = new Map<string, Promise<Outcome>>();

  async function parametersOf(ctx: DecisionContext): Promise<EffortParameters | undefined> {
    const stored = await store.getParameters(ctx.mode);
    if (stored !== undefined) return stored;
    await store.seed();
    return store.getParameters(ctx.mode);
  }

  /** Commits; a `decision-exists` conflict returns the record that won. */
  async function commit(
    ctx: DecisionContext,
    draft: Parameters<DecisionRecorder["commit"]>[0],
    choice: EffortChoice,
    source: DecisionOutcome<EffortChoice>["source"],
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
    if (stored.error.code === "decision-exists") {
      const existing = await recorded(ctx);
      if (existing !== undefined) return ok(outcomeOfRecord(existing));
    }
    return err(domainError("store-failed", stored.error.message));
  }

  function recorded(ctx: DecisionContext): Promise<DecisionRecord | undefined> {
    if (ctx.sessionId === undefined || ctx.milestone === undefined)
      return Promise.resolve(undefined);
    return store
      .findDecisionsByTriggers(ctx.sessionId, [ctx.milestone.id])
      .then((found) => found.latest);
  }

  async function walkEntries(
    req: EffortDecisionRequest,
    ctx: DecisionContext,
    params: EffortParameters,
  ): Promise<Outcome> {
    const request = effortRequestFor(req, ctx);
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
      return commit(ctx, ruledDraft(base, w.failed, kept, false), kept, "kept");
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
    const choice: EffortChoice = {
      level: mapped.level,
      noop: mapped.level === ctx.current,
      reason: answer.reason,
      ...(mapped.score === undefined ? {} : { score: mapped.score }),
      ...(answer.probabilities === undefined ? {} : { probabilities: answer.probabilities }),
    };
    if (w.entry === undefined) throw new Error("walk answered without naming an entry");
    const draft = answeredDraft(base, w.entry, w.failed, answer, choice);
    return commit(ctx, draft, choice, "decider");
  }

  async function decide(req: EffortDecisionRequest, ctx: DecisionContext): Promise<Outcome> {
    const policy = decideRedecision(ctx);
    if (policy.action === "keep") {
      const kept: EffortChoice = { level: ctx.current, noop: true, reason: policy.reason };
      return ok({ value: kept, source: "kept", entry: "rules", failedEntries: [], recordId: "" });
    }
    const existing = await recorded(ctx);
    if (existing !== undefined) return ok(outcomeOfRecord(existing));
    const params = await parametersOf(ctx);
    if (params === undefined) return err(storeFailed());
    if (policy.action === "fixed") {
      const choice: EffortChoice = {
        level: policy.level,
        noop: policy.level === ctx.current,
        reason: "fix round 5 uses the highest supported level",
      };
      const draft = ruledDraft({ ctx, requestId: req.requestId, params }, [], choice, true);
      return commit(ctx, draft, choice, "rules");
    }
    return walkEntries(req, ctx, params);
  }

  // Without a session id the key is the bare milestone id and this in-flight map is the
  // only dedupe guard: the unique milestone index does not cover NULL session ids.
  const keyOf = (ctx: DecisionContext): string | undefined =>
    ctx.milestone === undefined
      ? undefined
      : ctx.sessionId === undefined
        ? ctx.milestone.id
        : `${ctx.sessionId}:${ctx.milestone.id}`;

  return (req: EffortDecisionRequest, ctx: DecisionContext): DecisionResult<EffortChoice> =>
    traced(tracer, "deciders.effort", {}, async (span) => {
      const key = keyOf(ctx);
      const pending = key === undefined ? undefined : inFlight.get(key);
      const run = pending ?? decide(req, ctx);
      if (pending === undefined && key !== undefined) {
        inFlight.set(key, run);
        void run
          .finally(() => {
            inFlight.delete(key);
          })
          .catch(() => undefined);
      }
      const result = await run;
      if (result.ok) span.setAttribute("decider.entry", result.value.entry);
      return result;
    });
}
