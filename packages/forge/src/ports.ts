import type { Async, DomainError, ForgeErrorCode } from "@livespec/contracts";
import type { AccountRef, Connection, ForgeKind, GhAccount, TeaLogin } from "./domain/account.ts";
import type { ListedConnection, ScopeReport } from "./domain/scope-report.ts";
import type { KnownTokens } from "./domain/known-tokens.ts";
import type { GiteaScope } from "./domain/scopes.ts";

export type { ForgeErrorCode };

export type AccountFailure = {
  readonly forge: ForgeKind;
  readonly error: DomainError<ForgeErrorCode>;
};

export interface GhCli {
  listAccounts(): Async<readonly GhAccount[], ForgeErrorCode>;
  readToken(host: string, user: string): Async<string, ForgeErrorCode>;
}

export interface TeaLogins {
  /** Every entry with a non-empty name and url; never fails (missing or malformed gives `[]`). */
  list(): Promise<readonly TeaLogin[]>;
}

export interface GithubScopes {
  /** `undefined` when the `X-OAuth-Scopes` header is absent. */
  read(host: string, token: string): Async<readonly string[] | undefined, ForgeErrorCode>;
}

export interface GiteaProbe {
  /** Returns the missing scopes. */
  run(baseUrl: string, token: string): Async<readonly GiteaScope[], ForgeErrorCode>;
}

export interface ConnectionRepository {
  /** Insert if absent; true when a row was inserted. */
  add(c: Connection): Promise<boolean>;
  get(ref: AccountRef): Promise<Connection | undefined>;
  /** Replaces the stored report; true when a row was updated (false for an unknown ref). */
  saveReport(ref: AccountRef, report: ScopeReport, checkedAt: Date): Promise<boolean>;
  /** Ordered by `connectedAt`, then ref; carries the stored report when one exists. */
  list(): Promise<readonly ListedConnection[]>;
}

export type ForgeAdapters = {
  readonly gh: GhCli;
  readonly tea: TeaLogins;
  readonly githubScopes: GithubScopes;
  readonly giteaProbe: GiteaProbe;
  readonly knownTokens: KnownTokens;
};
