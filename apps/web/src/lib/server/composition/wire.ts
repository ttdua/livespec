import type { Clock, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { createRegistry, value, type Scope } from "@livespec/di";
import {
  ClockToken,
  IdGeneratorToken,
  LoggerToken,
  StoreToken,
  TracerToken,
  type Store,
} from "./tokens.ts";

export interface AppAdapters {
  store: Store;
  clock: Clock;
  ids: IdGenerator;
  logger: Logger & { close?(): void };
  tracer: Tracer;
}

/** Binds the adapters; the store is bound first so it is disposed last. */
export function wireApp(a: AppAdapters): Scope {
  return createRegistry()
    .bind(StoreToken, value(a.store, { dispose: (db) => db.destroy() }))
    .bind(ClockToken, value(a.clock))
    .bind(IdGeneratorToken, value(a.ids))
    .bind(LoggerToken, value<Logger>(a.logger, { dispose: () => a.logger.close?.() }))
    .bind(TracerToken, value(a.tracer))
    .build();
}
