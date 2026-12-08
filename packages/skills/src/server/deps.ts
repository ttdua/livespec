import type { Clock, Logger, Tracer } from "@livespec/contracts";
import type { OutboxTables, UnitOfWork } from "@livespec/store";
import type { Kysely } from "kysely";
import type { SkillCodec } from "../domain/values.ts";
import type {
  AgentSkillScanner,
  LinkExcludes,
  Materialiser,
  PackSkills,
  SkillLinks,
  SourceFetcher,
} from "../ports.ts";
import { skillsRepository, type SkillsRepository, type SkillsTables } from "../store/index.ts";

export type SkillLibraryDeps = {
  readonly db: Kysely<OutboxTables & SkillsTables>;
  readonly fetcher: SourceFetcher;
  readonly materialiser: Materialiser;
  readonly links: SkillLinks;
  readonly excludes: LinkExcludes;
  readonly scanner: AgentSkillScanner;
  readonly pack: PackSkills;
  readonly codec: SkillCodec;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly tracer: Tracer;
};

export type SkillsUnit = UnitOfWork<OutboxTables & SkillsTables, never>;

/**
 * Repository bound to the unit's transaction. Kysely cannot relate
 * `Transaction<OutboxTables & SkillsTables>` to `Kysely<SkillsTables>`;
 * the former only adds tables, so the narrowing is safe.
 */
export function reposFor(uow: SkillsUnit): SkillsRepository {
  return skillsRepository(uow.trx as unknown as Kysely<SkillsTables>);
}

/** Repository for reads outside a unit. Never call it while a unit is open: the store has one connection. */
export function readRepos(db: SkillLibraryDeps["db"]): SkillsRepository {
  return skillsRepository(db as unknown as Kysely<SkillsTables>);
}
