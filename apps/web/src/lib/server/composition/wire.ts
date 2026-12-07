import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { createRegistry, singleton, value, type Scope } from "@livespec/di";
import {
  createAppSettingsService,
  createProjectService,
  sqliteRepositories,
} from "@livespec/projects";
import {
  AppSettingsToken,
  ClockToken,
  EventBusToken,
  IdGeneratorToken,
  LoggerToken,
  ProjectsToken,
  StoreToken,
  TracerToken,
  type Store,
} from "./tokens.ts";

export interface AppAdapters {
  store: Store;
  clock: Clock;
  ids: IdGenerator;
  bus: EventBus;
  logger: Logger & { close?(): void };
  tracer: Tracer;
}

/** Binds the adapters and services; the store is bound first so it is disposed last. */
export function wireApp(a: AppAdapters): Scope {
  return createRegistry()
    .bind(StoreToken, value(a.store, { dispose: (db) => db.destroy() }))
    .bind(ClockToken, value(a.clock))
    .bind(IdGeneratorToken, value(a.ids))
    .bind(EventBusToken, value(a.bus))
    .bind(LoggerToken, value<Logger>(a.logger, { dispose: () => a.logger.close?.() }))
    .bind(TracerToken, value(a.tracer))
    .bind(
      ProjectsToken,
      singleton((r) =>
        createProjectService({
          db: r.resolve(StoreToken),
          repos: sqliteRepositories,
          clock: r.resolve(ClockToken),
          ids: r.resolve(IdGeneratorToken),
          bus: r.resolve(EventBusToken),
          logger: r.resolve(LoggerToken),
          tracer: r.resolve(TracerToken),
        }),
      ),
    )
    .bind(
      AppSettingsToken,
      singleton((r) =>
        createAppSettingsService({
          db: r.resolve(StoreToken),
          repos: sqliteRepositories,
          clock: r.resolve(ClockToken),
          logger: r.resolve(LoggerToken),
          tracer: r.resolve(TracerToken),
        }),
      ),
    )
    .build();
}
