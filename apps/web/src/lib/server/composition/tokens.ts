import type { Clock, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { token } from "@livespec/di";
import type { OutboxTables } from "@livespec/store";
import type { Kysely } from "kysely";

/** Tables of the app database; modules extend it with their own tables. */
export type AppDatabase = OutboxTables;

export const StoreToken = token<Kysely<AppDatabase>>("Store");
export const ClockToken = token<Clock>("Clock");
export const IdGeneratorToken = token<IdGenerator>("IdGenerator");
export const LoggerToken = token<Logger>("Logger");
export const TracerToken = token<Tracer>("Tracer");
