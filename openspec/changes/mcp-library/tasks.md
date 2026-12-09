## 1. McpServerSpec stdio variant in contracts

Blocked by: none

- [x] 1.1 Change `McpServerSpec` in `packages/contracts/src/ports/agent-session/port.ts` to the `http` / `stdio` union (design D10) and update every caller passing `mcpServers`
- [x] 1.2 Let `ScriptedAgentSession` (`packages/contracts/src/ports/agent-session/fake.ts`) return the request a session was created with, and test the "Session with stdio and HTTP MCP servers" scenario

## 2. Package scaffold, domain, ports and fakes

Blocked by: 1

- [x] 2.1 Create `packages/mcp-library` (`@livespec/mcp-library`, entries `.`, `./server`, `./fakes`, `./testing`), add it to `apps/web` dependencies, and add `tests/repo/mcp-library-entries.test.ts` and `tests/repo/mcp-library-guard.test.ts`
- [x] 2.2 Domain values and server definition validation: name, transport, http URL rule, variables, header placeholders (`invalid-server` with field)
- [x] 2.3 Domain opt-in limits (`invalid-setting`) and limit matching (role, phase kind, no phase kind)
- [x] 2.4 Domain denial validation, forge/git flag, and secret masking
- [x] 2.5 Domain session plan: servers with resolved variables, skipped servers, allowlist and exclude list (pure function over library rows, inventory, denials and resolved values)
- [x] 2.6 Ports (`SecretSource`, `Keychain`, `McpProbe`, `ProjectDirectory`) and fakes (in-memory secret source, in-memory keychain, scripted probe, in-memory project directory)

## 3. SQLite store

Blocked by: 2

- [x] 3.1 `mcplibrary` migration set creating `mcp_servers`, `project_mcp_servers`, `runtime_tool_reports`, `runtime_tool_denials`, with schema types
- [x] 3.2 Repository: servers (with check), opt-ins (cascade on server removal), inventory reports, denials, and the one-query-per-table reads

## 4. Environment-then-keychain secret source

Blocked by: 2

- [x] 4.1 Secret source contract suite in `./testing`, run against the in-memory secret source
- [x] 4.2 `envThenKeychain` adapter over an env record and a `Keychain` (service `livespec`), warn-and-missing on keychain error; passes the contract suite
- [x] 4.3 `bunKeychain` adapter over `Bun.secrets`

## 5. MCP SDK probe

Blocked by: 2

- [x] 5.1 Add `@modelcontextprotocol/sdk@1.32.2` to the package; stdio fixture MCP servers (tool `echo` with token check, env recorder, never-answering) under `packages/mcp-library/test/fixtures`
- [x] 5.2 `sdkMcpProbe`: stdio and streamable HTTP transports, paginated `tools/list`, timeout with child kill, confined stdio environment, outcomes `start-failed` / `timeout` / `protocol-error`

## 6. MCP library service

Blocked by: 2, 3, 5

- [x] 6.1 Service factory and deps; server lifecycle commands (add, update clearing check, remove cascading opt-ins)
- [x] 6.2 Opt-in commands with project directory check
- [x] 6.3 Start check command (missing-variable short-circuit, masked message, stored outcome, warn log), also tested at service level with `sdkMcpProbe` and the Task 5 fixtures
- [x] 6.4 Runtime inventory report, deny / allow commands
- [x] 6.5 Session plan command and the two list reads
- [x] 6.6 Traced wrapper (`mcp_library.<command>`); secret-never-stored test over SQLite with recording logger and tracer; state-survives-rebuild test

## 7. Composition root wiring

Blocked by: 4, 5, 6

- [x] 7.1 Pass the process environment into `composeApp` from `main.ts` and `hooks.server.ts`
- [x] 7.2 Migrate `mcplibrary`, bind `McpLibraryToken` with `envThenKeychain(bunKeychain)`, `sdkMcpProbe`, the project directory over `ProjectsToken`; fakes in test wiring
- [x] 7.3 Composition tests: container token resolves, migrations applied on a pre-existing data dir, environment variable reaches a planned session and not the database

## 8. Verify follow-ups: export surface, runtime report validation, hardening

Blocked by: 7

- [ ] 8.1 Narrow the public surface: root entry stops exporting `PLACEHOLDER`; `./server` exports only `mcpLibraryMigrations` and `McpLibraryTables` from the store
- [ ] 8.2 Runtime report validation: drop invalid reported names with one `warn` each, keep the valid ones
- [ ] 8.3 Keychain failure warns at most once per variable per source
- [ ] 8.4 Stale-check comparison uses only `name`, `transport` and `variables`, so concurrent checks of one server both store
- [ ] 8.5 Store read hardening: no silent defaults in `toCheck`; checked reads of `outcome`, `role`, `kind`; URL host check uses `hostname`; single-pass masking; `as never` cast removed from the store test
- [ ] 8.6 Probe tests for an HTTP 401 response (`start-failed`) and the `-32001` mapping (`timeout`); rename the five env/guard/contract tests to their scenario names
