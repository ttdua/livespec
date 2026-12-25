import {
  domainError,
  err,
  ok,
  type DomainError,
  type ForgeErrorCode,
  type ForgePort,
} from "@livespec/contracts";
import { InMemoryForge } from "@livespec/contracts/fakes";
import { systemClock } from "@livespec/contracts/system";
import {
  GITEA_SCOPES,
  REQUIRED_GITHUB_SCOPES,
  createKnownTokens,
  type AccountRef,
  type Connection,
  type ForgeAdapters,
  type GiteaForgeFactory,
  type GiteaProbe,
  type GiteaScope,
  type GithubForgeFactory,
  type GithubScopes,
  type GhCli,
  type TeaLogins,
} from "@livespec/forge";
import { FakeGhCli, FakeTeaLogins } from "@livespec/forge/testing";
import type { FixtureCounters } from "./fixture-counters.ts";

export const GITEA_HOST = "gitea.example.com";
const GITHUB_HOST = "github.com";

export type SeedRepository = {
  name: string;
  push?: boolean | undefined;
  issues?: boolean | undefined;
};

export interface ForgeFixture {
  readonly adapters: ForgeAdapters;
  readonly factories: { github: GithubForgeFactory; gitea: GiteaForgeFactory };
  /** GitHub users come from `gh`; Gitea names become tea logins on `gitea.example.com`. */
  seedAccounts(a: {
    github: readonly string[];
    gitea: readonly string[];
    ghFails?: ForgeErrorCode | undefined;
    /** `gh` lists the accounts this many times, then none (the account vanished). */
    dropAfterListings?: number | undefined;
  }): void;
  /**
   * Adds one GitHub account without touching the others (unlike `seedAccounts`, which starts
   * over); returns its ref. Seeding the same user twice is a no-op.
   */
  addAccount(user: string): AccountRef;
  /** Places an issue or pull request at a fixed number on the repository (`owner/name`). */
  seedItem(
    ref: AccountRef,
    repo: string,
    item: {
      number: number;
      kind: "issue" | "pull-request";
      title: string;
      state: "open" | "closed" | "merged";
    },
  ): void;
  /** Changes the state of a seeded item on the repository (`owner/name`). */
  setItemState(
    ref: AccountRef,
    repo: string,
    number: number,
    state: "open" | "closed" | "merged",
  ): void;
  /** Item listings, searches and reads by number of the account's forge fail with `unavailable` (the connection stays); `false` clears it. */
  failItemReads(ref: AccountRef, fail: boolean): void;
  /** The scopes the account's token reports; unset → everything required. */
  setScopes(ref: AccountRef, scopes: readonly string[]): void;
  /** Every scope check of the connection fails with `code`; `undefined` clears it. */
  failCheck(ref: AccountRef, code: ForgeErrorCode | undefined): void;
  /** Adds repositories (`owner/name`) to the connection's forge; returns their clone URLs. */
  addRepositories(ref: AccountRef, repos: readonly SeedRepository[]): string[];
  accountOf(ref: AccountRef): { host: string; user: string } | undefined;
  /** Swaps the inner fakes for fresh ones and forgets every seed. */
  reset(): void;
}

type Account = { host: string; user: string; token: string };

type State = {
  gh: FakeGhCli;
  tea: FakeTeaLogins;
  ghAccounts: readonly { host: string; user: string }[];
  ghFailure: ForgeErrorCode | undefined;
  ghListings: number;
  dropAfterListings: number | undefined;
  accounts: Map<AccountRef, Account>;
  refByToken: Map<string, AccountRef>;
  scopes: Map<AccountRef, readonly string[]>;
  checkFailures: Map<AccountRef, ForgeErrorCode>;
  itemReadFailures: Set<AccountRef>;
  forges: Map<AccountRef, InMemoryForge>;
};

function freshState(): State {
  return {
    gh: new FakeGhCli(),
    tea: new FakeTeaLogins(),
    ghAccounts: [],
    ghFailure: undefined,
    ghListings: 0,
    dropAfterListings: undefined,
    accounts: new Map(),
    refByToken: new Map(),
    scopes: new Map(),
    checkFailures: new Map(),
    itemReadFailures: new Set(),
    forges: new Map(),
  };
}

const githubRef = (user: string): AccountRef => `github:${GITHUB_HOST}:${user}`;
const giteaRef = (name: string): AccountRef => `gitea:${GITEA_HOST}:${name}`;

function ghWrapper(get: () => State, counters: FixtureCounters): GhCli {
  return {
    async listAccounts() {
      counters.count("ghCalls");
      const s = get();
      s.ghListings += 1;
      if (s.dropAfterListings !== undefined && s.ghListings > s.dropAfterListings) return ok([]);
      return s.gh.listAccounts();
    },
    async readToken(host, user) {
      counters.count("ghCalls");
      counters.count("tokenReads");
      return get().gh.readToken(host, user);
    },
  };
}

function scopeChecks(get: () => State, counters: FixtureCounters) {
  const failure = (token: string): ForgeErrorCode | undefined => {
    const s = get();
    const ref = s.refByToken.get(token);
    return ref === undefined ? undefined : s.checkFailures.get(ref);
  };
  const granted = (token: string): readonly string[] | undefined => {
    const s = get();
    const ref = s.refByToken.get(token);
    return ref === undefined ? undefined : s.scopes.get(ref);
  };
  const githubScopes: GithubScopes = {
    async read(_host, token) {
      counters.count("scopeChecks");
      const code = failure(token);
      if (code !== undefined) return err(domainError(code, "fixture scope check failed"));
      return ok(granted(token) ?? REQUIRED_GITHUB_SCOPES);
    },
  };
  const giteaProbe: GiteaProbe = {
    async run(_baseUrl, token) {
      counters.count("scopeChecks");
      const code = failure(token);
      if (code !== undefined) return err(domainError(code, "fixture scope check failed"));
      const have = granted(token);
      const missing: readonly GiteaScope[] =
        have === undefined ? [] : GITEA_SCOPES.filter((scope) => !have.includes(scope));
      return ok(missing);
    },
  };
  return { githubScopes, giteaProbe };
}

/**
 * The forge whose item listings and searches are counted as `forgeLists` and whose reads by
 * number are counted as `forgeReads`.
 */
function countingForge(
  forge: InMemoryForge,
  counters: FixtureCounters,
  readsFail: () => boolean,
): ForgePort {
  const readFailure = async (): Promise<
    ReturnType<typeof err<DomainError<ForgeErrorCode>>> | undefined
  > => (readsFail() ? err(domainError("unavailable", "fixture forge read failed")) : undefined);
  return {
    listRepositories: () => forge.listRepositories(),
    listOpenIssues: (repo) => forge.listOpenIssues(repo),
    searchIssues: (repo, text) => forge.searchIssues(repo, text),
    async listOpenItems(repo) {
      counters.count("forgeLists");
      return (await readFailure()) ?? forge.listOpenItems(repo);
    },
    async searchItems(repo, text) {
      counters.count("forgeLists");
      return (await readFailure()) ?? forge.searchItems(repo, text);
    },
    async getItems(repo, numbers) {
      counters.count("forgeReads");
      return (await readFailure()) ?? forge.getItems(repo, numbers);
    },
    getIssue: (repo, n) => forge.getIssue(repo, n),
    createIssue: (repo, issue) => forge.createIssue(repo, issue),
    ensureLabel: (repo, label) => forge.ensureLabel(repo, label),
    addLabels: (repo, n, labels) => forge.addLabels(repo, n, labels),
    removeLabel: (repo, n, label) => forge.removeLabel(repo, n, label),
    comment: (repo, n, body) => forge.comment(repo, n, body),
    closeIssue: (repo, n) => forge.closeIssue(repo, n),
    createPullRequest: (repo, pr) => forge.createPullRequest(repo, pr),
    updatePullRequest: (repo, n, patch) => forge.updatePullRequest(repo, n, patch),
    getPullRequest: (repo, n) => forge.getPullRequest(repo, n),
    closePullRequest: (repo, n) => forge.closePullRequest(repo, n),
    getChecks: (repo, n) => forge.getChecks(repo, n),
    squashMerge: (repo, n, opts) => forge.squashMerge(repo, n, opts),
    deleteBranch: (repo, branch) => forge.deleteBranch(repo, branch),
  };
}

function factories(forgeOf: (ref: AccountRef) => ForgePort) {
  const make = (kind: Connection["forge"]) => ({
    forConnection(c: Connection) {
      if (c.forge !== kind) {
        return err(domainError("invalid", `${c.ref} is not a ${kind} connection`));
      }
      return ok(forgeOf(c.ref));
    },
  });
  return { github: make("github"), gitea: make("gitea") };
}

export function createForgeFixture(counters: FixtureCounters): ForgeFixture {
  let state = freshState();
  const get = () => state;
  const tea: TeaLogins = { list: () => get().tea.list() };
  const forgeOf = (ref: AccountRef): InMemoryForge => {
    const found = state.forges.get(ref);
    if (found !== undefined) return found;
    const created = new InMemoryForge({ marker: "fixture", clock: systemClock });
    state.forges.set(ref, created);
    return created;
  };
  const adapters: ForgeAdapters = {
    gh: ghWrapper(get, counters),
    tea,
    ...scopeChecks(get, counters),
    knownTokens: createKnownTokens(),
  };

  function seedAccounts(a: Parameters<ForgeFixture["seedAccounts"]>[0]): void {
    const s = state;
    const logins = a.gitea.map((name) => ({
      name,
      url: `https://${GITEA_HOST}`,
      user: name,
      token: `tok-${name}`,
    }));
    // Replace, not accumulate: a second seed starts from nothing.
    s.accounts.clear();
    s.refByToken.clear();
    s.forges.clear();
    s.scopes.clear();
    s.checkFailures.clear();
    s.itemReadFailures.clear();
    s.gh = new FakeGhCli();
    s.ghAccounts = a.github.map((user) => ({ host: GITHUB_HOST, user }));
    s.gh.setAccounts(s.ghAccounts);
    s.ghFailure = a.ghFails;
    s.dropAfterListings = a.dropAfterListings;
    if (s.ghFailure !== undefined) s.gh.failList(s.ghFailure);
    s.tea.set(logins);
    for (const user of a.github) {
      s.gh.setToken(GITHUB_HOST, user, `tok-${user}`);
      const ref = githubRef(user);
      s.accounts.set(ref, { host: GITHUB_HOST, user, token: `tok-${user}` });
      s.refByToken.set(`tok-${user}`, ref);
    }
    for (const login of logins) {
      const ref = giteaRef(login.name);
      s.accounts.set(ref, { host: GITEA_HOST, user: login.user, token: login.token });
      s.refByToken.set(login.token, ref);
    }
  }

  /** The account's forge and the repository `owner/name` on it. */
  function repoOf(ref: AccountRef, repo: string) {
    const account = state.accounts.get(ref);
    if (account === undefined) throw new Error(`no seeded account ${ref}`);
    const [owner = "", name = ""] = repo.split("/");
    return { forge: forgeOf(ref), repo: { host: account.host, owner, name } };
  }

  return {
    adapters,
    factories: factories((ref) =>
      countingForge(forgeOf(ref), counters, () => state.itemReadFailures.has(ref)),
    ),
    seedAccounts,
    addAccount(user) {
      const ref = githubRef(user);
      const s = state;
      if (s.accounts.has(ref)) return ref;
      s.ghAccounts = [...s.ghAccounts, { host: GITHUB_HOST, user }];
      s.gh.setAccounts(s.ghAccounts);
      s.gh.setToken(GITHUB_HOST, user, `tok-${user}`);
      s.accounts.set(ref, { host: GITHUB_HOST, user, token: `tok-${user}` });
      s.refByToken.set(`tok-${user}`, ref);
      return ref;
    },
    seedItem(ref, repo, item) {
      const found = repoOf(ref, repo);
      found.forge.seedItem(found.repo, item);
    },
    setItemState(ref, repo, number, itemState) {
      const found = repoOf(ref, repo);
      found.forge.setItemState(found.repo, number, itemState);
    },
    failItemReads(ref, fail) {
      if (fail) state.itemReadFailures.add(ref);
      else state.itemReadFailures.delete(ref);
    },
    setScopes: (ref, scopes) => void state.scopes.set(ref, scopes),
    failCheck(ref, code) {
      if (code === undefined) state.checkFailures.delete(ref);
      else state.checkFailures.set(ref, code);
    },
    addRepositories(ref, repos) {
      const account = state.accounts.get(ref);
      if (account === undefined) throw new Error(`no seeded account ${ref}`);
      const forge = forgeOf(ref);
      return repos.map((r) => {
        const [owner = "", name = ""] = r.name.split("/");
        forge.addRepository({
          repo: { host: account.host, owner, name },
          defaultBranch: "main",
          private: false,
          permissions: { push: r.push ?? true, issues: r.issues ?? true },
        });
        return `https://${account.host}/${owner}/${name}.git`;
      });
    },
    accountOf(ref) {
      const found = state.accounts.get(ref);
      return found === undefined ? undefined : { host: found.host, user: found.user };
    },
    reset() {
      state = freshState();
    },
  };
}
