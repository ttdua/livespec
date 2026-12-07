## Context

`@livespec/contracts` already defines `ForgePort` (one forge account per adapter instance), `withMarker` and the forge failure codes; `@livespec/di` and the composition root (`apps/web/src/lib/server/composition/`) bind adapters from `AppConfig`; `@livespec/store` runs per-module migration sets. Nothing models forge accounts yet. pi-livespec has proven parsing for `gh auth status --json hosts` (`src/accounts/candidates.ts`), `gh auth token` (`src/accounts/token.ts`), the tea config (`src/forge/tea-config.ts`) and token redaction (`src/accounts/redact.ts`); this change ports those pieces into the workbench style (Result values, ports, no environment reads). The brainstorm fixes the behaviour; this document fixes the structure.

Verified external facts the design relies on:
- `gh auth status --json hosts` (gh 2.106) prints `{"hosts":{"<host>":[{"login","host","active","state","scopes",…}]}}` and exits 0 even when an account has auth issues. `gh auth token -h <host> -u <user>` prints the token of that exact account, independent of the active one.
- tea locates its config with `xdg.ConfigFile("tea/config.yml")` (XDG config home: `$XDG_CONFIG_HOME`, else `~/Library/Application Support` on macOS, `~/.config` elsewhere), then falls back to `~/.tea/tea.yml`.
- Gitea's `tokenRequiresScopes` middleware derives the level from the HTTP method (`POST/PUT/PATCH/DELETE` need `write`), runs before route handlers and body binding, and answers 403 `token does not have at least one of required scope(s), required=[…], token scope=…`. Write scopes imply read.
- GitHub returns the granted classic/OAuth scopes in `X-OAuth-Scopes`; fine-grained tokens get no such header. `repo` includes its sub-scopes, and `write:org`/`admin:org` include `read:org`.

## Goals / Non-Goals

**Goals:**
- One package, `@livespec/forge`, with domain logic free of process, file and network access, tested with in-memory fakes.
- Satisfy the three acceptance criteria by construction: user always explicit, missing scope → exact fix, token never persisted or logged.
- Additive changes only to `app-config`, `composition-root` and the store schema.

**Non-Goals:**
- UI, per-repository permission checks, `ForgePort` adapters, project binding, disconnecting, env token overrides.

## Decisions

### D1. Package layout: domain, ports, adapters
`packages/forge/src/`:
- `domain/`: account and connection types, connection reference derivation and parsing, required scopes and GitHub scope implication, fix instruction builders, marker line, token redaction. Pure functions only.
- `ports.ts`: the seams the services depend on: `GhCli` (`listAccounts()`, `readToken(host, user)`), `TeaLogins` (`list()`), `GithubScopes` (`read(host, token)`), `GiteaProbe` (`run(baseUrl, token)`), `ConnectionRepository` (`add`, `get`, `list`), and the `KnownTokens` holder (`add`, `list`, `clear`) shared by the token source and the redactor.
- `services/`: `AccountDirectory` (discovery), `ForgeConnections` (connect, list, get), `TokenSource` (cached tokens), `ScopeCheck` (check). Each has one job; the composition root binds them.
- `adapters/`: `Bun.spawn` gh CLI, tea config file reader (`Bun.YAML`), `fetch` GitHub scope reader, `fetch` Gitea prober.
- `store/`: the `forge` migration set and the Kysely connection repository.
- `testing.ts` (export `@livespec/forge/testing`): fakes for every port (`FakeGhCli`, `FakeTeaLogins`, `FakeGithubScopes`, `FakeGiteaProbe`, `InMemoryConnectionRepository`).
Why: services stay testable without `gh`, files or network (ddd-standards ports and adapters); adapters are thin and tested against real `bun:sqlite`, temp files and a local `Bun.serve`.

### D2. Connection reference derived from the account
`github:<host>:<user>` and `gitea:<host>:<tea login name>`, where `<host>` is the URL authority (port included). The reference is an opaque key matched exactly; host, user and login are always read from the stored record, never parsed back out of the reference (a host may carry a port). Connecting is an insert-if-absent keyed by the reference (idempotent, keeps the first `created_at`), and the reference is the opaque `connection` value `project-settings` stores. Alternative (new `connection` id kind in domain-contracts) rejected in the brainstorm.

### D3. Connection storage
Table `forge_connections(ref TEXT PRIMARY KEY, forge TEXT NOT NULL CHECK (forge IN ('github','gitea')), host TEXT NOT NULL, user TEXT NOT NULL, tea_login TEXT, base_url TEXT, created_at INTEGER NOT NULL)`, migration `202612070100_forge_create_connections` in module set `forge`. The timestamp must sort after `202612070000_store_create_effects`: `migrateToLatest` applies one global name order and Kysely rejects a new name sorting before an already executed one on existing databases. `base_url` holds the tea login URL for Gitea (API calls need the path prefix a Gitea may live under); it is null for GitHub. There is deliberately no column able to hold a token.

### D4. Discovery reads current state; connect requires a discovered account
`AccountDirectory.list()` returns GitHub accounts (every `login` under every host of `gh auth status --json hosts`, deduplicated, in output order) followed by Gitea logins (tea entries with non-empty `name`, `url`, `user` and `token`; others are not offered). `connect(accountRef)` re-runs discovery and refuses (`not-found`) a reference that is not currently offered, or returns the source's failure code when that forge's discovery failed, so a connection always starts from a real CLI login. A missing `gh` gives `unavailable` for GitHub while Gitea logins are still listed (each source fails independently and the result names the failed source).

Assumption: tea writes `user` on `tea login add`; a login without it is not offered rather than resolved through the API.

### D5. Token source: explicit user, 5-minute in-memory cache
`TokenSource.token(connection)` returns the cached token if it was read less than 5 minutes ago by the `Clock` port, otherwise reads it: `gh auth token -h <host> -u <user>` (stdout trimmed; exit ≠ 0 or empty → `unauthorized`) or the token of the tea login whose name, URL authority and user all match the stored connection (no match → `not-found`, so a login re-added for another account never yields a token under the old connection; empty token → `unauthorized`). The `TeaLogins` port therefore returns every entry with a name and URL, tokens and users possibly empty; discovery applies the stricter filter. Concurrent reads of one connection share one pending read. `TokenSource.fresh(connection)` skips the cache and replaces the entry; each entry carries a generation number so an older pending read settling after a `fresh` never overwrites it. A failed read is not cached. The cache is a `Map` in the app-scoped singleton and is cleared on dispose (`clear()`). Every token read is also added to `KnownTokens`, which keeps it until dispose even after the cache entry expires, so late error output is still masked. The token is never passed on argv, never logged, never part of a span attribute or an error.
Alternative (cache until `unauthorized`) rejected in the brainstorm.

### D6. Scope check returns a report, not a failure
`ScopeCheck.check(connection, { workflow })` always uses `TokenSource.fresh` and returns:
- `{ status: "ok" }`
- `{ status: "missing", missing, fix }` where `fix` is either `{ kind: "command", command: "gh auth refresh -h <host> -u <user> -s <scopes joined by ','>" }` or `{ kind: "new-token", scopes, settingsUrl: "<base url>/user/settings/applications", commands: ["tea login delete <name>", "tea login add --name <name> --url <base url> --token <new token>"] }`
- `{ status: "unknown", reason }` for a GitHub token without `X-OAuth-Scopes` (fine-grained token): the scopes cannot be read, so nothing is claimed.
Failures are `Result` errors with the forge failure codes, so the UI distinguishes "fix the scopes" from "cannot check": token unreadable → `unauthorized`/`not-found`; 401 → `unauthorized`; GitHub 429 or 403 with `X-RateLimit-Remaining: 0` → `rate-limited`; 5xx or network → `unavailable`; any other unexpected GitHub status → `invalid`.

GitHub: `GET <api>/user` (`https://api.github.com` for `github.com`, `https://<host>/api/v3` otherwise) with `Authorization: Bearer <token>`; required `repo`, `read:org`, plus `workflow` when asked; `read:org` is also satisfied by `write:org` or `admin:org`. Missing scopes are listed in required order.

Gitea probes, all side-effect free: `GET /api/v1/user` → `read:user`; `GET /api/v1/user/orgs` → `read:organization`; `POST /api/v1/user/repos` with `{}` → `write:repository`; `POST /api/v1/repos/livespec-scope-probe/livespec-scope-probe/issues` with `{}` → `write:issue`. A 403 whose message starts with `token does not have at least one of required scope(s)` marks that scope missing; any other answer below 500 (2xx, 404, 422, other 403) means granted; 5xx means `unavailable`. Write probes send an invalid body to a write route, so the scope middleware answers before any handler can write. Probes run in parallel.

### D7. Marker line
`markerLine(connection)` returns `🤖 Written by the livespec agent on behalf of @<user>.`. It is the value the forge adapters receive at construction (domain-contracts "Forge marker line"); this change adds no other prepend path.

### D8. Tea config location lives in AppConfig
New section `forge`: setting `forge.tea_config` (env `LIVESPEC_FORGE_TEA_CONFIG`, non-empty string) and the derived `forge.teaConfigPaths`: `[tea_config]` when set, otherwise `[<XDG config home>/tea/config.yml, <home>/.tea/tea.yml]` computed by `@livespec/config` from `XDG_CONFIG_HOME`, platform and the process input's home. A relative `tea_config` resolves against the data directory, like `storage.database_path`. The tea reader uses the first readable path; none readable or invalid YAML gives no logins. Keeps the app-config env invariant (rejected alternative B).

### D9. Composition
`compose.ts` creates the real forge adapters and passes them to `wireApp`; `wireApp` builds the four services from the adapters, the store and the `Clock`/`Logger`, and binds them under `AccountDirectoryToken`, `ForgeConnectionsToken`, `TokenSourceToken` and `ScopeCheckToken` as app singletons. `composeApp` migrates `[storeMigrations, forgeMigrations]`. `AppDatabase` becomes `OutboxTables & ForgeTables`. Fake wiring passes the fakes from `@livespec/forge/testing`. `composeApp` accepts an optional `forge` adapter override in its `deps` so tests never run the machine's real `gh`.

### D10. Redaction at the boundary
Adapter error messages are built from fixed text plus at most the first stderr line; that line passes through `redactTokens` with `KnownTokens.list()`. `composeApp` creates one `KnownTokens` and hands it to both `createGhCli` and `createTokenSource`, which avoids a cycle between the gh adapter and the token source. HTTP adapters call `fetch` with `redirect: "error"` so a token is never forwarded to another origin. A tea login with an `http://` URL is still probed (it is the user's own configuration) but the scope check logs a warning naming the connection. Service logs carry the connection reference only.

## Risks / Trade-offs

- [Gitea changes middleware order so a write probe reaches a handler] → probes send bodies that fail validation and target a reserved-looking nonexistent repository; adapter tests pin the 403/422/404 mapping; the risk is recorded here for #33 to re-check against the Gitea version it targets.
- [GitHub fine-grained tokens have no `X-OAuth-Scopes`] → reported as `unknown`, not `ok`; the per-repository permission check (#50) still applies.
- [`gh` output format changes] → parsing rejects unexpected shapes with `invalid` naming `gh auth status`; the fake and a recorded sample pin the shape.
- [A token stays in memory up to 5 minutes after revocation] → accepted per design; a 401 from a forge call is the adapters' signal to call `fresh`.

## Migration Plan

Additive: new table, new config section with defaults, new bindings. Rollback is reverting the change; the `forge_connections` table is left in place harmlessly (kysely migrations are forward-only here, as for other modules).

## Open Questions

None.
