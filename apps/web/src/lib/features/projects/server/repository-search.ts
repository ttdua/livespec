import {
  err,
  ok,
  type Async,
  type Clock,
  type ForgeErrorCode,
  type ForgePort,
  type ForgeRepository,
  type Result,
  type DomainError,
} from "@livespec/contracts";
import type {
  AccountRef,
  Connection,
  ForgeConnections,
  GiteaForgeFactory,
  GithubForgeFactory,
} from "@livespec/forge";

export const SEARCH_LIMIT = 50;
export const CACHE_MS = 300_000;

export interface RepositorySearch {
  /** Case-insensitive literal substring of `owner/name`; at most `SEARCH_LIMIT` results. */
  search(q: {
    connection: AccountRef;
    text: string;
  }): Async<readonly ForgeRepository[], ForgeErrorCode>;
  invalidate(connection: AccountRef): void;
  invalidateAll(): void;
  /** The listed repository, listing again on a cache miss; `undefined` when not listed. */
  find(
    connection: AccountRef,
    repo: { owner: string; name: string },
  ): Async<ForgeRepository | undefined, ForgeErrorCode>;
}

type Deps = {
  connections: Pick<ForgeConnections, "get">;
  factories: { github: GithubForgeFactory; gitea: GiteaForgeFactory };
  clock: Clock;
};

type Listing = { readonly at: number; readonly repos: readonly ForgeRepository[] };

const nameOf = (r: ForgeRepository) => `${r.repo.owner}/${r.repo.name}`.toLowerCase();

export function createRepositorySearch(d: Deps): RepositorySearch {
  const cache = new Map<AccountRef, Listing>();

  function forgeOf(c: Connection): Result<ForgePort, DomainError<ForgeErrorCode>> {
    return c.forge === "github"
      ? d.factories.github.forConnection(c)
      : d.factories.gitea.forConnection(c);
  }

  async function listing(ref: AccountRef): Async<readonly ForgeRepository[], ForgeErrorCode> {
    const hit = cache.get(ref);
    if (hit !== undefined && d.clock.now().getTime() - hit.at < CACHE_MS) return ok(hit.repos);
    const connection = await d.connections.get(ref);
    if (!connection.ok) return err(connection.error);
    const forge = forgeOf(connection.value);
    if (!forge.ok) return err(forge.error);
    const listed = await forge.value.listRepositories();
    if (!listed.ok) return err(listed.error);
    cache.set(ref, { at: d.clock.now().getTime(), repos: listed.value });
    return ok(listed.value);
  }

  return {
    async search({ connection, text }) {
      const all = await listing(connection);
      if (!all.ok) return all;
      const needle = text.toLowerCase();
      return ok(all.value.filter((r) => nameOf(r).includes(needle)).slice(0, SEARCH_LIMIT));
    },
    invalidate: (connection) => void cache.delete(connection),
    invalidateAll: () => cache.clear(),
    async find(connection, { owner, name }) {
      const all = await listing(connection);
      if (!all.ok) return all;
      return ok(all.value.find((r) => r.repo.owner === owner && r.repo.name === name));
    },
  };
}
