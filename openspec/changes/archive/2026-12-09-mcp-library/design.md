## Context

- `@livespec/skills` is the closest precedent: an app-level library with per-project settings, a pure `domain/`, commands in `server/`, a Kysely store with its own migration set, adapters, `fakes` and `testing` entries, traced commands (`skills.<command>`), wired in `apps/web/src/lib/server/composition/wire.ts`.
- `@livespec/contracts` `CreateSessionRequest.mcpServers: McpServerSpec[]` is HTTP-only today (`name`, `url`, `headers?`); every caller passes `[]` (`contracts` fake test, `inputs` testing, `skills` prepare-session test).
- `pi-acp` accepts stdio (command, args, env) and HTTP (url, headers) servers, rejects SSE, and maps `_meta.piAcp.tools` / `excludeTools` to pi `--tools` / `--exclude-tools`. pi semantics that drive the plan below: plain names in `--tools` replace the whole selection (so a runtime extension tool missing from the list is disabled); MCP tools are filtered only when the list has an `mcp__` entry; `--exclude-tools` accepts `mcp__<server>__*` patterns and wins over `--tools`.
- `@livespec/config` `readProcessInput()` is the only reader of `process.env`; `composeApp` currently receives only `home`.
- `Bun.secrets` (`get`/`set`/`delete`) is available in the pinned Bun 1.4.x.
- `@modelcontextprotocol/sdk@1.32.2` is already a dependency of `@livespec/mcp`; its stdio transport merges `getDefaultEnvironment()` (PATH, HOME, ...) with the given `env`.

## Goals / Non-Goals

**Goals:** the package, its tables and service; the secret source adapter (environment then keychain); the MCP check adapter; the session plan consumed by `session-pool`; the two list reads consumed by `ui-settings-library`; the `McpServerSpec` union; composition wiring.

**Non-Goals:** remote functions and UI; calling `AgentSessionPort`; discovering runtime tools from an agent process; writing keychain entries; masking secrets in other modules' output.

## Decisions

**D1. Package `@livespec/mcp-library`, layout as `@livespec/skills`.** Entries `.` (domain, ports), `./server` (service factory, migrations, adapters), `./fakes`, `./testing`. `src/domain/` imports neither `kysely`, `node:*` nor the MCP SDK. Alternatives (settings JSON in `@livespec/projects`, or `@livespec/mcp`) are rejected in brainstorm.md.

**D2. Server definition.** `name` matches `^[a-z0-9]+(-[a-z0-9]+)*$`, 1..64 chars, not `livespec` (reserved for the livespec MCP server, whose tools are `mcp__livespec__*`). `transport`:
- `stdio`: `command` (an absolute path: ACP v2 rejects a relative `command` with `-32602`, and the daemon's `PATH` may differ from the agent's), `args` (strings, stored literally);
- `http`: `url` (`https:`, or `http:` only for `localhost`/`127.0.0.1`/`[::1]`; no user info), `headers` as name → template.

`variables`: 0..32 names matching `^[A-Z_][A-Z0-9_]*$`, unique. A header template may contain `${NAME}` placeholders (grammar: every `${...}` is a placeholder; its content must be a declared variable), each naming a declared variable; the template text is stored, never the substituted value. Substitution uses a function replacer so `$&`-like sequences in a value stay verbatim. Header names must be HTTP tokens and values must not contain CR/LF. For stdio, every declared variable is passed to the process environment under its own name. Why templates: HTTP MCP servers authenticate with headers such as `Authorization: Bearer <token>`, and storing only the template keeps the secret out of SQLite. Alternative "header ← whole variable value" was rejected because it forces users to store `Bearer ` inside the secret.

**D3. Server lifecycle.** `addServer` (fails `name-taken`), `updateServer` (same name; clears the stored check, which is stale), `removeServer` (deletes the server and every project opt-in in one transaction, returns the project ids that had opted in). Renaming is remove + add, because the name is the tool prefix agents see.

**D4. Per-project opt-in.** Row present = opted in; `roles` / `phaseKinds` are `null` (no limit) or a non-empty subset of `SESSION_ROLES` / `PHASE_KINDS`. Limit semantics copy `skill-library` › Skill set exclusions: a phase limit excludes a session without a phase kind. The project must exist: port `ProjectDirectory.exists(id)`, adapted from `ProjectService.get` in the composition root (built on `project-settings`), fails `project-not-found`. Opting out deletes the row.

**D5. Secrets.** Port `SecretSource.get(name): Promise<string | undefined>`. Adapter `envThenKeychain({ env, keychain })`: a non-empty environment value wins; otherwise `keychain.get({ service: "livespec", name })`. A keychain error is logged as a warning (variable name and error class only) and treated as missing. `keychain` is a narrow port over `Bun.secrets` so tests use an in-memory map. Resolved values exist only in the returned plan or inside the check call; they are never written to the store, a log entry, a span attribute or an error message (check messages are masked by replacing each resolved value with `***`).

**D6. Start check.** Port `McpProbe.listTools(spec: McpServerSpec, { timeoutMs }) → Async<ToolInfo[], "start-failed" | "timeout" | "protocol-error">`. SDK adapter: `Client` + `StdioClientTransport` (env = SDK default environment + resolved variables only, never the full daemon environment; `stderr` drained into a bounded tail used for `start-failed` messages) or `StreamableHTTPClientTransport`; `initialize`, paginated `tools/list`, close; on timeout the adapter SIGKILLs the child by its pid at once (the SDK's own `close()` can take up to ~4 s) and then closes the transport. Tool descriptions are server-supplied text and are stored through the same masking as messages. Default timeout 15 s, a service option. Variables missing at check time store outcome `missing-variable` with the names, without starting the server. Stored on the server: outcome (`ok` | `missing-variable` | `start-failed` | `timeout` | `protocol-error`), masked message, tool names and descriptions, checked-at.

**D7. Runtime inventory.** `reportRuntimeTools(agentId, { servers: [{ name, tools }], tools })` replaces the agent's inventory and stamps `reportedAt`; the reporter (session pool / agent check) is another change, the fake reporter is a direct call in tests. Forge/git flag is a pure domain function on the server name: split on non-alphanumerics, flagged when a token is one of `git`, `github`, `gh`, `gitlab`, `gitea`, `forgejo`, `codeberg`, `bitbucket`. Flags are computed at read time, never stored, and never deny by themselves.

**D8. Deny list.** Entry `{ projectId, role | null, kind: "server" | "tool", name }`; `role: null` = every role. `server` denies a runtime MCP server (all its tools); `tool` denies one tool name (an extension tool or `mcp__<server>__<tool>`). Names: non-empty, no `,` or `*`, no leading `+`/`-` (pi-acp rejects them). Entries may name items not currently reported, so a denial survives re-reports. `deny` is idempotent; `allow` removes the entry.

**D9. Session plan.** `planSession({ projectId, agentId, role, phaseKind?, baseTools })` returns `{ mcpServers, tools, excludeTools, skipped }`:
- `mcpServers`: opted-in servers whose limits match, with variables resolved (stdio `env`, http headers substituted), sorted by name.
- `skipped`: `{ name, reason }` for an opted-in server with missing variables (`missing-variable`, with names) or whose name matches a server denial for that role, by name alone whether or not reported (`denied`; denial wins over the project server, since both would share `mcp__<name>__*`). A tool denial `mcp__<s>__<t>` never skips a project server; it only lands in `excludeTools`.
- `tools` (allowlist): `baseTools` minus denied tool names, plus `mcp__<s>__*` for each delivered project server, plus `mcp__<r>__*` for each reported runtime server not denied, plus each reported extension tool not denied; de-duplicated, order preserved. Including the runtime's own items keeps them "allowed by default" under pi's replace-the-selection semantics.
- `excludeTools`: denied tool names plus `mcp__<r>__*` per denied runtime server.

Not persisted: the plan is cheap and `session-pool` records what it sent. Variables are resolved only for admitted, non-denied servers, so a plan never asks the keychain for a server it does not pass. A server not opted in, or out of its limits, never appears in `mcpServers` (acceptance criterion). Missing variables skip rather than fail, so a session still starts and the skip surfaces as a warning in the session pool.

**D10. `McpServerSpec` union (public contract of `@livespec/contracts`).** `{ transport: "http"; name; url; headers? } | { transport: "stdio"; name; command; args; env }`. A discriminant over optional fields because pi-acp needs to know which ACP shape to send; additive in meaning, breaking only in type shape, and no caller passes a non-empty list yet.

**D11. List reads (§1b).** `listServers(projectId?)`: every library server with definition, last check, and, when a project is given, its opt-in (`null` or roles/phases); one query per table. `runtimeTools({ projectId, agentId })`: the agent's latest inventory, each server and tool with `flagged` and `deniedFor: "all" | SessionRole[] | null` (`null` = not denied), plus denial entries that match nothing reported; one query per table.

**D12. Storage.** Migration set `mcplibrary` (the store's migration names allow only `[a-z][a-z0-9]*` as module): `mcp_servers` (definition JSON columns, check columns), `project_mcp_servers` (project, server, roles, phase kinds; FK to server, cascade on delete; therefore `updateServer` is an `UPDATE`, never replace/delete+insert, so opt-ins survive), `runtime_tool_reports` (agent id pk, reported at, servers JSON, tools JSON), `runtime_tool_denials` (project, role or `*`, kind, name; primary key over all four). Writes go through the store's unit of work; commands that change state emit no events (no consumer yet). The repository is split per table (servers, opt-ins, reports, denials) behind a small facade. `ProjectDirectory.exists` reads through `ProjectService` on the same single-connection store, so it is called before a unit opens, never inside one.

**D13. Tracing.** Every command runs in span `mcp_library.<command>` with `error.code` on refusal; attributes carry names and counts only. A failed check logs the server name and outcome.

**D14. Composition.** `composeApp` deps gain `env` (from `readProcessInput().env`, passed by `main.ts` and `hooks.server.ts`) and an optional `keychain` (default the `Bun.secrets` adapter). `composeApp`, which owns the logger, builds `envThenKeychain` and passes it to `wireApp` as `AppAdapters.mcpLibrary.secrets`; `wireApp` binds `McpLibraryToken` with the SDK probe (unless overridden) and a project directory over `ProjectsToken`. Tests wire an in-memory secret source and the scripted probe. Handoff to `session-pool`: never log `SessionPlan.mcpServers`, which carry resolved env and headers; filter the plan's servers by the agent's advertised MCP capabilities before `session/new` (ACP v1: stdio mandatory, `mcpCapabilities.http` optional; ACP v2: `session.mcp.stdio` / `session.mcp.http`, both optional) and map `transport` to ACP's `type`. The library does not know agent capabilities, so it does not filter.

## Risks / Trade-offs

- [The keychain prompts or is locked when the daemon runs headless] → errors are treated as missing variables; the server is skipped with `missing-variable`, never blocking the session.
- [A user puts a secret literally into a stdio argument or a header template] → documented as stored text; validation cannot detect it. The UI (#64) labels these fields as stored.
- [Runtime inventory is stale or absent] → plan uses what was last reported; with no report, runtime extension tools are not added and pi's `--tools` would disable them. `session-pool` should report before planning; recorded as a handoff note.
- [Name collision between a project server and a runtime server] → only when the runtime server is denied is it resolved (denial wins); otherwise both share the prefix, which pi treats as one name; documented, no extra rule.
- [`McpServerSpec` shape change breaks out-of-tree code] → no such code; every in-repo caller updated in the same commit.

## Migration Plan

New tables only; the migration runs on existing data directories through `migrateToLatest` (a composition-root scenario covers a database without the `mcplibrary` migrations). Rollback is dropping the package wiring; the tables are unused by other modules.

## Open Questions

None.
