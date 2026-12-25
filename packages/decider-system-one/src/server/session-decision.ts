import {
  domainError,
  err,
  ok,
  validateSessionDecision,
  type DomainError,
  type Result,
  type SessionDecision,
  type Logger,
  type SessionDecisionRequest,
  type Tracer,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import { orRules, type RulesSessionDecision } from "@livespec/decider";
import type { EffortParameters } from "../domain/effort-params.ts";
import { chooseSession, type SessionChoice as Chosen } from "../domain/session-choice.ts";
import type { TierParameters } from "../domain/tier-params.ts";
import type { AskEntries } from "./ask-entries.ts";
import type { DecisionDraft, DecisionRecorder } from "./decision-events.ts";
import type { DeciderStore } from "./ports.ts";
import { sessionRequestFor } from "./requests.ts";
import {
  answeredDraft,
  choiceOfRules,
  noCandidateDraft,
  rulesDraft,
  type Reached,
  type SessionBase,
} from "./session-record.ts";
import type {
  DecisionContext,
  DecisionError,
  DecisionOutcome,
  DecisionResult,
  SessionChoice,
} from "./types.ts";
import type { WalkResult } from "./walk.ts";

type Deps = {
  store: DeciderStore;
  ask: AskEntries;
  recorder: DecisionRecorder;
  tracer: Tracer;
  logger: Logger;
};
type Rules = () => Result<RulesSessionDecision, DomainError<"no-candidate">>;
type Params = { tier: TierParameters; effort: EffortParameters };
/** What the walk keeps for the winning entry: the answer and its tier choice. */
type Walked = { answer: SessionDecision; choice: Exclude<Chosen, { kind: "invalid" }> };

export function createSessionDecision(deps: Deps) {
  const { store, ask, recorder, tracer, logger } = deps;

  /** `undefined` when the parameters are missing or cannot be read; the cause is logged. */
  async function paramsOf(ctx: DecisionContext): Promise<Params | undefined> {
    try {
      return await readParams(ctx);
    } catch (error) {
      logger.warn("decider parameters unreadable", { mode: ctx.mode, err: error });
      return undefined;
    }
  }

  async function readParams(ctx: DecisionContext): Promise<Params | undefined> {
    const read = async () => ({
      tier: await store.getTierParameters(ctx.mode),
      effort: await store.getParameters(ctx.mode),
    });
    let stored = await read();
    if (stored.tier === undefined || stored.effort === undefined) {
      await store.seed();
      stored = await read();
    }
    return stored.tier === undefined || stored.effort === undefined
      ? undefined
      : { tier: stored.tier, effort: stored.effort };
  }

  async function walkEntries(
    request: SessionDecisionRequest,
    ctx: DecisionContext,
    params: Params,
  ): Promise<WalkResult<Walked>> {
    return ask("session", (port) =>
      port.decideSession(request).then((r) => {
        if (!r.ok) return r;
        const valid = validateSessionDecision(request, r.value);
        if (!valid.ok) return err(domainError("invalid-answer", valid.error.message));
        const choice = chooseSession({
          answer: valid.value,
          request,
          tierParams: params.tier,
          effortParams: params.effort,
          emptyTier: ctx.emptyTier ?? "up",
          busyTiers: ctx.busyTiers ?? [],
        });
        if (choice.kind === "invalid") return err(domainError("invalid-answer", choice.reason));
        return ok({ answer: valid.value, choice });
      }),
    );
  }

  async function commit(
    draft: DecisionDraft,
    value: SessionChoice | undefined,
    span: { setAttribute(k: string, v: string): void },
  ): Promise<Result<DecisionOutcome<SessionChoice>, DecisionError>> {
    const stored = await recorder.commit(draft);
    span.setAttribute("decider.entry", draft.entry);
    if (!stored.ok) return err(domainError("store-failed", stored.error.message));
    if (value === undefined)
      return err(domainError("no-candidate", "no candidate could be chosen"));
    return ok({
      value,
      source: draft.entry === "rules" ? "rules" : "decider",
      entry: draft.entry,
      failedEntries: draft.failedEntries,
      recordId: stored.value.id,
    });
  }

  /** The rules decide: after every entry failed (`reached` absent) or with no tier to use. */
  function byRules(
    base: SessionBase,
    failed: readonly string[],
    reached: Reached | undefined,
    rules: Rules,
    span: { setAttribute(k: string, v: string): void },
  ) {
    const cause =
      reached === undefined
        ? domainError("unavailable", "no decider entry answered")
        : domainError("empty-tier", "there is no tier to use");
    const picked = orRules(err(cause), rules);
    if (picked.value.ok) {
      const requested = reached?.tier.requested ?? picked.value.value.requestedTier;
      const choice = choiceOfRules(picked.value.value, requested);
      return commit(rulesDraft(base, failed, choice, reached), choice, span);
    }
    return commit(noCandidateDraft(base, failed, reached), undefined, span);
  }

  async function decide(
    req: SessionDecisionRequest,
    ctx: DecisionContext,
    rules: Rules,
    span: { setAttribute(k: string, v: string): void },
  ) {
    const params = await paramsOf(ctx);
    if (params === undefined)
      return err(domainError("store-failed", "the tier or effort parameters are not available"));
    const request = sessionRequestFor(req, ctx);
    const base: SessionBase = {
      ctx,
      requestId: req.requestId,
      role: req.role,
      offeredTiers: request.offeredTiers,
      tierParams: params.tier,
      effortParams: params.effort,
      briefChars: req.brief === undefined ? 0 : JSON.stringify(req.brief).length,
    };
    const w = await walkEntries(request, ctx, params);
    if (w.value === undefined || w.entry === undefined)
      return byRules(base, w.failed, undefined, rules, span);
    const { answer, choice } = w.value;
    const reached: Reached = { entry: w.entry, effort: choice.effort, tier: choice.tier };
    if (choice.kind === "empty-tier") return byRules(base, w.failed, reached, rules, span);
    if (choice.kind === "busy-tier")
      return commit(noCandidateDraft(base, w.failed, reached), undefined, span);
    const { used } = choice.tier;
    const chosen: SessionChoice = {
      model: choice.model,
      effort: choice.effort.level,
      reason: answer.reason,
      tier: used ?? choice.tier.requested,
      requestedTier: choice.tier.requested,
      rule: choice.tier.rule,
      ...(choice.tier.tierScore === undefined ? {} : { tierScore: choice.tier.tierScore }),
    };
    const draft = answeredDraft(base, w.entry, w.failed, chosen, choice.effort, choice.tier);
    return commit(draft, chosen, span);
  }

  return (
    req: SessionDecisionRequest,
    ctx: DecisionContext,
    rules: Rules,
  ): DecisionResult<SessionChoice> =>
    traced(tracer, "deciders.session", {}, (span) => decide(req, ctx, rules, span));
}
