import { singleton, type Registry, type Resolver } from "@livespec/di";
import {
  createDeciderList,
  createSystemOneDecider,
  createTuningService,
  platformTransport,
  sqliteDeciderStore,
} from "@livespec/decider-system-one/server";
import {
  ClockToken,
  DeciderListToken,
  DeciderStoreToken,
  EventBusToken,
  IdGeneratorToken,
  LoggerToken,
  TracerToken,
  TuningLifecycleToken,
  TuningServiceToken,
  UsageReportsToken,
} from "./tokens.ts";
import { qualitySignalsOf } from "./quality-signals.ts";
import { decorated } from "./wire-settings.ts";
import type { AppAdapters } from "./wire.ts";

/**
 * Binds the decider store and list. Keys are read through `a.env` (the environment captured by the
 * composition root's caller); the start index of the random strategy is drawn here, the only place
 * that may use `Math.random`. Seeding the effort parameters is an app-start step (see `compose.ts`).
 */
export function bindDeciders(
  registry: Registry,
  a: Pick<AppAdapters, "store" | "env" | "systemOneTransport" | "decorateSettingsServices">,
): Registry {
  const env = a.env ?? {};
  return registry
    .bind(
      DeciderStoreToken,
      singleton(() => sqliteDeciderStore(a.store)),
    )
    .bind(
      DeciderListToken,
      singleton((r) => {
        const logger = r.resolve(LoggerToken);
        const list = createDeciderList({
          store: r.resolve(DeciderStoreToken),
          ports: (entry) =>
            createSystemOneDecider({
              entry,
              env: (name) => env[name],
              transport: a.systemOneTransport ?? platformTransport,
              logger,
            }),
          random: (n) => Math.floor(Math.random() * n),
          clock: r.resolve(ClockToken),
          ids: r.resolve(IdGeneratorToken),
          bus: r.resolve(EventBusToken),
          logger,
          tracer: r.resolve(TracerToken),
        });
        return decorated(a.decorateSettingsServices?.deciders, list);
      }),
    )
    .bind(
      TuningServiceToken,
      singleton((r) =>
        createTuningService({
          store: r.resolve(DeciderStoreToken),
          quality: qualitySignalsOf(r.resolve(UsageReportsToken)),
          clock: r.resolve(ClockToken),
          ids: r.resolve(IdGeneratorToken),
          bus: r.resolve(EventBusToken),
          logger: r.resolve(LoggerToken),
          tracer: r.resolve(TracerToken),
        }),
      ),
    )
    .bind(
      TuningLifecycleToken,
      singleton(
        (r) => {
          const service = r.resolve(TuningServiceToken);
          return { detach: service.attach(r.resolve(EventBusToken)), idle: () => service.idle() };
        },
        // detach, then drain the queue; created after the store, so disposed before it
        {
          dispose: async (lifecycle) => {
            lifecycle.detach();
            await lifecycle.idle();
          },
        },
      ),
    );
}

/** Subscribes the tuning service to decision events; an app-start step. */
export function startTuning(r: Resolver): void {
  r.resolve(TuningLifecycleToken);
}
