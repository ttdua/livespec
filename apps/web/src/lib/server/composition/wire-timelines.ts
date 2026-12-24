import { singleton, type Registry, type Resolver } from "@livespec/di";
import { createTimelineActions } from "#lib/features/timelines/server/timeline-actions.ts";
import { createTimelineService } from "#lib/features/timelines/server/timeline.service.ts";
import { createTimelineStamps } from "#lib/features/timelines/server/timeline-stamps.ts";
import {
  ChangesToken,
  DurableDocsToken,
  EventBusToken,
  FixLoopToken,
  InputQueueToken,
  LoggerToken,
  OrchestratorToken,
  PacksToken,
  RequestsToken,
  ReviewsToken,
  ScoutsToken,
  SessionPoolToken,
  ShapingSessionsToken,
  ShapingsToken,
  TimelineActionsToken,
  TimelineStampsToken,
  TimelinesToken,
  UnitsToken,
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/**
 * Binds the timelines service and actions over the module services, and the live counters;
 * disposal releases the counters' event subscriptions.
 */
export function bindTimelines(
  registry: Registry,
  a: Pick<AppAdapters, "decorateTimelineService">,
): Registry {
  return registry
    .bind(
      TimelineStampsToken,
      singleton((r) => createTimelineStamps(r.resolve(EventBusToken), crypto.randomUUID()), {
        dispose: (stamps) => stamps.dispose(),
      }),
    )
    .bind(
      TimelinesToken,
      singleton((r) => {
        const service = createTimelineService({
          changes: r.resolve(ChangesToken),
          shapings: r.resolve(ShapingsToken),
          units: r.resolve(UnitsToken),
          reviews: r.resolve(ReviewsToken),
          fixLoop: r.resolve(FixLoopToken),
          requests: r.resolve(RequestsToken),
          docs: r.resolve(DurableDocsToken),
          packs: r.resolve(PacksToken),
          pool: r.resolve(SessionPoolToken),
          scouts: r.resolve(ScoutsToken),
          inputs: r.resolve(InputQueueToken),
          orchestrator: r.resolve(OrchestratorToken),
          stamps: r.resolve(TimelineStampsToken),
          logger: r.resolve(LoggerToken),
        });
        return a.decorateTimelineService?.(service) ?? service;
      }),
    )
    .bind(
      TimelineActionsToken,
      singleton((r) =>
        createTimelineActions({
          changes: r.resolve(ChangesToken),
          shapings: r.resolve(ShapingsToken),
          pool: r.resolve(SessionPoolToken),
          shapingSessions: r.resolve(ShapingSessionsToken),
        }),
      ),
    );
}

/** Resolves the live counters so they subscribe now; events before this are not counted. An app-start step. */
export function startTimelines(scope: Resolver): void {
  scope.resolve(TimelineStampsToken);
}
