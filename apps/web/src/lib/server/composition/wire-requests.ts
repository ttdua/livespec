import { sqliteChangeRepositories, type StatusSignalSource } from "@livespec/changes";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import {
  attachRequestLifecycle,
  createRequestsService,
  INPUT_EFFECT,
  requestEffectHandlers,
  sqliteRequestRepositories,
  type InUnitDeps,
  type RequestQueries,
  type RequestsServiceDeps,
} from "@livespec/requests";
import { createUserAnswers } from "@livespec/requests/user";
import {
  answerDraftsOf,
  evidenceResolverOf,
  gateStatusOf,
  mainSessionOf,
  openRequestSignalsOf,
  requestInputsOf,
  stuckRequestsOf,
} from "./requests-adapters.ts";
import {
  ClockToken,
  DialogDraftsToken,
  EventBusToken,
  IdGeneratorToken,
  InputQueueToken,
  LoggerToken,
  ReferenceSearchToken,
  RequestLifecycleToken,
  RequestsToken,
  SessionPoolToken,
  StoreToken,
  TracerToken,
  UserAnswersToken,
} from "./tokens.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import type { AppAdapters } from "./wire.ts";
import { reviewFindingsOf } from "./wire-reviews.ts";

/** The requests deps, built once and shared by the service and the user answers. */
const RequestsDepsToken = token<RequestsServiceDeps>("RequestsDeps");

/**
 * Deps to open a request inside another package's transaction; does not resolve the requests
 * service.
 */
export function requestUnitDepsOf(r: Resolver): InUnitDeps {
  return {
    repos: sqliteRequestRepositories,
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    tracer: r.resolve(TracerToken),
  };
}

/**
 * Deps of the requests service. Change facts come from the changes repository on the store, never
 * from the changes service: only the changes service depends on requests, so there is no cycle.
 */
function requestsDeps(r: Resolver, a: Pick<AppAdapters, "reviewFindings">): RequestsServiceDeps {
  const store = r.resolve(StoreToken);
  const changes = sqliteChangeRepositories(store);
  return {
    ...requestUnitDepsOf(r),
    db: store,
    evidence: evidenceResolverOf(changes, r.resolve(ReferenceSearchToken)),
    findings: a.reviewFindings ?? reviewFindingsOf(r),
    inputs: requestInputsOf(r.resolve(InputQueueToken), () => r.resolve(SessionPoolToken)),
    mainSessions: mainSessionOf(changes),
    drafts: answerDraftsOf(r.resolve(DialogDraftsToken)),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
  };
}

/** Binds the requests service, the user answers and the change-event lifecycle. */
export function bindRequests(registry: Registry, a: Pick<AppAdapters, "reviewFindings">): Registry {
  return registry
    .bind(
      RequestsDepsToken,
      singleton((r) => requestsDeps(r, a)),
    )
    .bind(
      RequestsToken,
      singleton((r) => createRequestsService(r.resolve(RequestsDepsToken))),
    )
    .bind(
      UserAnswersToken,
      singleton((r) => createUserAnswers(r.resolve(RequestsDepsToken))),
    )
    .bind(
      RequestLifecycleToken,
      singleton(
        (r) => ({
          stop: attachRequestLifecycle(r.resolve(EventBusToken), r.resolve(RequestsToken)),
        }),
        { dispose: (lifecycle) => lifecycle.stop() },
      ),
    );
}

/**
 * The handler of the requests module's Input effect; the requests deps are resolved when an
 * effect runs, so the dispatcher (bound before the services) forms no resolution cycle.
 */
export const requestsEffectContribution: EffectHandlerContribution = {
  module: "requests",
  handlers: (r) => ({
    [INPUT_EFFECT]: (effect) =>
      requestEffectHandlers(r.resolve(RequestsDepsToken))[INPUT_EFFECT](effect),
  }),
};

/** Subscribes the requests service to change events; an app-start step. */
export function startRequests(r: Resolver): void {
  r.resolve(RequestLifecycleToken);
}

/** The changes service's adapters over the requests queries. */
export function requestAdaptersOf(
  r: Resolver,
  a: Pick<AppAdapters, "gateStatus" | "stuckRequests" | "statusSignals">,
) {
  const queries: RequestQueries = r.resolve(RequestsToken);
  const signals: StatusSignalSource[] = [openRequestSignalsOf(queries), ...(a.statusSignals ?? [])];
  return {
    gates: a.gateStatus ?? gateStatusOf(queries),
    stuck:
      a.stuckRequests ??
      stuckRequestsOf({
        store: r.resolve(StoreToken),
        clock: r.resolve(ClockToken),
        requests: requestUnitDepsOf(r),
        queries,
      }),
    signals,
  };
}
