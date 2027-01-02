import { sqliteChangeRepositories, type PhaseExitCheck } from "@livespec/changes";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import { sqliteRepository as sqlitePacksRepository } from "@livespec/packs";
import { sqliteRequestRepositories } from "@livespec/requests";
import { errorName } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import type { EffectHandler } from "@livespec/store";
import {
  attachUnitsLifecycle,
  BASE_RUNS_EFFECT,
  createUnitsService,
  RESUME_ANSWERS_EFFECT,
  sha256Digest,
  sqliteUnitRepositories,
  unitEffectHandlers,
  type UnitsServiceDeps,
} from "@livespec/units";
import { boundBaseRunReports } from "./main-agent-messages.ts";
import { packFlowsOf } from "./changes-adapters.ts";
import { changeRefsOf } from "./change-refs.ts";
import { buildModeAdvisorOf } from "./unit-advisor.ts";
import { mainSessionReaderOf } from "./main-sessions-reader.ts";
import { requestAnswersOf, unitRequestsOf } from "./unit-requests.ts";
import { verifyRunsOf } from "./unit-verify-runs.ts";
import { unitWorkspaceOf } from "./unit-workspace.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import {
  changeFactsOf,
  changeSpecOf,
  planGatesOf,
  planLimitsOf,
  unitsExitCheckOf,
} from "./units-adapters.ts";
import {
  ClockToken,
  DeciderListToken,
  DurableDocsToken,
  EventBusToken,
  GitToken,
  IdGeneratorToken,
  LoggerToken,
  ModelPoolsToken,
  PacksToken,
  ProjectsToken,
  RepoWorkspaceToken,
  RequestsToken,
  StoreToken,
  TracerToken,
  UnitsLifecycleToken,
  UnitsToken,
  VerifyRunnerToken,
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";
import { requestUnitDepsOf } from "./request-unit-deps.ts";
import { unitReviewsOf } from "./wire-reviews.ts";

type UnitsAdapters = Pick<AppAdapters, "unitReviews" | "knownSecrets">;

/**
 * The deps object shared by the service and its lifecycle: the per-unit mutex is keyed by it.
 * Change facts come from the changes repository on the store, never from the changes service,
 * which depends on the units exit check.
 */
const UnitsDepsToken = token<UnitsServiceDeps>("UnitsDeps");

function unitsDeps(r: Resolver, a: UnitsAdapters): UnitsServiceDeps {
  const store = r.resolve(StoreToken);
  const changes = sqliteChangeRepositories(store);
  const packs = sqlitePacksRepository(store);
  const units = sqliteUnitRepositories(store);
  const projects = r.resolve(ProjectsToken);
  const requests = r.resolve(RequestsToken);
  const refs = changeRefsOf(changes, projects);
  return {
    db: store,
    repos: sqliteUnitRepositories,
    changes: changeFactsOf(changes, packFlowsOf(r.resolve(PacksToken), packs)),
    spec: changeSpecOf(changes, r.resolve(DurableDocsToken)),
    limits: planLimitsOf(changes, packs),
    gates: planGatesOf(requests),
    workspace: unitWorkspaceOf({
      refs,
      workspace: r.resolve(RepoWorkspaceToken),
      git: r.resolve(GitToken),
    }),
    verify: verifyRunsOf({
      refs,
      runner: r.resolve(VerifyRunnerToken),
      units,
      knownSecrets: a.knownSecrets,
      logger: r.resolve(LoggerToken),
    }),
    advisor: buildModeAdvisorOf({
      mains: mainSessionReaderOf(r),
      deciders: r.resolve(DeciderListToken),
      changes,
      projects,
      sessions: sqliteSessionRepository(store),
      pools: r.resolve(ModelPoolsToken),
      logger: r.resolve(LoggerToken),
    }),
    requests: unitRequestsOf({
      store,
      clock: r.resolve(ClockToken),
      requests: requestUnitDepsOf(r),
    }),
    reviews: a.unitReviews ?? unitReviewsOf(r),
    answers: requestAnswersOf(sqliteRequestRepositories(store)),
    reports: boundBaseRunReports(r),
    digest: sha256Digest,
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
  };
}

/** Binds the units service and its change-, request-, review- and unit-event lifecycle. */
export function bindUnits(registry: Registry, a: UnitsAdapters): Registry {
  return registry
    .bind(
      UnitsDepsToken,
      singleton((r) => unitsDeps(r, a)),
    )
    .bind(
      UnitsToken,
      singleton((r) => createUnitsService(r.resolve(UnitsDepsToken))),
    )
    .bind(
      UnitsLifecycleToken,
      singleton(
        (r) => ({
          stop: attachUnitsLifecycle(
            r.resolve(EventBusToken),
            r.resolve(UnitsToken),
            r.resolve(UnitsDepsToken),
          ),
        }),
        { dispose: (lifecycle) => lifecycle.stop() },
      ),
    );
}

/**
 * The handlers of the units module's effects; the units deps are resolved when an effect
 * runs, so the dispatcher (bound before the services) forms no resolution cycle.
 */
export const unitsEffectContribution: EffectHandlerContribution = {
  module: "units",
  handlers: (r) => {
    const handle =
      (kind: typeof RESUME_ANSWERS_EFFECT | typeof BASE_RUNS_EFFECT): EffectHandler =>
      (effect) =>
        unitEffectHandlers(r.resolve(UnitsDepsToken))[kind](effect);
    return {
      [RESUME_ANSWERS_EFFECT]: handle(RESUME_ANSWERS_EFFECT),
      [BASE_RUNS_EFFECT]: handle(BASE_RUNS_EFFECT),
    };
  },
};

/**
 * Subscribes the units service to change, request, review and unit events, then ends the stuck
 * episodes that are over and applies the request answers missed while it was not subscribed; an
 * app-start step.
 */
export async function startUnits(r: Resolver): Promise<void> {
  r.resolve(UnitsLifecycleToken);
  await r.resolve(UnitsToken).resumeAnswers();
}

/**
 * Sends the messages about base runs that a stop left unsent; an app-start step, after the Verify
 * runner closed the interrupted runs. A failure is logged and does not stop the start.
 */
export async function startBaseReports(r: Resolver): Promise<void> {
  try {
    await r.resolve(UnitsToken).resumeReports();
  } catch (error) {
    r.resolve(LoggerToken).warn("units base runs not resumed", { errorName: errorName(error) });
  }
}

/** The units exit check of the changes service, resolving the units service on first use. */
export function unitsExitCheck(r: Resolver): PhaseExitCheck {
  return { issues: (input) => unitsExitCheckOf(r.resolve(UnitsToken)).issues(input) };
}
