import type { AccountRef } from "@livespec/forge";
import { permissionState } from "./permission-state.ts";
import type { RepositorySearch } from "./repository-search.ts";

export type RepositoryResult = {
  /** `owner/name`. */
  readonly name: string;
  readonly private: boolean;
  readonly selectable: boolean;
  readonly missing: readonly ("push" | "issues")[];
};

export type SearchOutcome = {
  readonly repositories: readonly RepositoryResult[];
  /** The forge failure code, when listing failed. */
  readonly failure?: string;
};

/** Search results with the permission state of each; a forge failure comes back as its code. */
export async function searchOutcome(
  search: Pick<RepositorySearch, "search">,
  q: { connection: AccountRef; text: string },
): Promise<SearchOutcome> {
  const found = await search.search(q);
  if (!found.ok) return { repositories: [], failure: found.error.code };
  return {
    repositories: found.value.map((r) => {
      const { selectable, missing } = permissionState(r);
      return { name: `${r.repo.owner}/${r.repo.name}`, private: r.private, selectable, missing };
    }),
  };
}
