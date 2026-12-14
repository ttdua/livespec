import { err, ok, type Async, type EventBus, type ForgeErrorCode } from "@livespec/contracts";
import type {
  AccountDirectory,
  AccountList,
  AccountRef,
  ForgeConnections,
  ListedConnection,
  ScopeCheck,
} from "@livespec/forge";

export type ConnectionList = {
  readonly version: number;
  readonly connections: readonly ListedConnection[];
};

export type ConnectResult = {
  readonly connection: ListedConnection;
  readonly checkFailure?: ForgeErrorCode;
};

export type CheckResult = { readonly list: ConnectionList; readonly failure?: ForgeErrorCode };

export interface ConnectionsView {
  list(): Promise<ConnectionList>;
  /** Accounts that are not connected yet, plus the source failures. */
  accounts(): Promise<AccountList>;
  connect(ref: AccountRef): Async<ConnectResult, ForgeErrorCode>;
  check(ref: AccountRef): Promise<CheckResult>;
  /** Count of `forge.connection-changed` events seen so far. */
  version(): number;
}

type Deps = {
  directory: AccountDirectory;
  connections: ForgeConnections;
  scopeCheck: ScopeCheck;
  bus: EventBus;
};

export function createConnectionsView(d: Deps): ConnectionsView {
  let version = 0;
  d.bus.subscribe("forge.connection-changed", () => {
    version += 1;
  });

  // The version is read before the store, so an event landing between the two reads makes the
  // list look older than it is, never newer.
  async function list(): Promise<ConnectionList> {
    const seen = version;
    return { version: seen, connections: await d.connections.list() };
  }

  const listed = async (ref: AccountRef) => (await d.connections.list()).find((c) => c.ref === ref);

  return {
    list,
    version: () => version,
    async accounts() {
      const [found, connected] = await Promise.all([d.directory.list(), d.connections.list()]);
      const taken = new Set(connected.map((c) => c.ref));
      return { ...found, accounts: found.accounts.filter((a) => !taken.has(a.ref)) };
    },
    async connect(ref) {
      const connected = await d.connections.connect(ref);
      if (!connected.ok) return err(connected.error);
      const checked = await d.scopeCheck.check(connected.value);
      const connection = (await listed(ref)) ?? connected.value;
      return ok(checked.ok ? { connection } : { connection, checkFailure: checked.error.code });
    },
    async check(ref) {
      const found = await d.connections.get(ref);
      if (!found.ok) return { list: await list(), failure: found.error.code };
      const checked = await d.scopeCheck.check(found.value);
      return checked.ok
        ? { list: await list() }
        : { list: await list(), failure: checked.error.code };
    },
  };
}
