import {
  domainError,
  err,
  ok,
  type Async,
  type Clock,
  type EventBus,
  type ForgeErrorCode,
  type IdGenerator,
  type Logger,
} from "@livespec/contracts";
import type { AccountRef, Connection } from "../domain/account.ts";
import { giteaFix, githubFix } from "../domain/fixes.ts";
import type { ScopeReport } from "../domain/scope-report.ts";
import { missingGithubScopes } from "../domain/scopes.ts";
import type { ConnectionRepository, GiteaProbe, GithubScopes } from "../ports.ts";
import { publishConnectionChanged } from "./connection-event.ts";
import { mapBounded } from "./pool.ts";
import type { TokenSource } from "./token-source.ts";

export type { ScopeReport };

export const SCOPE_CHECK_CONCURRENCY = 4;

export type CheckOutcome = {
  readonly ref: AccountRef;
  readonly result: Awaited<Async<ScopeReport, ForgeErrorCode>>;
};

export interface ScopeCheck {
  /** Checks, stores the report and publishes `forge.connection-changed`. */
  check(c: Connection, opts?: { workflow?: boolean }): Async<ScopeReport, ForgeErrorCode>;
  /** Checks all connections with bounded concurrency; outcomes keep input order. */
  checkAll(
    cs: readonly Connection[],
    opts?: { workflow?: boolean },
  ): Promise<readonly CheckOutcome[]>;
}

export function createScopeCheck(d: {
  tokens: TokenSource;
  githubScopes: GithubScopes;
  giteaProbe: GiteaProbe;
  logger: Logger;
  repo: ConnectionRepository;
  clock: Clock;
  bus: EventBus;
  ids: IdGenerator;
  concurrency?: number;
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

  async function store(ref: AccountRef, report: ScopeReport): Promise<void> {
    const at = d.clock.now();
    if (!(await d.repo.saveReport(ref, report, at))) return;
    await publishConnectionChanged(d, ref, at);
  }

  async function check(
    c: Connection,
    opts?: { workflow?: boolean },
  ): Async<ScopeReport, ForgeErrorCode> {
    const token = await d.tokens.fresh(c);
    if (!token.ok) return err(token.error);
    const report =
      c.forge === "github"
        ? await github(c, token.value, opts?.workflow === true)
        : await gitea(c, token.value);
    if (!report.ok) return report;
    d.logger.debug("forge scopes checked", { ref: c.ref, status: report.value.status });
    await store(c.ref, report.value);
    return report;
  }

  return {
    check,
    checkAll: (cs, opts) =>
      mapBounded(cs, d.concurrency ?? SCOPE_CHECK_CONCURRENCY, async (c): Promise<CheckOutcome> => {
        try {
          return { ref: c.ref, result: await check(c, opts) };
        } catch (e) {
          d.logger.error("scope check failed", {
            ref: c.ref,
            error: e instanceof Error ? e.name : "unknown",
          });
          return { ref: c.ref, result: err(domainError("unavailable", "scope check failed")) };
        }
      }),
  };
}
