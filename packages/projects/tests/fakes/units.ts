import { ok, type Clock } from "@livespec/contracts";
import { transact, type OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";
import type { GuardedProjectUnits, ProjectGuards, SettingsUnit } from "../../src/server/ports.ts";
import type { ProjectsTables } from "../../src/store/schema.ts";

/** Real transactions on `db`; without `guards` there is no holder and every pack passes. */
export function fakeProjectUnits(
  db: Kysely<OutboxTables & ProjectsTables>,
  clock: Clock,
  guards: Partial<ProjectGuards> = {},
): GuardedProjectUnits {
  const bound: ProjectGuards = {
    holders: guards.holders ?? (async () => []),
    pack: guards.pack ?? { check: async () => ok(undefined) },
  };
  return { transact: (work) => transact(db, clock, (uow: SettingsUnit) => work(uow, bound)) };
}
