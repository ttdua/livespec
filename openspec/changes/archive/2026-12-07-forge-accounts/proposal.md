## Why

Every forge write of the workbench must act as the user's own account (D12, "Forge identity (decided)"), but nothing yet knows which accounts exist, which one a project uses, or how to get a token without storing it. The GitHub and Gitea adapters (#32, #33) and the Connections UI (#50) are blocked on this. Taking accounts from `gh` and `tea`, reading tokens on demand and checking scopes up front keeps the app free of token management and turns a missing scope into an exact fix instead of a failed write later.

## What Changes

- New package `@livespec/forge` (module `forge`):
  - Account discovery: GitHub accounts stored by `gh` (from `gh auth status --json hosts`), Gitea logins from the `tea` config file; `tea` is never run.
  - Connections: the user connects one discovered account; a connection records only forge, host, user and, for Gitea, the tea login name, under a reference derived from the account. Connecting twice is idempotent.
  - Token source: `gh auth token -h <host> -u <user>` or the tea login's token, read on demand and cached in memory for 5 minutes; never written anywhere.
  - Scope check: GitHub `X-OAuth-Scopes` against `repo`, `read:org` (plus `workflow` on request) with the exact `gh auth refresh` command; Gitea probe calls against `write:repository`, `write:issue`, `read:user`, `read:organization` with new-token instructions.
  - Marker line built from the connection, for the forge adapters to prepend through `withMarker`.
  - A `forge` migration set with the `forge_connections` table.
- `AppConfig` gains a `forge` section with the tea config path setting and the resolved tea lookup paths, so `@livespec/forge` never reads the environment.
- The composition root runs the `forge` migrations and binds the forge services.

Out of scope: the Connections UI and per-repository permission check (#50), the `ForgePort` adapters (#32, #33), binding a project to a connection (#19), disconnecting, environment token overrides (`GH_TOKEN`, `GITEA_TOKEN`), and a separate agent account or GitHub App.

## Capabilities

### New Capabilities
- `forge-accounts`: account discovery from `gh` and `tea`, connections, on-demand token source with in-memory cache, scope check with fix instructions, the marker line, and the guarantee that tokens never reach disk, the database or logs.

### Modified Capabilities
- `app-config`: requirement "AppConfig value" adds the `forge` section (tea config path setting and the tea lookup paths in tea's own order).
- `composition-root`: requirement "Composition root" also applies the `forge` migrations and binds the forge services.

## Impact

- New: `packages/forge` (`@livespec/forge`), no new third-party dependency (`Bun.YAML` parses the tea config, `Bun.spawn` runs `gh`, `fetch` calls the forge APIs).
- Modified: `packages/config` (new section and field), `apps/web/src/lib/server/composition/` (`tokens.ts`, `wire.ts`, `compose.ts`), `AppDatabase` type.
- Database: new table `forge_connections` (migration `forge`), no change to existing tables.
- Runtime: `gh` on `PATH` is needed for GitHub accounts; its absence is reported, not fatal.
- Unblocks `forge-github` #32, `forge-gitea` #33, `ui-connections-projects` #50.
