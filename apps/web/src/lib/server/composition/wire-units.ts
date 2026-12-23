import { sqliteChangeRepositories, type PhaseExitCheck } from "@livespec/changes";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import { sqliteRepository as sqlitePacksRepository } from "@livespec/packs";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import {
  attachUnitsLifecycle,
  createUnitsService,
  sha256Digest,
  sqliteUnitRepositories,
  type UnitsServiceDeps,
} from "@livespec/units";
import { packFlowsOf } from "./changes-adapters.ts";
import { changeRefsOf } from "./change-refs.ts";
import { buildModeAdvisorOf } from "./unit-advisor.ts";
import { unitRequestsOf } from "./unit-requests.ts";
import { verifyRunsOf } from "./unit-verify-runs.ts";
import { unitWorkspaceOf } from "./unit-workspace.ts";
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
import { requestUnitDepsOf } from "./wire-requests.ts";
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
      deciders: r.resolve(DeciderListToken),
      changes,
      projects,
      sessions: sqliteSessionRepository(store),
      pools: r.resolve(ModelPoolsToken),
    }),
    requests: unitRequestsOf({
      store,
      clock: r.resolve(ClockToken),
      requests: requestUnitDepsOf(r),
    }),
    reviews: a.unitReviews ?? unitReviewsOf(r),
    digest: sha256Digest,
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
  };
}

/** Binds the units service and its change- and request-event lifecycle. */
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

/** Subscribes the units service to change and request events; an app-start step. */
export function startUnits(r: Resolver): void {
  r.resolve(UnitsLifecycleToken);
}

/** The units exit check of the changes service, resolving the units service on first use. */
export function unitsExitCheck(r: Resolver): PhaseExitCheck {
  return { issues: (input) => unitsExitCheckOf(r.resolve(UnitsToken)).issues(input) };
}
