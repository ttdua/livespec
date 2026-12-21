import { singleton, token, type Registry, type Resolver } from "@livespec/di";
import {
  CLOSE_EFFECT,
  createScoutsService,
  DELIVER_EFFECT,
  scoutsEffectHandlers,
  type ScoutsServiceDeps,
} from "@livespec/scouts";
import { errorName } from "@livespec/session-pool";
import { sqliteSessionRepository } from "@livespec/session-pool/server";
import type { EffectHandlerContribution } from "./wire-effects.ts";
import { scoutPortsOf } from "./scouts-adapters.ts";
import {
  ClockToken,
  EventBusToken,
  IdGeneratorToken,
  LoggerToken,
  ScoutsToken,
  StoreToken,
  TracerToken,
} from "./tokens.ts";

const ScoutsDepsToken = token<ScoutsServiceDeps>("ScoutsDeps");

/**
 * Binds the scouts service. Building it subscribes to `session.ended`: an ended scout session
 * reconciles its survey (started without awaiting, as `session.ended` is published inside the
 * session's serial chain). Every pool-facing adapter resolves its service at call time.
 */
export function bindScouts(registry: Registry): Registry {
  const unsubscribers = new WeakMap<object, () => void>();
  return registry
    .bind(
      ScoutsDepsToken,
      singleton((r) => ({
        db: r.resolve(StoreToken),
        ...scoutPortsOf(r),
        clock: r.resolve(ClockToken),
        ids: r.resolve(IdGeneratorToken),
        bus: r.resolve(EventBusToken),
        logger: r.resolve(LoggerToken),
        tracer: r.resolve(TracerToken),
      })),
    )
    .bind(
      ScoutsToken,
      singleton(
        (r) => {
          const service = createScoutsService(r.resolve(ScoutsDepsToken));
          const logger = r.resolve(LoggerToken);
          const repo = sqliteSessionRepository(r.resolve(StoreToken));
          const off = r.resolve(EventBusToken).subscribe("session.ended", ({ payload }) => {
            const run = async (): Promise<void> => {
              const rec = await repo.find(payload.sessionId);
              if (rec?.role !== "scout") return;
              await service.reconcile(rec.taskId);
            };
            run().catch((error: unknown) => {
              logger.error("scout reconcile failed", { error: errorName(error) });
            });
          });
          unsubscribers.set(service, off);
          return service;
        },
        { dispose: (service) => unsubscribers.get(service)?.() },
      ),
    );
}

/** The scouts effect handlers; the deps resolve when an effect runs, so the dispatcher forms no cycle. */
export const scoutsEffectContribution: EffectHandlerContribution = {
  module: "scouts",
  handlers: (r) => {
    const handlers = () => scoutsEffectHandlers(r.resolve(ScoutsDepsToken));
    return {
      [DELIVER_EFFECT]: (effect) => handlers()[DELIVER_EFFECT](effect),
      [CLOSE_EFFECT]: (effect) => handlers()[CLOSE_EFFECT](effect),
    };
  },
};

/** Builds the scouts service, which subscribes to `session.ended`; before the effects dispatcher starts. */
export function bindScoutEvents(r: Resolver): void {
  r.resolve(ScoutsToken);
}

/** Repairs surveys whose end was missed while stopped; an app-start step after the effects start. */
export async function startScouts(r: Resolver): Promise<void> {
  await r.resolve(ScoutsToken).reconcileOpen();
}
