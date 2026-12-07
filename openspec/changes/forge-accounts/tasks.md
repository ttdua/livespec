## 1. Config: `forge` section in AppConfig

Blocked by: none

- [x] 1.1 Add the `forge` section (`teaConfig`, `teaConfigPaths`) to `AppConfig`, `Section`/`SECTIONS` and `defaults` in `packages/config/src/` (design D8)
- [x] 1.2 Add the `forge.tea_config` field (`LIVESPEC_FORGE_TEA_CONFIG`, non-empty string) to `packages/config/src/fields.ts` and the merge draft
- [x] 1.3 Resolve `forge.teaConfigPaths` in `loadAppConfig` from the setting, `XDG_CONFIG_HOME`, platform and home (tea's lookup order)
- [x] 1.4 Tests in `packages/config/src/load.test.ts`, `fields.test.ts` (env list includes `LIVESPEC_FORGE_TEA_CONFIG`) and `testing.ts` (`DeepPartial` keeps arrays whole) for the app-config delta scenarios (defaults incl. `forge.teaConfig` unset, default tea lookup paths on Linux/XDG/macOS, configured tea config path from env and file)

## 2. Forge package: domain, ports and fakes

Blocked by: none

- [x] 2.1 Scaffold `packages/forge` (`@livespec/forge`, exports `.` and `./testing`, depends on `@livespec/contracts` and `@livespec/store`) from `packages/sample`; run `bun install`
- [x] 2.2 Domain types and connection references: `ForgeAccount`, `Connection`, account reference derivation (`github:<host>:<user>`, `gitea:<host>:<login>`; never parsed back), host authority and base URL from a tea URL
- [x] 2.3 Scope rules: required GitHub scopes (with optional `workflow`), `read:org` implied by `write:org`/`admin:org`, missing-scope ordering, required Gitea scopes
- [x] 2.4 Fix instructions: `gh auth refresh -h <host> -u <user> -s <scopes>` builder and the Gitea new-token instructions (settings URL, scopes, `tea login delete`/`tea login add` commands)
- [x] 2.5 `markerLine(connection)` and `redactTokens(text, tokens)`
- [x] 2.6 Ports in `packages/forge/src/ports.ts` (`GhCli`, `TeaLogins`, `GithubScopes`, `GiteaProbe`, `ConnectionRepository`), the `KnownTokens` holder and fakes in `packages/forge/src/testing.ts` (`FakeGhCli` with active account and call log, `FakeTeaLogins`, `FakeGithubScopes`, `FakeGiteaProbe`, `InMemoryConnectionRepository`)

## 3. Forge adapters: gh, tea config, GitHub and Gitea HTTP

Blocked by: 2

- [x] 3.1 `gh` CLI adapter (`Bun.spawn`): `listAccounts` parses `gh auth status --json hosts` (`unavailable` on spawn failure or non-zero exit, `invalid` naming `gh auth status` on bad shape); `readToken` runs `gh auth token -h <host> -u <user>` (`unauthorized` on non-zero or empty), stderr first line redacted with `KnownTokens`
- [x] 3.2 Tea config reader: first readable path of the given list, `Bun.YAML.parse`, returns every login with a non-empty `name` and `url` (user and token may be empty); malformed YAML or no file gives none; never spawns `tea` (port of pi-livespec `src/forge/tea-config.ts`)
- [x] 3.3 GitHub scope reader (`fetch`): API base per host (`api.github.com` / `<host>/api/v3`), `GET /user` with bearer token, parses `X-OAuth-Scopes` (absent → unknown), 401 → `unauthorized`, 429 or 403 with `X-RateLimit-Remaining: 0` → `rate-limited`, 5xx or network → `unavailable`, other → `invalid`; `redirect: "error"`
- [x] 3.4 Gitea prober (`fetch`): the four probe calls in parallel, 403 scope message → missing, 401 → `unauthorized`, other answers below 500 → granted, 5xx or network → `unavailable`; `redirect: "error"`
- [x] 3.5 Adapter tests against a local `Bun.serve` and a fake `gh` script passed as the adapter's `command`

## 4. Connection storage

Blocked by: 2

- [x] 4.1 `forgeMigrations` (module `forge`, migration `202612070100_forge_create_connections`, sorting after the store migration) and `ForgeTables` type for `forge_connections` (design D3)
- [x] 4.2 Kysely `ConnectionRepository`: insert-if-absent by reference, get, list in creation order
- [x] 4.3 Repository tests on `createTestStore` with `forgeMigrations`, including migrating a database that already ran only `storeMigrations`; shared repository contract run against both the Kysely repository and `InMemoryConnectionRepository`

## 5. Forge services

Blocked by: 2

- [x] 5.1 `AccountDirectory.list()`: GitHub then Gitea accounts (Gitea filtered to logins with user and token), per-source failures reported alongside the accounts found
- [x] 5.2 `ForgeConnections`: `connect(ref)` only for a currently discovered account (`not-found` otherwise), idempotent upsert, `get` (`not-found`), `list`
- [x] 5.3 Token reader (`token-reader.ts`, no cache) and `TokenSource` over it: `token(connection)` with 5-minute `Clock`-based cache and shared pending reads; `fresh(connection)` bypasses and replaces; Gitea token from the tea login matching name, host and user (`not-found` otherwise, `unauthorized` when empty); generation guard against stale pending reads; failed reads not cached; `dispose` clears the cache; every read token added to `KnownTokens`
- [x] 5.4 `ScopeCheck.check(connection, { workflow })`: fresh token, GitHub and Gitea reports (`ok` / `missing` with fix / `unknown`), failures as forge codes
- [x] 5.5 Service tests with the fakes and `ManualClock`, covering the forge-accounts scenarios, including "Logs hold no token" with a recording logger

## 6. Composition root wiring

Blocked by: 1, 3, 4, 5

- [ ] 6.1 Add `AccountDirectoryToken`, `ForgeConnectionsToken`, `TokenSourceToken`, `ScopeCheckToken` and extend `AppDatabase` with `ForgeTables` in `apps/web/src/lib/server/composition/tokens.ts`; add `@livespec/forge` to `apps/web/package.json`
- [ ] 6.2 `wireApp` takes the forge adapters and binds the four services as app singletons (token cache and `KnownTokens` cleared on dispose); add the barrel exports of adapters, store and services to `packages/forge/src/index.ts`
- [ ] 6.3 `composeApp` migrates `[storeMigrations, forgeMigrations]` and creates one `KnownTokens` and the real forge adapters from `config.forge.teaConfigPaths`, with an optional `deps.forge` override for tests
- [ ] 6.4 Update `tests/web/composition/wire.test.ts` and `compose.test.ts` for the composition-root delta scenarios (forge migration applied, forge tokens resolve, tea config path reaches the services, fakes wiring)
- [ ] 6.5 End-to-end test "Database holds no token": connect, read token, check scopes through the wired services on a real store, then scan every table for the token
- [ ] 6.6 Run `bun run check` and fix every failure
