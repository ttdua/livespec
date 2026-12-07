import { err, ok, type Async, type ForgeErrorCode, type Logger } from "@livespec/contracts";
import type { Connection } from "../domain/account.ts";
import { giteaFix, githubFix, type ScopeFix } from "../domain/fixes.ts";
import { missingGithubScopes } from "../domain/scopes.ts";
import type { GiteaProbe, GithubScopes } from "../ports.ts";
import type { TokenSource } from "./token-source.ts";

export type ScopeReport =
  | { readonly status: "ok" }
  | { readonly status: "missing"; readonly missing: readonly string[]; readonly fix: ScopeFix }
  | { readonly status: "unknown"; readonly reason: string };

export interface ScopeCheck {
  check(c: Connection, opts?: { workflow?: boolean }): Async<ScopeReport, ForgeErrorCode>;
}

export function createScopeCheck(d: {
  tokens: TokenSource;
  githubScopes: GithubScopes;
  giteaProbe: GiteaProbe;
  logger: Logger;
}): ScopeCheck {
  async function github(c: Connection, token: string, workflow: boolean) {
    const granted = await d.githubScopes.read(c.host, token);
    if (!granted.ok) return err(granted.error);
    if (granted.value === undefined) {
      return ok<ScopeReport>({
        status: "unknown",
        reason: "The token reports no scopes (fine-grained token); they cannot be checked.",
      });
    }
    const missing = missingGithubScopes(granted.value, workflow);
    return ok<ScopeReport>(
      missing.length === 0
        ? { status: "ok" }
        : { status: "missing", missing, fix: githubFix(c, missing) },
    );
  }

  async function gitea(c: Connection, token: string) {
    const baseUrl = c.baseUrl ?? `https://${c.host}`;
    if (baseUrl.startsWith("http://")) {
      d.logger.warn("gitea connection uses plain http", { ref: c.ref });
    }
    const missing = await d.giteaProbe.run(baseUrl, token);
    if (!missing.ok) return err(missing.error);
    return ok<ScopeReport>(
      missing.value.length === 0
        ? { status: "ok" }
        : { status: "missing", missing: missing.value, fix: giteaFix(c) },
    );
  }

  return {
    async check(c, opts) {
      const token = await d.tokens.fresh(c);
      if (!token.ok) return err(token.error);
      const report =
        c.forge === "github"
          ? await github(c, token.value, opts?.workflow === true)
          : await gitea(c, token.value);
      if (!report.ok) return report;
      d.logger.debug("forge scopes checked", { ref: c.ref, status: report.value.status });
      return report;
    },
  };
}
