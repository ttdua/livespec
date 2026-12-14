import type { AccountRef } from "@livespec/forge";
import type { RepositorySearch } from "#lib/features/projects/server/repository-search.ts";
import type { ForgeFixture, SeedRepository } from "./forge-fixture.ts";
import type { GitFixture } from "./git-fixture.ts";

type Input = {
  connection: AccountRef;
  repos: readonly SeedRepository[];
  afterListing?: readonly SeedRepository[] | undefined;
};

/**
 * Creates the repositories on the connection's forge. With `afterListing`, the listing is cached
 * first and those repositories appear behind the cache: a search finds them only after Refresh.
 */
export async function seedRepositoriesOn(
  fixtures: { forge: ForgeFixture; git: GitFixture },
  search: Pick<RepositorySearch, "invalidate" | "search">,
  input: Input,
): Promise<void> {
  const { forge, git } = fixtures;
  for (const url of forge.addRepositories(input.connection, input.repos)) git.know(url);
  search.invalidate(input.connection);
  if (input.afterListing === undefined) return;
  await search.search({ connection: input.connection, text: "" });
  for (const url of forge.addRepositories(input.connection, input.afterListing)) git.know(url);
}
