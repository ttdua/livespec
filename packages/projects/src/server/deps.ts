import type { Clock, EventBus, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { ProjectsTables } from "../store/schema.ts";
import type { OrchestratorModelGuard } from "./guard.ts";
import type { GuardedProjectUnits, RepositoryFactory, SettingsUnit } from "./ports.ts";

export type { SettingsUnit };

export type AppSettingsDeps = {
  readonly db: Kysely<OutboxTables & ProjectsTables>;
  readonly repos: RepositoryFactory;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly bus: EventBus;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type ProjectServiceDeps = AppSettingsDeps & {
  /** Units that check holders and the pack switch before they write. */
  readonly guarded: GuardedProjectUnits;
  /** Checked before a project is added with, or switched to, a different orchestrator model. */
  readonly modelGuard?: OrchestratorModelGuard;
};

/** Repositories bound to the unit's transaction. */
export function reposFor(
  repos: RepositoryFactory,
  uow: SettingsUnit,
): ReturnType<RepositoryFactory> {
  return repos(uow.trx);
}
