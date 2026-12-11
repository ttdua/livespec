import { singleton, type Registry } from "@livespec/di";
import {
  createDeciderList,
  createSystemOneDecider,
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
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/**
 * Binds the decider store and list. Keys are read through `a.env` (the environment captured by the
 * composition root's caller); the start index of the random strategy is drawn here, the only place
 * that may use `Math.random`. Seeding the effort parameters is an app-start step (see `compose.ts`).
 */
export function bindDeciders(
  registry: Registry,
  a: Pick<AppAdapters, "store" | "env" | "systemOneTransport">,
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
        return createDeciderList({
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
      }),
    );
}
