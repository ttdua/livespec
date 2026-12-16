import type { DomainError, ForgeErrorCode, ForgePort, Result } from "@livespec/contracts";
import type { Connection, GiteaForgeFactory, GithubForgeFactory } from "@livespec/forge";

export type ForgeFactories = { github: GithubForgeFactory; gitea: GiteaForgeFactory };

/** The forge client of a connection, from the factory serving its forge kind. */
export function forgeOf(
  factories: ForgeFactories,
  c: Connection,
): Result<ForgePort, DomainError<ForgeErrorCode>> {
  return c.forge === "github"
    ? factories.github.forConnection(c)
    : factories.gitea.forConnection(c);
}
