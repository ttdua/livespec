import { sqliteChangeRepositories, type StatusSignalSource } from "@livespec/changes";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import {
  attachRequestLifecycle,
  createRequestsService,
  INPUT_EFFECT,
  requestEffectHandlers,
  type RequestQueries,
  type RequestsServiceDeps,
} from "@livespec/requests";
import { createUserAnswers, type UserAnswersDeps } from "@livespec/requests/user";
import { createRoleHolders, sqliteSessionRepository } from "@livespec/session-pool/server";
import { answerUnitsOf } from "./answer-checks.ts";
import { changeUnitsOf } from "./change-units.ts";
import { mainSessionReaderOf } from "./main-sessions-reader.ts";
import { openWorkOf } from "./open-work.ts";
import {
  answerDraftsOf,
  evidenceResolverOf,
  evidenceVersionsOf,
  gateStatusOf,
  mainSessionOf,
  openRequestSignalsOf,
  requestInputsOf,
  stuckRequestsOf,
} from "./requests-adapters.ts";
import { requestUnitDepsOf } from "./request-unit-deps.ts";
import { reviewedShapingsOf, shapingSessionOf } from "./reviewed-shapings.ts";
import {
  ClockToken,
  DialogDraftsToken,
  EventBusToken,
  ForgeItemsToken,
  IdGeneratorToken,
  InputQueueToken,
  LoggerToken,
  ReferenceSearchToken,
  RequestLifecycleToken,
  RequestsToken,
  SessionPoolToken,
  StoreToken,
  TracerToken,
  UnitsToken,
  UserAnswersToken,
} from "./tokens.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import type { AppAdapters } from "./wire.ts";
import { reviewFindingsOf } from "./wire-reviews.ts";
import { ShapingsDepsToken } from "./wire-shapings.ts";
import { shippingSignals } from "./wire-shipping.ts";

/** The requests deps, built once and shared by the service and the user answers. */
const RequestsDepsToken = token<RequestsServiceDeps>("RequestsDeps");

/**
 * Deps of the requests service. Change facts come from the changes repository on the store, never
 * from the changes service, and the sessions of askers and Shapings from the session repository:
 * changes and Shapings depend on requests, never the other way, so there is no cycle.
 */
function requestsDeps(r: Resolver, a: Pick<AppAdapters, "reviewFindings">): RequestsServiceDeps {
  const store = r.resolve(StoreToken);
  const changes = sqliteChangeRepositories(store);
  const holders = createRoleHolders(sqliteSessionRepository(store));
  return {
    ...requestUnitDepsOf(r),
    db: store,
    evidence: evidenceResolverOf(
      evidenceVersionsOf(changes, r.resolve(ReferenceSearchToken)),
      r.resolve(ForgeItemsToken),
    ),
    findings: a.reviewFindings ?? reviewFindingsOf(r),
    inputs: requestInputsOf(r.resolve(InputQueueToken), () => r.resolve(SessionPoolToken)),
    askers: { holderOf: async (asker) => (await holders.of(asker))?.id ?? asker },
    mainSessions: {
      ...mainSessionOf(changes, mainSessionReaderOf(r)),
      ...shapingSessionOf(holders, openWorkOf(store)),
    },
    drafts: answerDraftsOf(r.resolve(DialogDraftsToken)),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
  };
}

type AnswerAdapters = Pick<
  AppAdapters,
  "reviewFindings" | "gateConditions" | "decoratePlanApprovals" | "knownSecrets"
>;

/** Only the user answers store answers and decide a Shaping, so only they take these ports. */
function userAnswersDeps(r: Resolver, a: AnswerAdapters): UserAnswersDeps {
  return {
    ...r.resolve(RequestsDepsToken),
    answerUnits: answerUnitsOf({
      store: r.resolve(StoreToken),
      clock: r.resolve(ClockToken),
      tracer: r.resolve(TracerToken),
      ids: r.resolve(IdGeneratorToken),
      knownSecrets: a.knownSecrets,
      ...(a.decoratePlanApprovals === undefined
        ? {}
        : { decoratePlanApprovals: a.decoratePlanApprovals }),
      ...(a.reviewFindings === undefined ? {} : { reviewFindings: a.reviewFindings }),
      ...(a.gateConditions === undefined ? {} : { gateConditions: a.gateConditions }),
    }),
    reviewedShapings: reviewedShapingsOf({
      store: r.resolve(StoreToken),
      clock: r.resolve(ClockToken),
      shapings: r.resolve(ShapingsDepsToken),
    }),
  };
}

/** Binds the requests service, the user answers and the change-event lifecycle. */
export function bindRequests(registry: Registry, a: AnswerAdapters): Registry {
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
      singleton((r) => createUserAnswers(userAnswersDeps(r, a))),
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
  a: Pick<AppAdapters, "gateStatus" | "changeUnits" | "stuckRequests" | "statusSignals">,
) {
  const queries: RequestQueries = r.resolve(RequestsToken);
  const signals: StatusSignalSource[] = [
    openRequestSignalsOf(queries),
    shippingSignals(r),
    ...(a.statusSignals ?? []),
  ];
  return {
    gates: a.gateStatus ?? gateStatusOf(queries, () => r.resolve(UnitsToken)),
    units:
      a.changeUnits ??
      changeUnitsOf({
        store: r.resolve(StoreToken),
        clock: r.resolve(ClockToken),
        ids: r.resolve(IdGeneratorToken),
        requests: requestUnitDepsOf(r),
      }),
    stuck: a.stuckRequests ?? stuckRequestsOf(queries),
    signals,
  };
}
