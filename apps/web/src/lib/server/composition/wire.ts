import type { Clock, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { createRegistry, singleton, value, type Scope } from "@livespec/di";
import {
  createDocsRepository,
  createDurableDocs,
  fixedSpecConcurrency,
} from "@livespec/durable-docs";
import {
  createAccountDirectory,
  createConnectionRepository,
  createForgeConnections,
  createScopeCheck,
  createTokenSource,
  type ForgeAdapters,
} from "@livespec/forge";
import {
  AccountDirectoryToken,
  ClockToken,
  DurableDocsToken,
  ForgeConnectionsToken,
  IdGeneratorToken,
  LoggerToken,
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
  logger: Logger & { close?(): void };
  tracer: Tracer;
  forge: ForgeAdapters;
}

/** Binds the adapters; the store is bound first so it is disposed last. */
export function wireApp(a: AppAdapters): Scope {
  const repo = createConnectionRepository(a.store);
  return createRegistry()
    .bind(StoreToken, value(a.store, { dispose: (db) => db.destroy() }))
    .bind(ClockToken, value(a.clock))
    .bind(IdGeneratorToken, value(a.ids))
    .bind(LoggerToken, value<Logger>(a.logger, { dispose: () => a.logger.close?.() }))
    .bind(TracerToken, value(a.tracer))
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
    .bind(
      DurableDocsToken,
      singleton(() =>
        createDurableDocs({
          repo: createDocsRepository(a.store, a.clock),
          concurrency: fixedSpecConcurrency("lock"),
          clock: a.clock,
          ids: a.ids,
          logger: a.logger,
          tracer: a.tracer,
        }),
      ),
    )
    .build();
}
