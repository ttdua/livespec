import type { Clock, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { token } from "@livespec/di";
import type { DocsTables, DurableDocs } from "@livespec/durable-docs";
import type {
  AccountDirectory,
  ForgeConnections,
  ForgeTables,
  ScopeCheck,
  TokenSource,
} from "@livespec/forge";
import type { openStore, OutboxTables } from "@livespec/store";

/** Tables of the app database; modules extend it with their own tables. */
export type AppDatabase = OutboxTables & ForgeTables & DocsTables;

/** The app database handle, as returned by `openStore`. */
export type Store = ReturnType<typeof openStore<AppDatabase>>;

export const StoreToken = token<Store>("Store");
export const ClockToken = token<Clock>("Clock");
export const IdGeneratorToken = token<IdGenerator>("IdGenerator");
export const LoggerToken = token<Logger>("Logger");
export const TracerToken = token<Tracer>("Tracer");
export const AccountDirectoryToken = token<AccountDirectory>("AccountDirectory");
export const ForgeConnectionsToken = token<ForgeConnections>("ForgeConnections");
export const TokenSourceToken = token<TokenSource>("TokenSource");
export const ScopeCheckToken = token<ScopeCheck>("ScopeCheck");
export const DurableDocsToken = token<DurableDocs>("DurableDocs");
