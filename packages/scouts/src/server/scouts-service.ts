import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type DomainEvent,
  type Result,
  type SessionId,
} from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact, type NewEffect } from "@livespec/store";
import { decideAbandon, decideRecord, decideSubmit } from "../domain/decide.ts";
import {
  newSurvey,
  type OpenSurvey,
  type RecordOutcome,
  type Survey,
  type SurveySubject,
} from "../domain/survey.ts";
import { readRepo, unitRepo, type ScoutsServiceDeps, type ScoutsUnit } from "./deps.ts";
import { closeEffect, deliverEffect } from "./effects.ts";
import type { SurveyRepository } from "./ports.ts";

export type ScoutsService = {
  open(r: OpenSurvey): Async<Survey, "store-failed">;
  recordFindings(
    taskId: string,
    items: readonly unknown[],
  ): Async<RecordOutcome, "survey-not-found" | "survey-closed">;
  submit(
    taskId: string,
    raw: unknown,
  ): Async<Survey, "survey-not-found" | "survey-closed" | "invalid-result">;
  reconcile(taskId: string): Promise<void>;
  reconcileOpen(): Promise<void>;
  byTask(taskId: string): Promise<Survey | undefined>;
  byId(id: SessionId): Promise<Survey | undefined>;
  listBySubject(s: SurveySubject): Promise<readonly Survey[]>;
};

/** What a command wrote: its answer, and the effects of a terminal transition. */
type Written<V> = { readonly value: V; readonly effects: readonly NewEffect[] };
type Step<V, C extends string> = Result<
  Written<V> & { changed: Survey | undefined },
  DomainError<C>
>;

const changed = (deps: ScoutsServiceDeps, survey: Survey): DomainEvent => ({
  id: deps.ids.next("event"),
  type: "scouts.changed",
  occurredAt: deps.clock.now(),
  projectId: survey.projectId,
  payload: { surveyId: survey.id, version: survey.version },
});

/**
 * Loads the survey inside one unit, lets `decide` answer, and when it changed the survey
 * records `scouts.changed` and enqueues the effects, all in that unit. Publishes after commit.
 */
async function command<V, C extends string>(
  deps: ScoutsServiceDeps,
  name: string,
  taskId: string,
  decide: (survey: Survey, repo: SurveyRepository) => Promise<Step<V, C>>,
): Async<V, C | "survey-not-found"> {
  return deps.tracer.span(`scouts.${name}`, async () => {
    const { value, events } = await transact(deps.db, deps.clock, async (uow: ScoutsUnit) => {
      const repo = unitRepo(uow);
      const survey = await repo.byTask(taskId);
      if (survey === undefined) return err(domainError("survey-not-found", "no survey for task"));
      const step = await decide(survey, repo);
      if (!step.ok) return step;
      if (step.value.changed !== undefined) uow.recordEvent(changed(deps, step.value.changed));
      for (const effect of step.value.effects) await uow.enqueueEffect(effect);
      return ok(step.value.value);
    });
    await publishAfterCommit(deps.bus, events, deps.logger);
    return value;
  });
}

const open = (deps: ScoutsServiceDeps, r: OpenSurvey): Async<Survey, "store-failed"> =>
  deps.tracer.span("scouts.open", async () => {
    let committed;
    try {
      committed = await transact(deps.db, deps.clock, async (uow: ScoutsUnit) => {
        const repo = unitRepo(uow);
        const fresh = newSurvey(r, deps.clock.now());
        if (await repo.insertIfAbsent(fresh)) {
          uow.recordEvent(changed(deps, fresh));
          return fresh;
        }
        const stored = await repo.byTask(r.taskId);
        if (stored === undefined) throw new Error("survey vanished after a conflicting insert");
        return stored;
      });
    } catch (error) {
      deps.logger.error("scout survey not stored", {
        surveyId: r.id,
        code: "store-failed",
        errorName: error instanceof Error ? error.constructor.name : typeof error,
      });
      return err(domainError("store-failed", "the survey could not be stored"));
    }
    await publishAfterCommit(deps.bus, committed.events, deps.logger);
    return ok(committed.value);
  });

const record = (deps: ScoutsServiceDeps, taskId: string, items: readonly unknown[]) =>
  command(deps, "record", taskId, async (survey, repo) => {
    const decided = decideRecord(survey, items, deps.clock.now());
    if (!decided.ok) return decided;
    const { outcome, survey: next } = decided.value;
    if (next !== undefined) {
      await repo.appendFindings(next.id, next.findings.slice(survey.findings.length));
      await repo.saveState(next);
    }
    return ok({ value: outcome, effects: [], changed: next });
  });

const submit = (deps: ScoutsServiceDeps, taskId: string, raw: unknown) =>
  command(deps, "submit", taskId, async (survey, repo) => {
    const decided = decideSubmit(survey, raw, deps.clock.now());
    if (!decided.ok) return decided;
    await repo.saveState(decided.value);
    const effects = [deliverEffect(survey.id), closeEffect(survey.id)];
    return ok({ value: decided.value, effects, changed: decided.value });
  });

/** Reads the task's sessions outside any unit, then decides inside one (D5). */
async function reconcile(deps: ScoutsServiceDeps, taskId: string): Promise<void> {
  const known = await readRepo(deps).byTask(taskId);
  if (known === undefined || known.state.kind !== "open") return;
  const sessions = await deps.sessions.ofTask({ taskId, subject: known.subject });
  const live = sessions.some((s) => ["pending", "starting", "idle", "running"].includes(s.state));
  if (live) return;
  await command(deps, "abandon", taskId, async (survey, repo) => {
    const next = decideAbandon(survey, deps.clock.now());
    if (next === undefined) return ok({ value: undefined, effects: [], changed: undefined });
    await repo.saveState(next);
    return ok({ value: undefined, effects: [deliverEffect(survey.id)], changed: next });
  });
}

const errorNameOf = (error: unknown): string =>
  error instanceof Error ? error.constructor.name : typeof error;

/** Reconciles every open survey; one failure is logged and never stops the others. */
async function reconcileOpen(deps: ScoutsServiceDeps): Promise<void> {
  for (const survey of await readRepo(deps).listOpen()) {
    try {
      await reconcile(deps, survey.taskId);
    } catch (error) {
      deps.logger.warn("scout survey reconcile failed", {
        surveyId: survey.id,
        code: "reconcile-failed",
        errorName: errorNameOf(error),
      });
    }
  }
}

export function createScoutsService(deps: ScoutsServiceDeps): ScoutsService {
  return {
    open: (r) => open(deps, r),
    recordFindings: (taskId, items) => record(deps, taskId, items),
    submit: (taskId, raw) => submit(deps, taskId, raw),
    reconcile: (taskId) => reconcile(deps, taskId),
    reconcileOpen: () => reconcileOpen(deps),
    byTask: (taskId) => readRepo(deps).byTask(taskId),
    byId: (id) => readRepo(deps).byId(id),
    listBySubject: (s) => readRepo(deps).listBySubject(s),
  };
}
