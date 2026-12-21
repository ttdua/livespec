import type { ChangesServiceDeps } from "@livespec/changes";
import { singleton, type Registry, type Resolver } from "@livespec/di";
import {
  createShapingsService,
  shapingEffectHandlers,
  sqliteShapingRepositories,
  type ShapingReviews,
  type ShapingSignals,
} from "@livespec/shapings";
import { openRequestShapingSignals } from "./shaping-agent-adapters.ts";
import type { EffectHandlerContribution } from "./wire-effects.ts";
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
  EventBusToken,
  IdGeneratorToken,
  LoggerToken,
  PacksToken,
  ProjectForgeToken,
  RequestsToken,
  ShapingsToken,
  StoreToken,
  TracerToken,
} from "./tokens.ts";

export type ShapingAdapters = {
  shapingReviews?: ShapingReviews<AppUnit>;
  shapingSignals?: ShapingSignals;
};

/** The Shaping forge effect handlers, built when the dispatcher is created; only reviews and scouts resolve their dependencies per effect. */
export const shapingsEffectContribution: EffectHandlerContribution = {
  module: "shapings",
  handlers: (r) => shapingEffectHandlers(shapingForgeOf(r.resolve(ProjectForgeToken))),
};

/**
 * Binds the Shapings service, which activates queued Shapings on `app.settings-changed`;
 * it unsubscribes on dispose.
 */
export function bindShapings(
  registry: Registry,
  a: ShapingAdapters,
  changesDepsOf: (r: Resolver) => ChangesServiceDeps,
): Registry {
  const unsubscribers = new WeakMap<object, () => void>();
  const release = (instance: object) => unsubscribers.get(instance)?.();
  return registry.bind(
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
