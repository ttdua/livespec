## Design Summary

Issue ttdua/livespec#31 settles scope, decisions and acceptance criteria (D12, D8, "Forge identity (decided)", "Connections (forge accounts)", "Permission check"); this brainstorm confirms them and records the calls the issue leaves to the builder. The issue lists no open questions.

What this change delivers (module `forge`, capability `forge-accounts`, new package `@livespec/forge`):

- **Account discovery.** GitHub accounts are every host/account pair reported by `gh auth status`; Gitea accounts are every login in the `tea` config file. `tea` is never run. Discovery returns accounts only, never tokens.
- **Connections.** The user connects one discovered account explicitly. A connection records only which account: forge (`github` or `gitea`), host, user, and for Gitea the tea login name. Connections persist in the app database; nothing else about the account is stored.
- **Tokens on demand.** A token is read when an operation needs it: `gh auth token -h <host> -u <user>` for GitHub, the login's `token` from the tea config file for Gitea. It is held in memory for a few minutes and then read again, so a re-login or `gh auth refresh` is picked up without reconnecting. Because the user is always passed explicitly, switching the active `gh` account does not change the token a connection gets.
- **Scope check.** On connect and on "Check again": GitHub reads `X-OAuth-Scopes` from an API call made with the token; required `repo`, `read:org`, plus `workflow` when the caller says changes may touch `.github/workflows/`; a missing scope yields the exact `gh auth refresh -h <host> -u <user> -s <missing>` command. Gitea runs probe calls and detects the 403 `token does not have at least one of required scope(s)` answer for `write:repository`, `write:issue`, `read:user`, `read:organization`; a missing scope yields instructions to create a new token with the listed scopes and replace the tea login (`tea login delete <name>` + `tea login add --token …`). A check always reads a fresh token.
- **Marker line.** The fixed marker line `🤖 Written by the livespec agent on behalf of @<user>.` built from the connection, which the forge adapters (#32, #33) receive at construction and prepend through the existing `withMarker` (domain-contracts requirement "Forge marker line", unchanged).
- **Token never at rest.** Tokens never reach disk, the database, logs, spans or error messages.

Existing requirements involved (none altered): domain-contracts "Forge marker line" and "Forge failures" (codes reused for forge-accounts failures where they fit); composition-root "Composition root" (the new service is bound there); app-config "Only the config package reads the process environment" (respected by adding a config value, see Key Decisions); sqlite-store "Module migrations" (the `forge` module contributes its migration set).

Out of scope: the Connections UI and per-repository permission check on project add (`ui-connections-projects` #50), the GitHub and Gitea `ForgePort` adapters (#32, #33), binding a project to a connection (`project-settings` #19), a separate agent account or GitHub App (backlog), and `GITEA_TOKEN`-style env overrides.

## Alternatives Considered

### Alternative A: Connection reference as a new branded id kind in domain-contracts
- **Approach**: add `connection` to `ID_KINDS`, generate ids with `IdGenerator`, store rows keyed by that id.
- **Pros**: same shape as other aggregates.
- **Cons**: modifies the domain-contracts spec and package (closed id list) for one module; the id carries no meaning, so a reconnect of the same account creates a duplicate unless a second uniqueness rule is added.
- **Why not chosen**: the account itself is the natural identity; a derived reference avoids touching domain-contracts and makes reconnecting idempotent.

### Alternative B: Composition root (or the forge package) locates the tea config from the environment
- **Approach**: read `HOME` / `XDG_CONFIG_HOME` / platform in the forge adapter or `compose.ts`, as pi-livespec does.
- **Pros**: no change to `@livespec/config`.
- **Cons**: breaks app-config "Only the config package reads the process environment" and D29–D31; tests would need env stubbing.
- **Why not chosen**: the convention is settled; config is the only env reader.

### Alternative C: Cache tokens until an `unauthorized` answer instead of a time limit
- **Approach**: keep the token in memory indefinitely and drop it when a forge call fails with `unauthorized`.
- **Pros**: fewer `gh` spawns.
- **Cons**: a token stays in process memory for the whole run; a refreshed token with new scopes is not seen until something fails.
- **Why not chosen**: the design says "kept in memory for a few minutes"; a short TTL keeps the window small and picks up CLI changes.

## Agreed Approach

Connections stored by a deterministic account reference (rejects A), tea config location resolved by `@livespec/config` into `AppConfig` (rejects B), tokens read through the CLI or tea config and cached in memory with a short TTL driven by the `Clock` port (rejects C), all in a new `@livespec/forge` package whose services are bound in the composition root. This follows the settled design exactly and touches other capabilities only additively (one config value, one migration set).

## Key Decisions

- New package `@livespec/forge` owns discovery, connections, token source, scope check and marker line; real CLI, file and HTTP access sit behind small seams with in-memory fakes, so domain logic is tested without `gh`, `tea` or network.
- Connection reference is derived from the account: `github:<host>:<user>` and `gitea:<host>:<login name>`; connecting an already connected account is idempotent. This is the opaque `connection` value `project-settings` stores.
- Connections persist in a `forge_connections` table via a `forge` migration set (DB schema addition, approved by this brainstorm).
- `AppConfig` gains the tea config candidate paths, resolved by `@livespec/config` in tea's own lookup order (XDG config home, else `~/Library/Application Support` on macOS or `~/.config`, then `~/.tea/tea.yml`), with an override setting; additive change to the app-config capability.
- Token cache TTL is 5 minutes; a scope check bypasses the cache and refreshes it; concurrent reads for one connection share one CLI call.
- Missing scopes are reported as data (missing list plus the fix command or instructions), not as failures; failures (account gone from `gh`/tea, CLI missing, network) use the forge failure codes.
- Token redaction: tokens never appear in errors, logs or spans; CLI stderr is passed through a redactor before it is reported.
- Reuse pi-livespec `src/forge/tea-config.ts` parsing (entries without name, url or token are skipped; malformed YAML gives no logins), adapted to the Result style and without the `GITEA_TOKEN` override.

## Open Questions

- None. The issue lists none; the calls above are the builder's and are open to correction at this gate.
