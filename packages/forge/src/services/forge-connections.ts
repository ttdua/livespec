import {
  domainError,
  err,
  ok,
  type Async,
  type Clock,
  type ForgeErrorCode,
  type Logger,
} from "@livespec/contracts";
import type { AccountRef, Connection } from "../domain/account.ts";
import type { ListedConnection } from "../domain/scope-report.ts";
import type { ConnectionRepository } from "../ports.ts";
import type { AccountDirectory } from "./account-directory.ts";

export interface ForgeConnections {
  connect(ref: AccountRef): Async<Connection, ForgeErrorCode>;
  get(ref: AccountRef): Async<Connection, ForgeErrorCode>;
  list(): Promise<readonly ListedConnection[]>;
}

export function createForgeConnections(d: {
  directory: AccountDirectory;
  repo: ConnectionRepository;
  clock: Clock;
  logger: Logger;
}): ForgeConnections {
  const notFound = (ref: AccountRef) => err(domainError("not-found", `Unknown account ${ref}`));

  async function get(ref: AccountRef): Async<Connection, ForgeErrorCode> {
    const found = await d.repo.get(ref);
    return found === undefined ? notFound(ref) : ok(found);
  }

  return {
    get,
    list: () => d.repo.list(),
    async connect(ref) {
      const { accounts, failures } = await d.directory.list();
      // The prefix only picks which source failure applies; matching is by exact ref.
      const forge = ref.slice(0, ref.indexOf(":"));
      const failure = failures.find((f) => f.forge === forge);
      if (failure !== undefined) return err(failure.error);
      const account = accounts.find((a) => a.ref === ref);
      if (account === undefined) return notFound(ref);
      await d.repo.add({ ...account, connectedAt: d.clock.now() });
      d.logger.info("forge account connected", { ref });
      return get(ref);
    },
  };
}
