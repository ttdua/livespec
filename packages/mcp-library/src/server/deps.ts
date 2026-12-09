import type { Clock, Logger, Tracer } from "@livespec/contracts";
import { transact, type OutboxTables, type UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { McpProbe, ProjectDirectory, SecretSource } from "../ports.ts";
import {
  mcpLibraryRepository,
  type McpLibraryRepository,
  type McpLibraryTables,
} from "../store/index.ts";

export const DEFAULT_CHECK_TIMEOUT_MS = 15000;

export type McpLibraryDeps = {
  readonly db: Kysely<OutboxTables & McpLibraryTables>;
  readonly secrets: SecretSource;
  readonly probe: McpProbe;
  readonly projects: ProjectDirectory;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly tracer: Tracer;
  readonly checkTimeoutMs?: number;
};

type Db = OutboxTables & McpLibraryTables;

/**
 * Repository bound to the unit's transaction. Kysely cannot relate
 * `Transaction<Db>` to `Kysely<McpLibraryTables>`; the former only adds tables.
 */
function reposFor(uow: UnitOfWork<Db, never>): McpLibraryRepository {
  return mcpLibraryRepository(uow.trx as unknown as Kysely<McpLibraryTables>);
}

/** Repository for reads outside a unit. Never call it while a unit is open: the store has one connection. */
export function readRepos(db: McpLibraryDeps["db"]): McpLibraryRepository {
  return mcpLibraryRepository(db as unknown as Kysely<McpLibraryTables>);
}

/** One write unit over the library repository. */
export async function inUnit<T>(
  deps: McpLibraryDeps,
  work: (repo: McpLibraryRepository) => Promise<T>,
): Promise<T> {
  const r = await transact<Db, never, T>(deps.db, deps.clock, (uow) => work(reposFor(uow)));
  return r.value;
}
