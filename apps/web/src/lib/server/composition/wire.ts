import type { Clock, EventBus, GitPort, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { createRegistry, singleton, value, type Scope } from "@livespec/di";
import {
  createAccountDirectory,
  createConnectionRepository,
  createForgeConnections,
  createScopeCheck,
  createTokenSource,
  type ForgeAdapters,
} from "@livespec/forge";
import {
  createAppSettingsService,
  createProjectService,
  sqliteRepositories,
} from "@livespec/projects";
import { RepoWorkspace } from "@livespec/repo-git";
import {
  AccountDirectoryToken,
  AppSettingsToken,
  ClockToken,
  EventBusToken,
  ForgeConnectionsToken,
  GitToken,
  IdGeneratorToken,
  LoggerToken,
  ProjectsToken,
  RepoWorkspaceToken,
  ScopeCheckToken,
  StoreToken,
  TokenSourceToken,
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
  forge: ForgeAdapters;
  git: GitPort;
}

/** Binds the adapters and services; the store is bound first so it is disposed last. */
export function wireApp(a: AppAdapters): Scope {
  const repo = createConnectionRepository(a.store);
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
    .bind(
      AccountDirectoryToken,
      singleton(() => createAccountDirectory({ gh: a.forge.gh, tea: a.forge.tea })),
    )
    .bind(
      ForgeConnectionsToken,
      singleton((r) =>
        createForgeConnections({
          directory: r.resolve(AccountDirectoryToken),
          repo,
          clock: a.clock,
          logger: a.logger,
        }),
      ),
    )
    .bind(
      TokenSourceToken,
      singleton(
        () =>
          createTokenSource({
            gh: a.forge.gh,
            tea: a.forge.tea,
            clock: a.clock,
            logger: a.logger,
            knownTokens: a.forge.knownTokens,
          }),
        { dispose: (t) => t.clear() },
      ),
    )
    .bind(
      ScopeCheckToken,
      singleton((r) =>
        createScopeCheck({
          tokens: r.resolve(TokenSourceToken),
          githubScopes: a.forge.githubScopes,
          giteaProbe: a.forge.giteaProbe,
          logger: a.logger,
        }),
      ),
    )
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
