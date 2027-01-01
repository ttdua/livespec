import type { ChangesServiceDeps } from "@livespec/changes";
import { singleton, type Registry, type Resolver } from "@livespec/di";
import {
  attachCommitListener,
  createEffectDispatcher,
  createOutboxRetention,
  listFailedEffects,
  type EffectHandler,
  type FailedEffectRow,
} from "@livespec/store";
import { errorName } from "@livespec/session-pool";
import { changesEffectContribution } from "./wire-changes-effects.ts";
import { fixLoopEffectContribution } from "./wire-fix-loop.ts";
import { orchestratorEffectContribution } from "./wire-orchestrator.ts";
import { requestsEffectContribution } from "./wire-requests.ts";
import { reviewsEffectContribution } from "./wire-reviews.ts";
import { scoutsEffectContribution } from "./wire-scouts.ts";
import { shapingsEffectContribution } from "./wire-shapings.ts";
import { shippingEffectContribution } from "./wire-shipping.ts";
import { unitsEffectContribution } from "./wire-units.ts";
import { decorated } from "./wire-settings.ts";
import {
  AppSettingsToken,
  ClockToken,
  EffectDispatcherToken,
  FailedEffectsToken,
  LoggerToken,
  OutboxRetentionToken,
  StoreToken,
  TracerToken,
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/** The effect handlers one module contributes to the app-wide dispatcher. */
export interface EffectHandlerContribution {
  readonly module: string;
  readonly handlers: (r: Resolver) => Readonly<Record<string, EffectHandler>>;
}

/** Two contributions handle the same effect kind. */
export class DuplicateEffectKindError extends Error {
  constructor(kind: string, first: string, second: string) {
    super(`effect kind "${kind}" is contributed by both "${first}" and "${second}"`);
    this.name = "DuplicateEffectKindError";
  }
}

/** Merges the contributions' handlers; a kind contributed twice throws `DuplicateEffectKindError`. */
export function mergeEffectHandlers(
  r: Resolver,
  contributions: readonly EffectHandlerContribution[],
): Readonly<Record<string, EffectHandler>> {
  const merged: Record<string, EffectHandler> = {};
  const owners = new Map<string, string>();
  for (const { module, handlers } of contributions) {
    for (const [kind, handler] of Object.entries(handlers(r))) {
      const first = owners.get(kind);
      if (first !== undefined) throw new DuplicateEffectKindError(kind, first, module);
      owners.set(kind, module);
      merged[kind] = handler;
    }
  }
  return merged;
}

/** Failed effects of the outbox, listed and retried on request. */
export interface FailedEffects {
  list(): Promise<readonly FailedEffectRow[]>;
  /** Retries one failed effect; resolves `true` after its run finished, `false` when it is not failed. */
  retry(id: number): Promise<boolean>;
}

/**
 * Binds the app-wide effects dispatcher (woken by a commit listener after every unit that
 * enqueued effects), the failed effects service and the outbox retention. `@livespec/di` disposes
 * in instantiation order, newest first: the commit listener is detached before the dispatcher
 * stops, and the dispatcher is instantiated before the fix loop and the session pool, so they and
 * the services resolved after them are disposed before it. A `requests.input` effect running at
 * disposal can then fail; it is retried at the next start.
 */
export function bindEffects(
  registry: Registry,
  a: AppAdapters,
  changesDepsOf: (r: Resolver) => ChangesServiceDeps,
): Registry {
  const detachers = new WeakMap<object, () => void>();
  return registry
    .bind(
      EffectDispatcherToken,
      singleton(
        (r) => {
          const logger = r.resolve(LoggerToken);
          const store = r.resolve(StoreToken);
          const dispatcher = createEffectDispatcher({
            db: store,
            handlers: mergeEffectHandlers(r, [
              shapingsEffectContribution,
              reviewsEffectContribution,
              scoutsEffectContribution,
              orchestratorEffectContribution,
              requestsEffectContribution,
              unitsEffectContribution,
              changesEffectContribution(changesDepsOf),
              fixLoopEffectContribution,
              shippingEffectContribution,
              ...(a.effectHandlers ?? []),
            ]),
            clock: r.resolve(ClockToken),
            onFailed: (effect) =>
              logger.error("effect failed", { kind: effect.kind, key: effect.idempotencyKey }),
            onError: (error) =>
              logger.error("effects dispatcher failed", { error: errorName(error) }),
            tracer: r.resolve(TracerToken),
            ...(a.scheduler === undefined ? {} : { scheduler: a.scheduler }),
          });
          // `wake()` never rejects (store docs), so the floating promise needs no catch.
          detachers.set(
            dispatcher,
            attachCommitListener(store, {
              onCommit: () => void dispatcher.wake(),
              onError: (error) => logger.error("effects wake failed", { error: errorName(error) }),
            }),
          );
          return dispatcher;
        },
        {
          dispose: async (dispatcher) => {
            detachers.get(dispatcher)?.();
            await dispatcher.stop();
          },
        },
      ),
    )
    .bind(
      FailedEffectsToken,
      singleton((r): FailedEffects => {
        const store = r.resolve(StoreToken);
        const dispatcher = r.resolve(EffectDispatcherToken);
        return decorated(a.decorateSettingsServices?.failedEffects, {
          list: () => listFailedEffects(store),
          retry: async (id) => {
            const retried = await dispatcher.retryFailed(id);
            if (retried) await dispatcher.wake();
            return retried;
          },
        });
      }),
    )
    .bind(
      OutboxRetentionToken,
      singleton(
        (r) =>
          createOutboxRetention({
            db: r.resolve(StoreToken),
            clock: r.resolve(ClockToken),
            retentionDays: async () =>
              (await r.resolve(AppSettingsToken).get()).value.outboxRetentionDays,
            logger: r.resolve(LoggerToken),
            ...(a.scheduler === undefined ? {} : { scheduler: a.scheduler }),
          }),
        { dispose: (retention) => retention.stop() },
      ),
    );
}
