# Forge Accounts Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`forge-accounts`, `app-config`, `composition-root`) and `design.md`.

**Goal:** Forge accounts taken from `gh` and `tea`, connections stored without tokens, tokens read on demand with a 5-minute memory cache, and scope checks that return the exact fix.

**Architecture:** New package `@livespec/forge` with pure domain functions, five ports plus a `KnownTokens` holder, in-memory fakes, four services (`AccountDirectory`, `ForgeConnections`, `TokenSource`, `ScopeCheck`) and thin adapters (`Bun.spawn` gh, tea YAML file, `fetch` GitHub/Gitea, Kysely repository). `@livespec/config` adds the `forge` section so the package never reads the environment. The composition root migrates `forge` and binds the services.

**Tech Stack:** Bun 1.4 (`Bun.spawn`, `Bun.YAML`, `Bun.serve` in tests, `bun:test`), TypeScript strict, Kysely on `bun:sqlite` via `@livespec/store`, `@livespec/di`, valibot (config only). No new third-party dependency.

## Global Constraints

- Bun only (`bun`, `bunx`); exact versions; workspace deps as `"workspace:*"`; `"license": "SEE LICENSE IN LICENSE.md"` in the new `package.json`.
- No module outside `packages/config/src` reads `process.env`, `Bun.env`, `process.argv` or `import.meta.env` (repo test `tests/repo/config-env.test.ts`).
- `@livespec/forge` must not import `@livespec/di` (repo test `tests/repo/di-guard.test.ts`); only `apps/web` composes.
- Fallible operations return `Result<T, DomainError<ForgeErrorCode>>` (`Async` from `@livespec/contracts`); never throw across a port, never include a token in a message.
- A token is never: put on argv, written to SQLite or a file, logged, set as a span attribute, or included in an error message.
- Token cache TTL exactly `300_000` ms by the `Clock` port; marker line exactly `🤖 Written by the livespec agent on behalf of @<user>.`.
- Every task ends with `bun run check` green for the touched packages (typecheck, `oxlint --deny-warnings`, `oxfmt --check`, `bun test`).
- TDD: each step writes the failing test first; skills `coding-standards`, `ddd-standards`.

## Review Focus

1. `gh auth status --json hosts` with a host whose array is empty or an account with `state: "error"` → still listed by login (connect is about identity; the token read reports the problem). Test in Task 3 (`listAccounts keeps accounts in error state`).
2. tea config with a login whose `url` has a path prefix (`https://h/gitea`) → host is the authority, base URL keeps the path, probes and settings URL append to it. Test in Task 3 (`gitea base url keeps a path prefix`) and Task 2 (`new-token instructions keep a path prefix`).
3. `gh auth token` printing a trailing newline or a stderr warning about refreshable tokens with exit 0 → token is the trimmed stdout, stderr ignored. Test in Task 3 (`readToken trims stdout and ignores stderr warnings`).
4. A failed token read must not be cached: the next request reads again. Test in Task 5 (`failed read is not cached`).
5. `X-OAuth-Scopes` with irregular spacing or empty value → split on `,`, trim, drop empties. Test in Task 2 (`parseScopeHeader tolerates spacing and empty`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AppConfig.forge` | modified (`@livespec/config`) | `forge: Readonly<{ teaConfig: string \| undefined; teaConfigPaths: readonly string[] }>` | yes |
| `Section` / `SECTIONS` | modified | adds `"forge"` (last) | yes |
| config key `forge.tea_config` | new | `config.toml [forge] tea_config = "<path>"`, env `LIVESPEC_FORGE_TEA_CONFIG`, non-empty string, relative → resolved against data dir | yes |
| `ForgeKind` | new | `"github" \| "gitea"` | yes |
| `AccountRef` | new | `string` (opaque; `github:<host>:<user>` or `gitea:<host>:<login>`) | yes |
| `ForgeAccount` | new | `{ readonly ref: AccountRef; readonly forge: ForgeKind; readonly host: string; readonly user: string; readonly teaLogin?: string; readonly baseUrl?: string }` (`teaLogin`, `baseUrl` set iff gitea) | yes |
| `Connection` | new | `ForgeAccount & { readonly connectedAt: Date }` | yes |
| `AccountList` | new | `{ readonly accounts: readonly ForgeAccount[]; readonly failures: readonly { readonly forge: ForgeKind; readonly error: DomainError<ForgeErrorCode> }[] }` | yes |
| `GithubScope` / `GiteaScope` | new | `"repo" \| "read:org" \| "workflow"` / `"write:repository" \| "write:issue" \| "read:user" \| "read:organization"` | yes |
| `ScopeFix` | new | `{ kind: "command"; command: string } \| { kind: "new-token"; settingsUrl: string; scopes: readonly GiteaScope[]; commands: readonly string[] }` | yes |
| `ScopeReport` | new | `{ status: "ok" } \| { status: "missing"; missing: readonly string[]; fix: ScopeFix } \| { status: "unknown"; reason: string }` | yes |
| `TeaLogin` | new | `{ readonly name: string; readonly url: string; readonly user: string; readonly token: string }` (user/token `""` when absent) | no |
| `KnownTokens` | new | `interface KnownTokens { add(token: string): void; list(): readonly string[]; clear(): void }`; `createKnownTokens(): KnownTokens` | yes |
| `GhAccount` | new | `{ readonly host: string; readonly user: string }` | no |
| port `GhCli` | new | `listAccounts(): Async<readonly GhAccount[], ForgeErrorCode>`; `readToken(host: string, user: string): Async<string, ForgeErrorCode>` | yes |
| port `TeaLogins` | new | `list(): Promise<readonly TeaLogin[]>` (every entry with non-empty name and url; never fails; missing/malformed → `[]`) | yes |
| port `GithubScopes` | new | `read(host: string, token: string): Async<readonly string[] \| undefined, ForgeErrorCode>` (`undefined` = header absent) | yes |
| port `GiteaProbe` | new | `run(baseUrl: string, token: string): Async<readonly GiteaScope[], ForgeErrorCode>` (returns the missing scopes) | yes |
| port `ConnectionRepository` | new | `add(c: Connection): Promise<void>` (insert if absent); `get(ref: AccountRef): Promise<Connection \| undefined>`; `list(): Promise<readonly Connection[]>` (by `connectedAt`, then ref) | yes |
| `AccountDirectory` | new | `list(): Promise<AccountList>` | yes |
| `ForgeConnections` | new | `connect(ref: AccountRef): Async<Connection, ForgeErrorCode>`; `get(ref): Async<Connection, ForgeErrorCode>`; `list(): Promise<readonly Connection[]>` | yes |
| `TokenSource` | new | `token(c: Connection): Async<string, ForgeErrorCode>`; `fresh(c: Connection): Async<string, ForgeErrorCode>`; `clear(): void` | yes |
| `ScopeCheck` | new | `check(c: Connection, opts?: { workflow?: boolean }): Async<ScopeReport, ForgeErrorCode>` | yes |
| `markerLine` | new | `(c: Pick<ForgeAccount, "user">) => string` | yes |
| `redactTokens` | new | `(text: string, tokens: readonly string[]) => string` (longest first, `***`) | yes |
| `forgeMigrations` / `ForgeTables` | new | `ModuleMigrations` `{ module: "forge", migrations: { "202612070100_forge_create_connections": … } }` (sorts after `202612070000_store_create_effects`); `ForgeTables = { forge_connections: { ref: string; forge: ForgeKind; host: string; user: string; tea_login: string \| null; base_url: string \| null; created_at: number } }` | yes |
| SQL table `forge_connections` | new | `ref text primary key, forge text not null check (forge in ('github','gitea')), host text not null, user text not null, tea_login text, base_url text, created_at integer not null` | no |
| DI tokens | new | `AccountDirectoryToken`, `ForgeConnectionsToken`, `TokenSourceToken`, `ScopeCheckToken` in `apps/web/src/lib/server/composition/tokens.ts`; `AppDatabase = OutboxTables & ForgeTables` | no |
| `ForgeAdapters` | new (`packages/forge/src/ports.ts`, exported) | `{ readonly gh: GhCli; readonly tea: TeaLogins; readonly githubScopes: GithubScopes; readonly giteaProbe: GiteaProbe; readonly knownTokens: KnownTokens }` | yes |
| `AppAdapters` | modified | adds `forge: ForgeAdapters` | no |
| `composeApp` deps | modified | `deps: { err?: (m: string) => void; forge?: (config: AppConfig, knownTokens: KnownTokens) => ForgeAdapters }` | no |
| `DeepPartial` (`@livespec/config/testing`) | modified | arrays kept whole: `T[K] extends readonly unknown[] ? T[K] : T[K] extends object ? DeepPartial<T[K]> : T[K]` | no |
| `@livespec/forge/testing` | new | `FakeGhCli`, `FakeTeaLogins`, `FakeGithubScopes`, `FakeGiteaProbe`, `InMemoryConnectionRepository`, `recordingLogger()`, `fakeForgeAdapters()` | yes |

---

## Task 1: Config `forge` section — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/config/src/app-config.ts`, `packages/config/src/defaults.ts`, `packages/config/src/fields.ts`, `packages/config/src/merge.ts`, `packages/config/src/load.ts`, `packages/config/src/testing.ts`
- Create: `packages/config/src/tea-paths.ts`, `packages/config/src/tea-paths.test.ts`
- Test: `packages/config/src/load.test.ts`, `packages/config/src/fields.test.ts`, `packages/config/src/testing.test.ts`

**Interfaces:**
- Produces: `AppConfig.forge` (Contracts); `resolveTeaConfigPaths(input: { teaConfig: string | undefined; dataDir: string; env: ProcessInput["env"]; platform: NodeJS.Platform; home: string }): readonly string[]`.

- [ ] **Step 1: Failing tests** in `tea-paths.test.ts`: Linux no XDG → `["/h/.config/tea/config.yml", "/h/.tea/tea.yml"]`; `XDG_CONFIG_HOME=/x` → `["/x/tea/config.yml", "/h/.tea/tea.yml"]`; empty `XDG_CONFIG_HOME` treated as unset; darwin → `["/h/Library/Application Support/tea/config.yml", "/h/.tea/tea.yml"]`; `teaConfig: "/etc/tea.yml"` → `["/etc/tea.yml"]`; `teaConfig: "tea.yml"`, dataDir `/d` → `["/d/tea.yml"]`.
- [ ] **Step 2:** Run `bun test packages/config/src/tea-paths.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement `resolveTeaConfigPaths` in `tea-paths.ts` (pure, `node:path` `join`/`resolve`).
- [ ] **Step 4: Failing tests** in `load.test.ts`, named after the delta scenarios: `Defaults when nothing is configured` asserts `config.forge.teaConfig` is `undefined` and `teaConfigPaths` equals `["/home/u/.config/tea/config.yml", "/home/u/.tea/tea.yml"]`; `Default tea lookup paths` (three loads: linux, linux+`XDG_CONFIG_HOME=/x`, darwin); `Configured tea config path` (env `LIVESPEC_FORGE_TEA_CONFIG=/etc/tea.yml`, and `[forge] tea_config = "/etc/tea.yml"` in the file); `Relative tea config path` (`tea_config = "tea.yml"` → `[<dir>/tea.yml]`); `config.forge.teaConfigPaths` is frozen (push throws); `LIVESPEC_FORGE_TEA_CONFIG=` empty counts as unset. In `fields.test.ts` add `LIVESPEC_FORGE_TEA_CONFIG` to the full env list and a non-empty-string case for `forge.tea_config`. In `testing.test.ts`: `testAppConfig({ forge: { teaConfigPaths: ["/t/tea.yml"] } }).forge.teaConfigPaths` equals `["/t/tea.yml"]` and typechecks.
- [ ] **Step 5:** Add `"forge"` to `Section` and `SECTIONS`; `forge: { teaConfig: undefined, teaConfigPaths: [] }` in `defaults`; field `text("forge", "teaConfig", "tea_config", "LIVESPEC_FORGE_TEA_CONFIG")` in `fields.ts`; `forge` in `draftOf`; in `loadAppConfig` set `teaConfigPaths` from `resolveTeaConfigPaths` after `merge` and before `deepFreeze`; `testAppConfig` merges `overrides.forge`; `DeepPartial` keeps arrays whole (Contracts).
- [ ] **Step 6:** Run `bun test packages/config` → PASS (existing file-store/toml tests still pass with the extra section; unknown-keys scenario unchanged).
- [ ] **Step 7:** Commit `feat(config): add forge section with tea config lookup paths`.

---

## Task 2: `@livespec/forge` domain, ports and fakes — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/forge/package.json`, `packages/forge/README.md`, `packages/forge/src/index.ts`, `packages/forge/src/domain/account.ts`, `packages/forge/src/domain/scopes.ts`, `packages/forge/src/domain/fixes.ts`, `packages/forge/src/domain/marker.ts`, `packages/forge/src/domain/redact.ts`, `packages/forge/src/domain/known-tokens.ts`, `packages/forge/src/ports.ts`, `packages/forge/src/testing.ts`, and a `*.test.ts` next to each domain file plus `packages/forge/src/testing.test.ts`
- Modify: `bun.lock` (via `bun install`)

**Interfaces:**
- Produces: `ForgeKind`, `AccountRef`, `ForgeAccount`, `Connection`, `GhAccount`, `TeaLogin`, `githubAccount(a: GhAccount): ForgeAccount`, `giteaAccount(l: TeaLogin): ForgeAccount | undefined` (undefined when URL invalid), `hostOf(url: string): string | undefined`, `REQUIRED_GITHUB_SCOPES`, `GITEA_SCOPES` (order `write:repository, write:issue, read:user, read:organization`), `parseScopeHeader(value: string): string[]`, `missingGithubScopes(granted: readonly string[], workflow: boolean): GithubScope[]`, `githubFix(c: ForgeAccount, missing): ScopeFix`, `giteaFix(c: ForgeAccount): ScopeFix`, `markerLine`, `redactTokens`, `createKnownTokens`, the five ports and the fakes (Contracts). `index.ts` exports domain and ports only; Task 6 adds the adapter, store and service exports so Tasks 3–5 never edit it.

- [ ] **Step 1:** Copy `packages/sample` to `packages/forge`, rename to `@livespec/forge`, `exports` `"."` → `./src/index.ts` and `"./testing"` → `./src/testing.ts`, dependencies `@livespec/contracts` and `@livespec/store` as `workspace:*` and `kysely` `0.29.9` (exact, same as `@livespec/store`); `bun install`; `bun test tests/repo` → PASS.
- [ ] **Step 2: Failing tests** `account.test.ts`: `githubAccount({host:"github.com",user:"bob"}).ref === "github:github.com:bob"`; `giteaAccount({name:"work",url:"https://git.example:3000",user:"dana",token:"t"})` → ref `gitea:git.example:3000:work`, host `git.example:3000`, `baseUrl` `https://git.example:3000`, no `token` key; `gitea base url keeps a path prefix`: url `https://h/gitea/` → `baseUrl` `https://h/gitea` (trailing slash removed), host `h`; invalid url → `undefined`.
- [ ] **Step 3:** Implement `domain/account.ts`. Run tests → PASS.
- [ ] **Step 4: Failing tests** `scopes.test.ts`: `parseScopeHeader tolerates spacing and empty` (`" repo,read:org ,, "` → `["repo","read:org"]`, `""` → `[]`); `missingGithubScopes(["repo","read:org","gist"], false)` → `[]`; `(["repo"], false)` → `["read:org"]`; `(["repo","read:org"], true)` → `["workflow"]`; `([], true)` → `["repo","read:org","workflow"]`; `(["repo","admin:org"], false)` and `(["repo","write:org"], false)` → `[]`.
- [ ] **Step 5:** Implement `domain/scopes.ts`. Run → PASS.
- [ ] **Step 6: Failing tests** `fixes.test.ts`: `githubFix(bob@github.com, ["read:org"])` → `{kind:"command", command:"gh auth refresh -h github.com -u bob -s read:org"}`; three scopes → `-s repo,read:org,workflow`; `giteaFix(work@https://git.example:3000)` → `settingsUrl` `https://git.example:3000/user/settings/applications`, `scopes` all four in order, `commands` `["tea login delete work", "tea login add --name work --url https://git.example:3000 --token <new token>"]`; `new-token instructions keep a path prefix` (`https://h/gitea` → `https://h/gitea/user/settings/applications`).
- [ ] **Step 7:** Implement `domain/fixes.ts`. Run → PASS.
- [ ] **Step 8: Failing tests** `marker.test.ts` (`markerLine({user:"bob"})` → `🤖 Written by the livespec agent on behalf of @bob.`) and `redact.test.ts` (each token → `***`; a token containing another is removed whole; empty tokens ignored).
- [ ] **Step 9:** Implement `domain/marker.ts`, `domain/redact.ts` (port of pi-livespec `src/accounts/redact.ts`) and `domain/known-tokens.ts` (Set-backed; test: add/list/clear, empty strings ignored). Run → PASS.
- [ ] **Step 10: Failing tests** `testing.test.ts`: `FakeGhCli` — `setAccounts`, `setActive(host,user)` does not change `readToken(host,"bob")`, `setToken(host,user,token)`, `failList(code)`, `failToken(host,user,code)`, `hold()` returns a release function so a pending read can be observed, `calls` records `["listAccounts"]`/`["readToken", host, user]`; `InMemoryConnectionRepository.add` twice keeps the first `connectedAt`; `recordingLogger()` collects `{level,msg,fields}` including children; `fakeForgeAdapters()` returns fresh fakes plus a `KnownTokens`.
- [ ] **Step 11:** Write `ports.ts` (Contracts shapes) and `testing.ts` fakes (`FakeTeaLogins` `set(logins)`; `FakeGithubScopes` `set(host, result)` + `calls`; `FakeGiteaProbe` `set(baseUrl, result)` + `calls`); `index.ts` re-exports domain and ports. Run `bun test packages/forge` → PASS.
- [ ] **Step 12:** `bun run check` → PASS. Commit `feat(forge): add forge account domain, ports and fakes`.

---

## Task 3: Adapters for gh, tea config, GitHub and Gitea — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/forge/src/adapters/gh-cli.ts`, `packages/forge/src/adapters/tea-config.ts`, `packages/forge/src/adapters/github-scopes.ts`, `packages/forge/src/adapters/gitea-probe.ts`, `packages/forge/src/adapters/http.ts` (status → code mapping shared by the two HTTP adapters), and `*.test.ts` next to each; `packages/forge/test/fixtures/fake-gh` (executable shell script reading `FAKE_GH_*` files)

**Interfaces:**
- Consumes: ports, `TeaLogin`, `GhAccount`, `redactTokens`, `KnownTokens`, `GITEA_SCOPES` (Task 2).
- Produces: `createGhCli(opts: { command?: string; env?: Record<string, string>; knownTokens: KnownTokens }): GhCli`, `createTeaLogins(paths: readonly string[]): TeaLogins`, `createGithubScopes(opts?: { fetch?: typeof fetch; apiBase?: (host: string) => string }): GithubScopes`, `createGiteaProbe(opts?: { fetch?: typeof fetch }): GiteaProbe`. `command` defaults to `"gh"`; `env` is passed to `Bun.spawn` only by tests, which must include `PATH` (and `HOME`) themselves; prod passes nothing so the child inherits the parent environment without the package reading it. The fixture script is committed with mode `0755`.

- [ ] **Step 1: Failing tests** `gh-cli.test.ts` using the fake `gh` script via `command`: `Every account of every host is listed` (fixture JSON with `github.com` [alice active, bob] and `ghe.example` [carol] → three `GhAccount` in order); `listAccounts keeps accounts in error state`; duplicates removed per host; `gh is not installed` (command `/nonexistent/gh` → `unavailable`); non-zero exit → `unavailable`; `Unexpected gh output` (`"not json"` → `invalid`, message contains `gh auth status`); `listAccounts` uses `auth status --json hosts`; `readToken` runs exactly `auth token -h github.com -u bob` (script logs argv) and never receives the token on argv; `readToken trims stdout and ignores stderr warnings`; non-zero exit → `unauthorized`; empty stdout → `unauthorized`; `Error output is redacted` (token added to `KnownTokens`; script prints it on stderr and exits 1 → message contains `***`, not the token).
- [ ] **Step 2:** Run → FAIL. Implement `gh-cli.ts` with `Bun.spawn([command, ...args], { stdout: "pipe", stderr: "pipe", env })`, spawn errors caught into `unavailable`; message = fixed text + redacted first stderr line.
- [ ] **Step 3:** Run → PASS.
- [ ] **Step 4: Failing tests** `tea-config.test.ts` on temp files: entries without `name` or `url` skipped; entries without `user` or `token` kept with `""`; `First readable path wins` (first path missing); `Malformed tea config` (`"logins: [ :"` → `[]`); no file at any path → `[]`; non-array `logins` → `[]`. `tea is never run` is asserted by a grep-style test: the adapter source contains no `spawn` (read the file text).
- [ ] **Step 5:** Implement `tea-config.ts` with `Bun.file(path).text()` per candidate and `Bun.YAML.parse` (port of pi-livespec `src/forge/tea-config.ts` `teaLogins`, minus `GITEA_TOKEN`, token and user optional). Run → PASS.
- [ ] **Step 6: Failing tests** `github-scopes.test.ts` against `Bun.serve` on port 0 with `apiBase` pointing at it: `All scopes granted` header → `["repo","read:org","gist"]`; request has `Authorization: Bearer <token>` and path `/user`; header absent → `undefined` (Fine-grained token); `GitHub failed answers` 401 → `unauthorized`, 429 → `rate-limited`, 403 with `X-RateLimit-Remaining: 0` → `rate-limited`, 502 → `unavailable`, 404 → `invalid`; closed port → `unavailable`; no error message contains the token. `Enterprise host API`: with an injected `fetch` recording the request, `read("ghe.example", t)` requests exactly `https://ghe.example/api/v3/user` and `read("github.com", t)` requests `https://api.github.com/user`; every request uses `redirect: "error"`; a 302 from the server is not followed (→ `unavailable`, token not sent to the target).
- [ ] **Step 7:** Implement `http.ts` (`statusError(status, headers, kind: "github" | "gitea")`) and `github-scopes.ts`. Run → PASS.
- [ ] **Step 8: Failing tests** `gitea-probe.test.ts` against `Bun.serve` acting as Gitea: `Probe routes` (records `GET /api/v1/user`, `GET /api/v1/user/orgs`, `POST /api/v1/user/repos` body `{}`, `POST /api/v1/repos/livespec-scope-probe/livespec-scope-probe/issues` body `{}`, all with `Authorization: token <token>`); `All probes pass` (200, 200, 422, 404 → `[]`); only issue probe 403 `token does not have at least one of required scope(s), required=[write:issue]` → `["write:issue"]`; `Other 403 is not a missing scope`; `Revoked token` (user probe 401 → `unauthorized`); `Server error` (orgs probe 500 → `unavailable`); base URL with path prefix is honoured; requests use `redirect: "error"`; a 302 answer → `unavailable`.
- [ ] **Step 9:** Implement `gitea-probe.ts` (four requests via `Promise.all`; first failure code by precedence `unauthorized` > `unavailable`; missing listed in `GITEA_SCOPES` order). Run → PASS.
- [ ] **Step 10:** `bun run check` → PASS. Commit `feat(forge): add gh, tea config, GitHub and Gitea adapters`.

---

## Task 4: Connection storage — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Easy
**Blocked by:** Task 2

**Files:**
- Create: `packages/forge/src/store/schema.ts` (`ForgeTables`, `forgeMigrations`), `packages/forge/src/store/connection-repository.ts`, `packages/forge/test/repository-contract.ts` (shared suite, outside `src/`), `packages/forge/src/store/connection-repository.test.ts`, `packages/forge/src/store/in-memory-repository.test.ts` (runs the shared suite against `InMemoryConnectionRepository`)

**Interfaces:**
- Consumes: `ConnectionRepository`, `Connection` (Task 2); `ModuleMigrations`, `storeMigrations`, `migrateToLatest` from `@livespec/store`; `createTestStore` from `@livespec/store/testing`.
- Produces: `forgeMigrations`, `ForgeTables`, `createConnectionRepository<DB extends ForgeTables>(db: Kysely<DB>): ConnectionRepository` (casts internally to `Kysely<ForgeTables>` once, with a comment, if the generic table lookup does not typecheck), `connectionRepositoryContract(make: () => Promise<{ repo: ConnectionRepository } & AsyncDisposable>)`.

- [ ] **Step 1: Failing shared suite** `repositoryContract`: add then get returns equal fields including `connectedAt`; `add` twice keeps the first `connectedAt` and `list` length 1; `list` ordered by `connectedAt`; unknown ref → `undefined`; gitea record keeps `teaLogin`, `baseUrl`, host `git.example:3000` (`Reference with a port`).
- [ ] **Step 2:** Run against Kysely repo on `createTestStore({ modules: [forgeMigrations] })` → FAIL.
- [ ] **Step 3:** Implement schema (DDL as in Contracts) and repository (`insertInto … onConflict((oc) => oc.column("ref").doNothing())`; `created_at` as epoch ms). Run both suites → PASS.
- [ ] **Step 4:** Test `forge migration runs on an existing database`: migrate a fresh test store with `[storeMigrations]` only, then with `[storeMigrations, forgeMigrations]` → second run applies exactly `202612070100_forge_create_connections` and does not throw. Test that the table has exactly the columns of the Contracts row (`pragma table_info(forge_connections)`), so no token column can appear unnoticed.
- [ ] **Step 5:** `bun run check` → PASS. Commit `feat(forge): store forge connections`.

---

## Task 5: Forge services — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/forge/src/services/account-directory.ts`, `packages/forge/src/services/forge-connections.ts`, `packages/forge/src/services/token-reader.ts`, `packages/forge/src/services/token-source.ts`, `packages/forge/src/services/scope-check.ts`, and `*.test.ts` next to each

**Interfaces:**
- Consumes: ports, fakes, domain functions (Task 2); `Clock`, `Logger`, `ManualClock`, `noopLogger` from `@livespec/contracts`(`/fakes`).
- Produces: `createAccountDirectory(d: { gh: GhCli; tea: TeaLogins }): AccountDirectory`; `createForgeConnections(d: { directory: AccountDirectory; repo: ConnectionRepository; clock: Clock; logger: Logger }): ForgeConnections`; `readToken(d: { gh: GhCli; tea: TeaLogins }, c: Connection): Async<string, ForgeErrorCode>` (`token-reader.ts`, no caching); `createTokenSource(d: { gh: GhCli; tea: TeaLogins; clock: Clock; logger: Logger; knownTokens: KnownTokens; ttlMs?: number }): TokenSource` (caching over `readToken`) (`TOKEN_TTL_MS = 300_000`); `createScopeCheck(d: { tokens: TokenSource; githubScopes: GithubScopes; giteaProbe: GiteaProbe; logger: Logger }): ScopeCheck`.

- [ ] **Step 1: Failing tests** `account-directory.test.ts`: GitHub then Gitea order; Gitea logins without user or token not offered; `gh missing, tea logins still offered` (`failList("unavailable")` → accounts contain `work`, `failures` `[{forge:"github", error.code:"unavailable"}]`); no account object has a `token` property (`JSON.stringify` does not contain the fake token).
- [ ] **Step 2:** Implement `account-directory.ts` (both sources via `Promise.all`). Run → PASS.
- [ ] **Step 3: Failing tests** `forge-connections.test.ts`: `Connect a discovered account`; `Connect twice` (second connect after `clock.advance` returns the first `connectedAt`); `Account no longer logged in` (`not-found`, repo empty); `Source unavailable while connecting` (`unavailable`, repo empty); `Unknown reference`; logger records the ref only.
- [ ] **Step 4:** Implement `forge-connections.ts` (`connect`: list → failure of the ref's forge (prefix before first `:` only to pick which failure applies) → find by exact ref → `repo.add` → `repo.get`). Run → PASS.
- [ ] **Step 5a: Failing tests** `token-reader.test.ts`: GitHub calls `readToken(host, user)`; Gitea matches login name, host and user: `Gitea token from the tea login`, `tea login removed` (`not-found`), `tea login re-added for another account` (other url or other user → `not-found`), `tea login without a token` (`unauthorized`). Implement `token-reader.ts`. Run → PASS.
- [ ] **Step 5: Failing tests** `token-source.test.ts` with `FakeGhCli` and `ManualClock`: `Active gh account does not matter` (active alice, token is bob's, call `["readToken","github.com","bob"]`); `Switching the active account keeps the token` (switch active, advance 300_000, still bob's); `Cached within five minutes` (advance 299_000 → one call); `Re-read after five minutes` (advance 300_000 → two calls, second returns updated token); `Concurrent requests share one read` (`hold()`, two `token()` calls, release → one call, same value); `failed read is not cached`; `gh has no token for the user` (`unauthorized`); `fresh` bypasses and replaces the cache; `stale pending read does not overwrite fresh` (hold a `token()` read, run `fresh()` with a new token, release the old read → later `token()` returns the fresh token); every read token is in `knownTokens.list()` and stays there after expiry; `clear()` empties cache and `KnownTokens`; `Logs hold no token` (recording logger never contains the token).
- [ ] **Step 6:** Implement `token-source.ts`: `Map<AccountRef, { generation: number; token?: string; readAt?: number; pending?: Promise<…> }>`; a settling read writes only if its generation is current; a failed read removes its entry only if its generation is still current. Run → PASS.
- [ ] **Step 7: Failing tests** `scope-check.test.ts`: GitHub `All scopes granted`, `Missing scope yields the exact command`, `Workflow scope only when asked` (both with and without), `Several missing scopes in one command`, `Broader org scope satisfies read:org`, `Fine-grained token` (`unknown`), `Check reads a fresh token` (token read 60 s ago, check → second `readToken` call, later `token()` returns the new value); Gitea `Missing write:issue yields new-token instructions` (exact `ScopeFix` from the spec), all-granted → `ok`; port failures propagate (`unauthorized`, `rate-limited`, `unavailable`); recording logger has no token; an `http://` Gitea base URL logs one warning with the ref and still checks (non-normative logging detail from design D10).
- [ ] **Step 8:** Implement `scope-check.ts` (uses `tokens.fresh`; GitHub `missingGithubScopes` + `githubFix`; Gitea missing from probe + `giteaFix`). Run → PASS.
- [ ] **Step 9:** `bun run check` → PASS. Commit `feat(forge): add account directory, connections, token source and scope check`.

---

## Task 6: Composition root wiring — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6
**Difficulty:** Normal
**Blocked by:** Task 1, Task 3, Task 4, Task 5

**Files:**
- Modify: `packages/forge/src/index.ts` (adapter, store and service exports), `apps/web/package.json` (devDependency `@livespec/forge: workspace:*`), `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`, `apps/web/src/lib/server/composition/compose.ts`, `tests/web/composition/wire.test.ts`, `tests/web/composition/compose.test.ts`, `bun.lock`
- Create: `tests/web/composition/forge-tokens.test.ts`

**Interfaces:**
- Consumes: everything produced by Tasks 1, 3, 4, 5.
- Produces: the four DI tokens; `AppAdapters.forge`.

- [ ] **Step 1: Failing tests** in `wire.test.ts`: `container from fakes` now passes `forge` fakes and also resolves the four forge tokens; `store is closed last` unchanged; token cache and `KnownTokens` are cleared on dispose (`knownTokens.list()` empty after `app.dispose()`).
- [ ] **Step 2:** Add tokens and `AppDatabase = OutboxTables & ForgeTables`; in `wireApp` bind `ConnectionRepository` internally from `a.store`, and the four services as `singleton` factories (TokenSource `dispose: (t) => t.clear()`), bound after the store; add the barrel exports to `packages/forge/src/index.ts`. Run → PASS.
- [ ] **Step 3: Failing tests** in `compose.test.ts` (every compose call passes `deps.forge` built from the real tea reader plus `FakeGhCli`, so the machine's `gh` never runs): `container from AppConfig` also selects from `forge_connections` (empty) and resolves the forge tokens; `Tea config path reaches the forge services` (write temp tea YAML with login `work`, `testAppConfig({ forge: { teaConfigPaths: [path] } })`, `AccountDirectory.list()` includes `gitea:…:work`); `Connection survives a restart` (connect a Gitea account, dispose, compose again on the same dir, `ForgeConnections.get` returns it).
- [ ] **Step 4:** In `composeApp` migrate `[storeMigrations, forgeMigrations]`; create `knownTokens = createKnownTokens()`; adapters = `deps.forge?.(config, knownTokens) ?? { gh: createGhCli({ knownTokens }), tea: createTeaLogins(config.forge.teaConfigPaths), githubScopes: createGithubScopes(), giteaProbe: createGiteaProbe(), knownTokens }`. Run → PASS.
- [ ] **Step 5: Failing test** `forge-tokens.test.ts` — `Database holds no token`: wire with a real test store and fakes whose tokens are `ghp_SECRET_1` and `gitea_SECRET_2`, connect both, read both tokens, run both scope checks, then for every table in `sqlite_master` select all rows and assert no value contains either token; also assert the SQLite file bytes do not contain them after `wal_checkpoint(TRUNCATE)`.
- [ ] **Step 6:** Run → PASS (no code change expected; fix the leak if it fails).
- [ ] **Step 7:** `bun run check` → PASS (typecheck incl. `svelte-check`, lint, format, tests, build). Commit `feat(web): wire forge account services`.

---

## Scenario → test

forge-accounts:
- Every account of every host is listed → `gh-cli.test.ts` "Every account of every host is listed" + `account-directory.test.ts` refs
- gh is not installed → `gh-cli.test.ts` "gh is not installed"
- Unexpected gh output → `gh-cli.test.ts` "Unexpected gh output"
- Usable logins are listed → `account-directory.test.ts` (Gitea logins without user or token not offered, refs) + `tea-config.test.ts` entry parsing + `account.test.ts` gitea ref
- First readable path wins → `tea-config.test.ts` "First readable path wins"
- Malformed tea config → `tea-config.test.ts` "Malformed tea config"
- tea is never run → `tea-config.test.ts` "tea is never run"
- gh missing, tea logins still offered → `account-directory.test.ts` "gh missing, tea logins still offered"
- Connect a discovered account → `forge-connections.test.ts` "Connect a discovered account"
- Connect twice → `forge-connections.test.ts` "Connect twice" + repository contract
- Unknown reference → `forge-connections.test.ts` "Unknown reference"
- Connection survives a restart → `compose.test.ts` "Connection survives a restart"
- Reference with a port → repository contract "Reference with a port"
- Account no longer logged in → `forge-connections.test.ts` "Account no longer logged in"
- Source unavailable while connecting → `forge-connections.test.ts` "Source unavailable while connecting"
- Active gh account does not matter → `token-source.test.ts` "Active gh account does not matter" + `gh-cli.test.ts` argv
- Switching the active account keeps the token → `token-source.test.ts` "Switching the active account keeps the token"
- gh has no token for the user → `token-source.test.ts` + `gh-cli.test.ts` non-zero exit
- Gitea token from the tea login → `token-reader.test.ts` "Gitea token from the tea login"
- tea login removed → `token-reader.test.ts` "tea login removed"
- tea login re-added for another account → `token-reader.test.ts` "tea login re-added for another account"
- tea login without a token → `token-reader.test.ts` "tea login without a token"
- Cached within five minutes → `token-source.test.ts` "Cached within five minutes"
- Re-read after five minutes → `token-source.test.ts` "Re-read after five minutes"
- Concurrent requests share one read → `token-source.test.ts` "Concurrent requests share one read"
- Database holds no token → `forge-tokens.test.ts` "Database holds no token"
- Logs hold no token → `token-source.test.ts` + `scope-check.test.ts` "Logs hold no token"
- Error output is redacted → `gh-cli.test.ts` "Error output is redacted"
- All scopes granted → `scope-check.test.ts` + `github-scopes.test.ts`
- Broader org scope satisfies read:org → `scopes.test.ts` + `scope-check.test.ts`
- Enterprise host API → `github-scopes.test.ts` "Enterprise host API"
- Fine-grained token → `github-scopes.test.ts` + `scope-check.test.ts` "Fine-grained token"
- Missing scope yields the exact command → `scope-check.test.ts` + `fixes.test.ts`
- Workflow scope only when asked → `scope-check.test.ts` "Workflow scope only when asked"
- Several missing scopes in one command → `scope-check.test.ts` + `fixes.test.ts`
- Check reads a fresh token → `scope-check.test.ts` "Check reads a fresh token"
- Probe routes → `gitea-probe.test.ts` "Probe routes"
- All probes pass → `gitea-probe.test.ts` "All probes pass"
- Other 403 is not a missing scope → `gitea-probe.test.ts` "Other 403 is not a missing scope"
- Missing write:issue yields new-token instructions → `scope-check.test.ts` + `fixes.test.ts`
- GitHub failed answers → `github-scopes.test.ts` "GitHub failed answers" + `scope-check.test.ts` propagation
- Revoked token → `gitea-probe.test.ts` "Revoked token"
- Server error → `gitea-probe.test.ts` "Server error"
- Marker line names the user → `marker.test.ts`

app-config:
- Defaults when nothing is configured → `load.test.ts` "Defaults when nothing is configured"
- The value is frozen → `load.test.ts` "The value is frozen" (existing) + teaConfigPaths frozen
- macOS browser default → `load.test.ts` "macOS browser default" (existing)
- Default tea lookup paths → `load.test.ts` "Default tea lookup paths" + `tea-paths.test.ts`
- Configured tea config path → `load.test.ts` "Configured tea config path"
- Relative tea config path → `load.test.ts` "Relative tea config path"

composition-root:
- Container from AppConfig → `compose.test.ts` "container from AppConfig"
- Settings reach the adapters → `compose.test.ts` "settings reach the adapters" (existing)
- Store is closed last → `wire.test.ts` "store is closed last"
- Container from fakes → `wire.test.ts` "container from fakes"
- Tea config path reaches the forge services → `compose.test.ts` "Tea config path reaches the forge services"
