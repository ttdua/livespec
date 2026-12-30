import {
  sqliteChangeRepositories,
  type IncomingFindings,
  type PhaseExitCheck,
} from "@livespec/changes";
import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import { sqliteRepository as sqlitePacksRepository } from "@livespec/packs";
import type { ReviewFindings } from "@livespec/requests";
import {
  attachReviewsLifecycle,
  createReviewsService,
  reviewEffectHandlers,
  sqliteReviewRepositories,
  type ReviewsServiceDeps,
} from "@livespec/reviews";
import { sqliteUnitRepositories, type UnitReviews } from "@livespec/units";
import { packFlowsOf } from "./changes-adapters.ts";
import { changeRefsOf } from "./change-refs.ts";
import { requestUnitDepsOf } from "./request-unit-deps.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import { mainSessionReaderOf, type MainSessionReader } from "./main-sessions-reader.ts";
import { findingDecisionsOf, reviewRequestsOf } from "./review-requests.ts";
import {
  changeFactsOf,
  changeHeadsOf,
  fixEvidenceOf,
  followUpWorkOf,
  handoffInputsOf,
  reviewLimitsOf,
  shapingFactsOf,
  unitFilesOf,
} from "./reviews-adapters.ts";
import {
  ChangesToken,
  ClockToken,
  EffectDispatcherToken,
  EventBusToken,
  GitToken,
  IdGeneratorToken,
  InputQueueToken,
  LoggerToken,
  MainSessionsToken,
  PacksToken,
  ProjectsToken,
  ReferenceSearchToken,
  RepoWorkspaceToken,
  RequestsToken,
  ReviewsLifecycleToken,
  ReviewsToken,
  SessionPoolToken,
  ShapingsToken,
  StoreToken,
  TracerToken,
} from "./tokens.ts";

/**
 * The deps object shared by the service, its lifecycle and its effect handlers. Every adapter
 * that reaches the changes, requests or Shapings services resolves them on first use through the
 * built scope, so no resolution cycle forms (those services depend on the reviews adapters).
 */
const ReviewsDepsToken = token<ReviewsServiceDeps>("ReviewsDeps");

/**
 * The main sessions and the pool as the reviews deps read them: resolved at each call, so that
 * building the deps neither forms a cycle nor creates the pool, until `hold` keeps the instances.
 */
function reviewsSessions(r: Resolver) {
  let mains = mainSessionReaderOf(r);
  let pool = () => r.resolve(SessionPoolToken);
  return {
    mains: { current: (id) => mains.current(id) } satisfies MainSessionReader,
    pool: () => pool(),
    /** Resolves both now, so that they still answer once disposal has begun. */
    hold(now: Resolver): void {
      mains = now.resolve(MainSessionsToken);
      const held = now.resolve(SessionPoolToken);
      pool = () => held;
    },
  };
}

const ReviewsSessionsToken = token<ReturnType<typeof reviewsSessions>>("ReviewsSessions");

function reviewsDeps(r: Resolver, late: Resolver): ReviewsServiceDeps {
  const store = r.resolve(StoreToken);
  const changes = sqliteChangeRepositories(store);
  const units = sqliteUnitRepositories(store);
  const refs = changeRefsOf(changes, r.resolve(ProjectsToken));
  const requests = () => late.resolve(RequestsToken);
  const { mains, pool } = r.resolve(ReviewsSessionsToken);
  return {
    db: store,
    repos: sqliteReviewRepositories,
    changes: changeFactsOf({
      changes,
      listing: () => late.resolve(ChangesToken),
      flows: packFlowsOf(r.resolve(PacksToken), sqlitePacksRepository(store)),
      mains,
      projects: r.resolve(ProjectsToken),
    }),
    heads: changeHeadsOf(refs, r.resolve(RepoWorkspaceToken)),
    unitFiles: unitFilesOf(units),
    fixEvidence: fixEvidenceOf({
      units,
      refs,
      git: r.resolve(GitToken),
      search: r.resolve(ReferenceSearchToken),
    }),
    limits: reviewLimitsOf(changes, sqlitePacksRepository(store)),
    reviewRequests: reviewRequestsOf({
      store,
      clock: r.resolve(ClockToken),
      requests: requestUnitDepsOf(r),
      answers: requests,
    }),
    decisions: findingDecisionsOf(requests),
    followUp: followUpWorkOf({
      changes: () => late.resolve(ChangesToken),
      shapings: () => late.resolve(ShapingsToken),
    }),
    shapings: shapingFactsOf(() => late.resolve(ShapingsToken)),
    handoff: handoffInputsOf(r.resolve(InputQueueToken), mains, pool),
    clock: r.resolve(ClockToken),
    ids: r.resolve(IdGeneratorToken),
    bus: r.resolve(EventBusToken),
    logger: r.resolve(LoggerToken),
    tracer: r.resolve(TracerToken),
  };
}

/** Binds the reviews service and its request-event lifecycle. */
export function bindReviews(registry: Registry, late: Resolver): Registry {
  return registry
    .bind(ReviewsSessionsToken, singleton(reviewsSessions))
    .bind(
      ReviewsDepsToken,
      singleton((r) => reviewsDeps(r, late)),
    )
    .bind(
      ReviewsToken,
      singleton((r) => createReviewsService(r.resolve(ReviewsDepsToken))),
    )
    .bind(
      ReviewsLifecycleToken,
      singleton(
        (r) => ({
          // The dispatcher is resolved when an answer fails, never while binding.
          stop: attachReviewsLifecycle(r.resolve(ReviewsDepsToken), () => {
            void r.resolve(EffectDispatcherToken).wake();
          }),
        }),
        { dispose: (lifecycle) => lifecycle.stop() },
      ),
    );
}

/**
 * Subscribes the reviews service to request events, then records the finding decisions answered
 * while it was not subscribed; an app-start step that runs before the effects dispatcher starts.
 */
export async function startReviews(r: Resolver): Promise<void> {
  // Resolving the singleton is the side effect: it attaches the event subscriptions (the value is unused).
  r.resolve(ReviewsLifecycleToken);
  await r.resolve(ReviewsToken).resumeDecisions();
}

type ReviewsHandlers = ReturnType<typeof reviewEffectHandlers>;

/**
 * The reviews follow-up effect handler; the reviews deps are resolved when an effect runs, so
 * the dispatcher (bound before the services) forms no resolution cycle.
 */
export const reviewsEffectContribution: EffectHandlerContribution = {
  module: "reviews",
  handlers: (r) => {
    const handlers = () => reviewEffectHandlers(r.resolve(ReviewsDepsToken));
    return {
      "reviews.follow-up": (effect) => handlers()["reviews.follow-up"](effect),
      "reviews.resume": (effect) => handlers()["reviews.resume"](effect),
      "reviews.handoff": (effect) => handlers()["reviews.handoff"](effect),
    } satisfies ReviewsHandlers;
  },
};

/** The reviews exit check of the changes service, resolving the reviews service on first use. */
export function reviewsExitCheck(r: Resolver): PhaseExitCheck {
  return { issues: (input) => r.resolve(ReviewsToken).exitCheck.issues(input) };
}

/** The review findings the requests service's gates read, resolved on first use. */
export function reviewFindingsOf(r: Resolver): ReviewFindings {
  return { ofPhase: (q) => r.resolve(ReviewsToken).reviewFindings.ofPhase(q) };
}

/** The per-unit review state the units service reads, resolved on first use. */
export function unitReviewsOf(r: Resolver): UnitReviews {
  return { ofChange: (id) => r.resolve(ReviewsToken).unitReviews.ofChange(id) };
}

/**
 * The incoming findings the changes service delivers at Start; they still answer during disposal.
 * Resolves the pool, so call it where the pool is already part of what is being built.
 */
export function incomingFindingsOf(r: Resolver): IncomingFindings {
  const reviews = r.resolve(ReviewsToken);
  r.resolve(ReviewsSessionsToken).hold(r);
  return {
    of: (changeId) => reviews.findingsForContext(changeId),
    handOver: (changeId) => reviews.handOverIncoming(changeId),
  };
}
