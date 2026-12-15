import type { ChangesServiceDeps } from "@livespec/changes";
import type { ProjectForge } from "@livespec/mcp";
import { unavailableProjectForge } from "@livespec/mcp";
import { singleton, type Registry, type Resolver } from "@livespec/di";
import {
  createShapingsService,
  shapingEffectHandlers,
  sqliteShapingRepositories,
  type ShapingReviews,
  type ShapingSignals,
} from "@livespec/shapings";
import { createEffectDispatcher } from "@livespec/store";
import { openRequestShapingSignals } from "./shaping-agent-adapters.ts";
import {
  changeCreatorOf,
  packPinsOf,
  shapingForgeOf,
  shapingLimitOf,
  statelessShapingReviews,
  type AppUnit,
} from "./shapings-adapters.ts";
import {
  AppSettingsToken,
  ClockToken,
  EffectDispatcherToken,
  EventBusToken,
  IdGeneratorToken,
  LoggerToken,
  PacksToken,
  RequestsToken,
  ShapingsToken,
  StoreToken,
  TracerToken,
} from "./tokens.ts";

export type ShapingAdapters = {
  projectForge?: ProjectForge;
  scheduler?: Parameters<typeof createEffectDispatcher>[0]["scheduler"];
  shapingReviews?: ShapingReviews<AppUnit>;
  shapingSignals?: ShapingSignals;
};

/**
 * Binds the effects dispatcher (woken by `shaping.approved`) and the Shapings service (which
 * activates queued Shapings on `app.settings-changed`); each unsubscribes on dispose.
 */
export function bindShapings(
  registry: Registry,
  a: ShapingAdapters,
  changesDepsOf: (r: Resolver) => ChangesServiceDeps,
): Registry {
  const unsubscribers = new WeakMap<object, () => void>();
  const release = (instance: object) => unsubscribers.get(instance)?.();
  return registry
    .bind(
      EffectDispatcherToken,
      singleton(
        (r) => {
          const logger = r.resolve(LoggerToken);
          const dispatcher = createEffectDispatcher({
            db: r.resolve(StoreToken),
            handlers: shapingEffectHandlers(
              shapingForgeOf(a.projectForge ?? unavailableProjectForge),
            ),
            clock: r.resolve(ClockToken),
            onFailed: (effect) =>
              logger.error("shaping effect failed", {
                kind: effect.kind,
                key: effect.idempotencyKey,
              }),
            onError: (error) =>
              logger.error("effects dispatcher failed", {
                error: error instanceof Error ? error.name : "unknown",
              }),
            tracer: r.resolve(TracerToken),
            ...(a.scheduler === undefined ? {} : { scheduler: a.scheduler }),
          });
          const unsubscribe = r
            .resolve(EventBusToken)
            // `wake()` never rejects (store docs), so the floating promise needs no catch.
            .subscribe("shaping.approved", () => void dispatcher.wake());
          unsubscribers.set(dispatcher, unsubscribe);
          return dispatcher;
        },
        {
          dispose: async (dispatcher) => {
            release(dispatcher);
            await dispatcher.stop();
          },
        },
      ),
    )
    .bind(
      ShapingsToken,
      singleton(
        (r) => {
          const service = createShapingsService({
            db: r.resolve(StoreToken),
            dbOf: (x) => x,
            repos: sqliteShapingRepositories,
            pins: packPinsOf(r.resolve(PacksToken)),
            limit: shapingLimitOf(r.resolve(AppSettingsToken)),
            unitOf: (x) => x,
            reviews: a.shapingReviews ?? statelessShapingReviews,
            signals: a.shapingSignals ?? openRequestShapingSignals(r.resolve(RequestsToken)),
            changes: changeCreatorOf(changesDepsOf(r)),
            clock: r.resolve(ClockToken),
            ids: r.resolve(IdGeneratorToken),
            bus: r.resolve(EventBusToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          });
          const logger = r.resolve(LoggerToken);
          const unsubscribe = r.resolve(EventBusToken).subscribe("app.settings-changed", () => {
            service.activateQueued().catch((error: unknown) => {
              logger.error("activating queued shapings failed", {
                error: error instanceof Error ? error.name : "unknown",
              });
            });
          });
          unsubscribers.set(service, unsubscribe);
          return service;
        },
        { dispose: release },
      ),
    );
}
