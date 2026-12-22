import {
  domainError,
  err,
  ok,
  type Async,
  type ForgeErrorCode,
  type LogFields,
  type Logger,
  type LogLevel,
} from "@livespec/contracts";
import type { AccountRef, Connection, GhAccount, TeaLogin } from "../src/domain/account.ts";
import { createKnownTokens } from "../src/domain/known-tokens.ts";
import type { ListedConnection, ScopeReport } from "../src/domain/scope-report.ts";
import type { GiteaScope } from "../src/domain/scopes.ts";
import type {
  ConnectionRepository,
  ForgeAdapters,
  GhCli,
  GiteaProbe,
  GithubScopes,
  TeaLogins,
} from "../src/ports.ts";

export class FakeGhCli implements GhCli {
  readonly calls: string[][] = [];
  #accounts: readonly GhAccount[] = [];
  #active = new Map<string, string>();
  #tokens = new Map<string, string>();
  #listFailure: ForgeErrorCode | undefined;
  #tokenFailures = new Map<string, ForgeErrorCode>();
  #gate: Promise<void> | undefined;

  setAccounts(accounts: readonly GhAccount[]): void {
    this.#accounts = accounts;
  }
  /** Marks the active account of a host; never affects `readToken`. */
  setActive(host: string, user: string): void {
    this.#active.set(host, user);
  }
  setToken(host: string, user: string, token: string): void {
    this.#tokens.set(`${host}\n${user}`, token);
  }
  failList(code: ForgeErrorCode): void {
    this.#listFailure = code;
  }
  failToken(host: string, user: string, code: ForgeErrorCode): void {
    this.#tokenFailures.set(`${host}\n${user}`, code);
  }
  /** Holds every following call until the returned function is called. */
  hold(): () => void {
    let release: () => void = () => {};
    this.#gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    return release;
  }

  async listAccounts(): Async<readonly GhAccount[], ForgeErrorCode> {
    this.calls.push(["listAccounts"]);
    await this.#gate;
    if (this.#listFailure !== undefined) {
      return err(domainError(this.#listFailure, "gh auth status failed"));
    }
    return ok(this.#accounts);
  }

  async readToken(host: string, user: string): Async<string, ForgeErrorCode> {
    this.calls.push(["readToken", host, user]);
    await this.#gate;
    const key = `${host}\n${user}`;
    const failure = this.#tokenFailures.get(key);
    if (failure !== undefined) return err(domainError(failure, "gh auth token failed"));
    const token = this.#tokens.get(key);
    return token === undefined ? err(domainError("not-found", "no token")) : ok(token);
  }
}

export class FakeTeaLogins implements TeaLogins {
  #logins: readonly TeaLogin[] = [];
  set(logins: readonly TeaLogin[]): void {
    this.#logins = logins;
  }
  async list(): Promise<readonly TeaLogin[]> {
    return this.#logins;
  }
}

type ScopesResult = Awaited<ReturnType<GithubScopes["read"]>>;
type ProbeResult = Awaited<ReturnType<GiteaProbe["run"]>>;

export class FakeGithubScopes implements GithubScopes {
  readonly calls: [host: string, token: string][] = [];
  #results = new Map<string, ScopesResult>();
  set(host: string, result: ScopesResult): void {
    this.#results.set(host, result);
  }
  async read(host: string, token: string): Promise<ScopesResult> {
    this.calls.push([host, token]);
    return this.#results.get(host) ?? ok(undefined);
  }
}

export class FakeGiteaProbe implements GiteaProbe {
  readonly calls: [baseUrl: string, token: string][] = [];
  #results = new Map<string, ProbeResult>();
  set(baseUrl: string, result: ProbeResult): void {
    this.#results.set(baseUrl, result);
  }
  async run(baseUrl: string, token: string): Promise<ProbeResult> {
    this.calls.push([baseUrl, token]);
    return this.#results.get(baseUrl) ?? ok<readonly GiteaScope[]>([]);
  }
}

export class InMemoryConnectionRepository implements ConnectionRepository {
  #rows = new Map<AccountRef, Connection>();
  #scopes = new Map<AccountRef, { report: ScopeReport; checkedAt: Date }>();
  async add(c: Connection): Promise<boolean> {
    if (this.#rows.has(c.ref)) return false;
    this.#rows.set(c.ref, c);
    return true;
  }
  async saveReport(ref: AccountRef, report: ScopeReport, checkedAt: Date): Promise<boolean> {
    if (!this.#rows.has(ref)) return false;
    this.#scopes.set(ref, { report, checkedAt });
    return true;
  }
  async get(ref: AccountRef): Promise<Connection | undefined> {
    return this.#rows.get(ref);
  }
  async list(): Promise<readonly ListedConnection[]> {
    const rows = [...this.#rows.values()].map((c): ListedConnection => {
      const scope = this.#scopes.get(c.ref);
      return scope === undefined ? c : { ...c, scope };
    });
    return rows.toSorted(
      (a, b) =>
        a.connectedAt.getTime() - b.connectedAt.getTime() ||
        (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0),
    );
  }
}

export type LogRecord = { level: LogLevel; msg: string; fields: LogFields };

/** A `Logger` that collects every line, including those of children. */
export function recordingLogger(): { logger: Logger; records: LogRecord[] } {
  const records: LogRecord[] = [];
  const make = (base: LogFields): Logger => {
    const write = (level: LogLevel) => (msg: string, fields?: LogFields) => {
      records.push({ level, msg, fields: { ...base, ...fields } });
    };
    return {
      debug: write("debug"),
      info: write("info"),
      warn: write("warn"),
      error: write("error"),
      child: (fields) => make({ ...base, ...fields }),
    };
  };
  return { logger: make({}), records };
}

export type FakeForgeAdapters = ForgeAdapters & {
  readonly gh: FakeGhCli;
  readonly tea: FakeTeaLogins;
  readonly githubScopes: FakeGithubScopes;
  readonly giteaProbe: FakeGiteaProbe;
};

/** Fresh fakes for every port plus a new `KnownTokens`. */
export function fakeForgeAdapters(): FakeForgeAdapters {
  return {
    gh: new FakeGhCli(),
    tea: new FakeTeaLogins(),
    githubScopes: new FakeGithubScopes(),
    giteaProbe: new FakeGiteaProbe(),
    knownTokens: createKnownTokens(),
  };
}
