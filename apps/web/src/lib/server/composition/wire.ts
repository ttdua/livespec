import type { Clock, GitPort, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { createRegistry, singleton, value, type Scope } from "@livespec/di";
import { RepoWorkspace } from "@livespec/repo-git";
import {
  ClockToken,
  GitToken,
  IdGeneratorToken,
  LoggerToken,
  RepoWorkspaceToken,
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
  git: GitPort;
}

/** Binds the adapters; the store is bound first so it is disposed last. */
export function wireApp(a: AppAdapters): Scope {
  return createRegistry()
    .bind(StoreToken, value(a.store, { dispose: (db) => db.destroy() }))
    .bind(ClockToken, value(a.clock))
    .bind(IdGeneratorToken, value(a.ids))
    .bind(LoggerToken, value<Logger>(a.logger, { dispose: () => a.logger.close?.() }))
    .bind(TracerToken, value(a.tracer))
    .bind(GitToken, value(a.git))
    .bind(
      RepoWorkspaceToken,
      singleton(
        (r) =>
          new RepoWorkspace({
            git: r.resolve(GitToken),
            logger: r.resolve(LoggerToken),
            tracer: r.resolve(TracerToken),
          }),
      ),
    )
    .build();
}
