import { domainError, err, ok, type Async } from "@livespec/contracts";
import { parseScopeHeader } from "../domain/scopes.ts";
import type { ForgeErrorCode, GithubScopes } from "../ports.ts";
import { statusError } from "./http.ts";

export type GithubScopesOptions = {
  readonly fetch?: typeof fetch;
  /** API root of a host without a trailing slash. */
  readonly apiBase?: (host: string) => string;
};

const defaultApiBase = (host: string): string =>
  host === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`;

/** Reads the `X-OAuth-Scopes` header of `GET /user`. Messages never carry the token. */
export function createGithubScopes(opts: GithubScopesOptions = {}): GithubScopes {
  const doFetch = opts.fetch ?? fetch;
  const apiBase = opts.apiBase ?? defaultApiBase;
  return {
    async read(host, token): Async<readonly string[] | undefined, ForgeErrorCode> {
      let res: Response;
      try {
        res = await doFetch(`${apiBase(host)}/user`, {
          headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" },
          redirect: "error",
        });
      } catch {
        return err(domainError("unavailable", `Cannot reach the GitHub API of ${host}`));
      }
      const code = statusError(res.status, res.headers, "github");
      if (code !== undefined) {
        return err(domainError(code, `GitHub API of ${host} answered ${res.status}`));
      }
      const header = res.headers.get("x-oauth-scopes");
      return ok(header === null ? undefined : parseScopeHeader(header));
    },
  };
}
