import {
  domainError,
  err,
  ok,
  parseId,
  type Async,
  type ChangeId,
  type DomainError,
  type DomainEvent,
  type RequestId,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import { traced } from "@livespec/contracts/app";
import * as v from "valibot";
import type { ChangeFact } from "../domain/change-fact.ts";
import type { ReviewErrorCode } from "../domain/errors.ts";
import {
  serializeSubjectKey,
  type ReviewSubject,
  type Round,
  type RoundBudget,
} from "../domain/round.ts";
import { decideOpen, type OpenDecision, type OpenInput } from "../domain/rounds.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import type { ReviewRepository, StuckAnswer } from "./ports.ts";
import { runWrite, type Attempt, type Work } from "./run-command.ts";

type OpenCode = ReviewErrorCode;
type Refused = DomainError<OpenCode>;

const Text = v.pipe(v.string(), v.trim(), v.nonEmpty());
const OpenSchema = v.object({
  changeId: Text,
  subject: v.variant("kind", [
    v.object({ kind: v.literal("change") }),
    v.object({ kind: v.literal("unit"), unitId: Text }),
  ]),
  persona: v.exactOptional(Text),
  reviewerSession: Text,
  advisory: v.exactOptional(v.boolean()),
});

type OpenRequest = {
  changeId: ChangeId;
  subject: ReviewSubject;
  persona?: string;
  reviewerSession: SessionId;
  advisory: boolean;
};

const invalid = (message: string): Result<never, Refused> =>
  err(domainError("invalid-round", message));

function subjectOf(raw: v.InferOutput<typeof OpenSchema>["subject"]): ReviewSubject | undefined {
  if (raw.kind === "change") return { kind: "change" };
  const unitId = parseId("unit", raw.unitId);
  return unitId.ok ? { kind: "unit", unitId: unitId.value } : undefined;
}

function parseOpen(input: unknown): Result<OpenRequest, Refused> {
  const parsed = v.safeParse(OpenSchema, input);
  if (!parsed.success) return invalid(parsed.issues[0].message);
  const raw = parsed.output;
  const changeId = parseId("change", raw.changeId);
  const session = parseId("session", raw.reviewerSession);
  const subject = subjectOf(raw.subject);
  if (!changeId.ok || !session.ok || subject === undefined) return invalid("invalid id");
  return ok({
    changeId: changeId.value,
    subject,
    ...(raw.persona === undefined ? {} : { persona: raw.persona }),
    reviewerSession: session.value,
    advisory: raw.advisory ?? false,
  });
}

type ActiveChange = ChangeFact & { phase: NonNullable<ChangeFact["phase"]> };

async function activeChange(
  deps: ReviewsServiceDeps,
  req: OpenRequest,
): Promise<Result<ActiveChange, Refused>> {
  const change = await deps.changes.get(req.changeId);
  const phase = change?.phase;
  if (change === undefined || change.stage !== "started" || phase === undefined) {
    return err(domainError("change-not-active", `change ${req.changeId} is not active`));
  }
  if (req.subject.kind === "unit") {
    const { unitId } = req.subject;
    const units = await deps.unitFiles.of(req.changeId);
    if (!units.some((u) => u.unitId === unitId)) {
      return err(domainError("unknown-unit", `unit ${unitId} is not a unit of the change`));
    }
  }
  return ok({ ...change, phase });
}

const FRESH: RoundBudget = { budgetFrom: 1, attempt: 0 };

/** Rounds, previous-round findings and budget of one subject key. */
type SubjectState = Omit<OpenInput, "cap" | "stuckAnswer"> & { key: string };

async function subjectState(
  repo: ReviewRepository,
  req: OpenRequest,
  change: ActiveChange,
): Promise<SubjectState> {
  const subjectKey = {
    changeId: req.changeId,
    phaseId: change.phase.id,
    ...(req.subject.kind === "unit" ? { unitId: req.subject.unitId } : {}),
    ...(req.persona === undefined ? {} : { persona: req.persona }),
  };
  const key = serializeSubjectKey(subjectKey);
  const prior = await repo.roundsOfSubject(subjectKey);
  const last = prior.at(-1);
  const priorFindings = last === undefined ? [] : await repo.findingsOfRounds([last.id]);
  return { key, prior, priorFindings, budget: (await repo.budget(key)) ?? FRESH };
}

function refusalOf(d: Extract<OpenDecision, { kind: "refuse" }>): Refused {
  return domainError(d.code, `review round refused: ${d.code}`, d.details);
}

function newRound(
  deps: ReviewsServiceDeps,
  req: OpenRequest,
  facts: OpenFacts,
  number: number,
): Round {
  const { change } = facts;
  return {
    id: deps.ids.next("review"),
    projectId: change.projectId,
    changeId: req.changeId,
    phaseId: change.phase.id,
    phaseKind: change.phase.kind,
    iteration: change.phase.iteration,
    subject: req.subject,
    ...(req.persona === undefined ? {} : { persona: req.persona }),
    number,
    reviewerSession: req.reviewerSession,
    advisory: req.advisory,
    headSha: facts.head,
    state: "open",
    openedAt: deps.clock.now(),
  };
}

/** Port facts read before the unit. */
type OpenFacts = {
  change: ActiveChange;
  cap: number;
  head: string;
  /** The budget the Stuck answer belongs to. */
  budget: RoundBudget;
  stuckAnswer?: StuckAnswer;
};

type Raise = Extract<OpenDecision, { kind: "raise-stuck" }> & { subject: string };
type Opened = { kind: "opened"; round: Round } | { kind: "raise"; raise: Raise };

const sameBudget = (a: RoundBudget, b: RoundBudget): boolean =>
  a.budgetFrom === b.budgetFrom && a.attempt === b.attempt && a.stuckRequestId === b.stuckRequestId;

async function gatherOpen(
  deps: ReviewsServiceDeps,
  req: OpenRequest,
): Promise<Result<OpenFacts, Refused>> {
  const change = await activeChange(deps, req);
  if (!change.ok) return change;
  const { budget } = await subjectState(readRepo(deps), req, change.value);
  const id = budget.stuckRequestId;
  const stuckAnswer =
    id === undefined ? undefined : await deps.reviewRequests.stuckAnswer(req.changeId, id);
  const cap = await deps.limits.reviewRounds(req.changeId);
  const head = await deps.heads.head(req.changeId);
  return ok({
    change: change.value,
    cap,
    head,
    budget,
    ...(stuckAnswer === undefined ? {} : { stuckAnswer }),
  });
}

/** Decides on the subject reloaded in the unit; opens the round and saves its budget. */
function openWork(
  deps: ReviewsServiceDeps,
  req: OpenRequest,
  facts: OpenFacts,
): Work<Opened, OpenCode> {
  return async (repo): Promise<Attempt<Opened, OpenCode>> => {
    const state = await subjectState(repo, req, facts.change);
    if (!sameBudget(state.budget, facts.budget)) return "stale";
    const { cap, stuckAnswer } = facts;
    const decision = decideOpen({
      ...state,
      cap,
      ...(stuckAnswer === undefined ? {} : { stuckAnswer }),
    });
    if (decision.kind === "refuse") return err(refusalOf(decision));
    if (decision.kind === "raise-stuck") {
      return ok({
        value: { kind: "raise", raise: { ...decision, subject: state.key } },
        touched: [],
      });
    }
    const round = newRound(deps, req, facts, decision.number);
    await repo.insertRound(round);
    await repo.saveBudget(state.key, decision.budget);
    const touched = [{ changeId: round.changeId, projectId: round.projectId }];
    return ok({ value: { kind: "opened", round }, touched });
  };
}

/**
 * Raises the Stuck request after commit (idempotent by key) and stores its id on the budget it
 * was decided from; a budget moved by another opener keeps that opener's request.
 */
async function raiseStuck(
  deps: ReviewsServiceDeps,
  req: OpenRequest,
  facts: OpenFacts,
  raise: Raise,
): Promise<RequestId> {
  const requestId = await deps.reviewRequests.raiseStuck({
    projectId: facts.change.projectId,
    changeId: req.changeId,
    subject: raise.subject,
    rounds: raise.rounds,
    key: raise.key,
  });
  await runWrite<undefined, never>(deps, `review budget ${raise.subject}`, async () =>
    ok(async (repo) => {
      const stored = (await repo.budget(raise.subject)) ?? FRESH;
      if (sameBudget(stored, facts.budget)) {
        await repo.saveBudget(raise.subject, { ...raise.budget, stuckRequestId: requestId });
      }
      return ok({ value: undefined, touched: [] });
    }),
  );
  return requestId;
}

/** Opens a review round at the change head (D3, D11). */
export function openRound(deps: ReviewsServiceDeps, input: unknown): Async<Round, OpenCode> {
  const req = parseOpen(input);
  const changeId = req.ok ? req.value.changeId : "";
  return traced(deps.tracer, "reviews.openRound", { "change.id": changeId }, async () => {
    if (!req.ok) return req;
    let facts: OpenFacts | undefined;
    const opened = await runWrite(deps, `review subject of ${changeId}`, async () => {
      const gathered = await gatherOpen(deps, req.value);
      if (!gathered.ok) return gathered;
      facts = gathered.value;
      return ok(openWork(deps, req.value, gathered.value));
    });
    if (!opened.ok) return opened;
    if (opened.value.kind === "opened") return ok(opened.value.round);
    if (facts === undefined) throw new Error("openRound decided without facts");
    const requestId = await raiseStuck(deps, req.value, facts, opened.value.raise);
    return err(
      domainError("review-rounds-exhausted", "review rounds are exhausted", { requestId }),
    );
  });
}

/** Completes an open round and publishes `review.finished`. */
export function completeReview(
  deps: ReviewsServiceDeps,
  roundId: Round["id"],
  summary?: string,
): Async<Round, "round-not-found" | "round-not-open"> {
  return traced(deps.tracer, "reviews.completeReview", { "review.id": roundId }, (span) =>
    runWrite(deps, `review round ${roundId}`, async () =>
      ok(async (repo) => {
        const round = await repo.getRound(roundId);
        if (round === undefined) return err(domainError("round-not-found", "unknown round"));
        span.setAttribute("change.id", round.changeId);
        if (round.state !== "open") return err(domainError("round-not-open", "round is completed"));
        const findings = await repo.findingsOfRounds([round.id]);
        const line = summary?.trim();
        const done: Round = {
          ...round,
          state: "completed",
          ...(line === undefined || line === "" ? {} : { summary: line }),
          completedAt: deps.clock.now(),
        };
        await repo.updateRound(done);
        const touched = [{ changeId: round.changeId, projectId: round.projectId }];
        return ok({ value: done, touched, events: [finished(deps, done, findings.length)] });
      }),
    ),
  );
}

function finished(deps: ReviewsServiceDeps, round: Round, findings: number): DomainEvent {
  return {
    id: deps.ids.next("event"),
    type: "review.finished",
    occurredAt: deps.clock.now(),
    projectId: round.projectId,
    payload: {
      changeId: round.changeId,
      ...(round.subject.kind === "unit" ? { unitId: round.subject.unitId } : {}),
      phaseKind: round.phaseKind,
      ...(round.persona === undefined ? {} : { persona: round.persona }),
      round: round.number,
      findings,
    },
  };
}
