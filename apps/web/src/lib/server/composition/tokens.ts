import type { Clock, GitPort, IdGenerator, Logger, Tracer } from "@livespec/contracts";
import { token } from "@livespec/di";
import type { RepoWorkspace } from "@livespec/repo-git";
import type { openStore, OutboxTables } from "@livespec/store";

/** Tables of the app database; modules extend it with their own tables. */
export type AppDatabase = OutboxTables;

/** The app database handle, as returned by `openStore`. */
export type Store = ReturnType<typeof openStore<AppDatabase>>;

export const StoreToken = token<Store>("Store");
export const ClockToken = token<Clock>("Clock");
export const IdGeneratorToken = token<IdGenerator>("IdGenerator");
export const LoggerToken = token<Logger>("Logger");
export const TracerToken = token<Tracer>("Tracer");
export const GitToken = token<GitPort>("Git");
export const RepoWorkspaceToken = token<RepoWorkspace>("RepoWorkspace");
