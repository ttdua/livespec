# MCP Library Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`mcp-library`, `domain-contracts`, `composition-root`) and `design.md`.

**Goal:** Add `@livespec/mcp-library`: an app-level MCP server library with per-project opt-in, secret resolution from the environment or the OS keychain, start check, runtime tool inventory with forge/git flags, deny lists, a per-session plan and UI list reads.

**Architecture:** A new package shaped like `@livespec/skills`: pure `src/domain/` (validation, limits, flags, masking, session plan), `src/ports.ts`, Kysely store with its own `mcplibrary` migration set, adapters (environment-then-keychain secret source, `Bun.secrets` keychain, MCP SDK probe), a service that composes them, `fakes` and a `testing` contract suite. `@livespec/contracts` `McpServerSpec` becomes an `http | stdio` union. The web composition root migrates and binds the service.

**Tech Stack:** Bun 1.4 (`bun test`, `Bun.secrets`), TypeScript, Kysely 0.29.9 over `@livespec/store`, `@modelcontextprotocol/sdk@1.32.2`, `@livespec/contracts` (`Result`, `domainError`, `Logger`, `Tracer`, `Clock`).

## Global Constraints

- Bun only (`bun`, `bunx`); exact versions (`bun add -E`); code, comments and commits in English.
- Follow `coding-standards` and `ddd-standards`; TDD: failing test first.
- `src/domain/` imports only `@livespec/contracts` and relative domain modules; no `Date.now()`, `Bun.`, `process.`, `kysely`, `node:*`, `@modelcontextprotocol/sdk`.
- No module reads `process.env`; the environment reaches the package only through `composeApp`'s deps.
- A secret value or substituted header MUST NOT reach SQLite, a log entry, a span attribute or an error/check message.
- Config only from `AppConfig`; logs and spans only through the `Logger` / `Tracer` ports.
- Gate: `bun run check` (typecheck, lint, format:check, test, build).

## Review Focus

- A server name that collides with a runtime server name when the runtime one is not denied → both pass under one prefix; covered as documented behaviour, no test.
- A header template that references the same variable twice → both occurrences substituted (Task 2 test `substitutes every placeholder`).
- A resolved value that is a substring of normal output (e.g. `a`) → masking replaces every occurrence; values shorter than 4 characters are still masked (Task 2 test `masks short values`).
- A probe whose child writes a lot to stderr or never exits after close → SIGKILL on timeout (Task 5 test `Server that never answers`).
- A project removed after opting in → opt-ins remain inert (plans for an unknown project fail `project-not-found`); no cleanup in this change.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `McpServerSpec` (`@livespec/contracts`) | modified | `{ readonly transport: "http"; readonly name: string; readonly url: string; readonly headers?: Readonly<Record<string,string>> } \| { readonly transport: "stdio"; readonly name: string; readonly command: string; readonly args: readonly string[]; readonly env: Readonly<Record<string,string>> }` | yes |
| `ScriptedAgentSession.requestOf` | new | `requestOf(id: SessionId): CreateSessionRequest \| undefined` | yes (fake) |
| `ServerTransport` | new | `{ kind: "stdio"; command: string; args: readonly string[] } \| { kind: "http"; url: string; headers: Readonly<Record<string,string>> }` (header values are templates) | yes |
| `ServerDefinition` | new | `{ name: string; transport: ServerTransport; variables: readonly string[] }` | yes |
| `CheckOutcome` | new | `"ok" \| "missing-variable" \| "start-failed" \| "timeout" \| "protocol-error"` | yes |
| `ToolInfo` | new | `{ name: string; description: string }` | yes |
| `ServerCheck` | new | `{ outcome: CheckOutcome; message: string; missing: readonly string[]; tools: readonly ToolInfo[]; checkedAt: string }` | yes |
| `Limits` | new | `{ roles: readonly SessionRole[] \| null; phaseKinds: readonly PhaseKind[] \| null }` | yes |
| `LibraryServerView` | new | `ServerDefinition & { check: ServerCheck \| null; optIn: Limits \| null }` | yes |
| `RuntimeReport` | new | `{ servers: readonly { name: string; tools: readonly string[] }[]; tools: readonly string[] }` | yes |
| `Denial` | new | `{ role: SessionRole \| null; kind: "server" \| "tool"; name: string }` | yes |
| `RuntimeView` (`deniedFor: null` = not denied) | new | `{ reportedAt: string \| null; servers: readonly { name: string; tools: readonly string[]; flagged: boolean; deniedFor: "all" \| readonly SessionRole[] \| null }[]; tools: readonly { name: string; deniedFor: "all" \| readonly SessionRole[] \| null }[]; unmatched: readonly Denial[] }` | yes |
| `PlanRequest` | new | `{ projectId: ProjectId; agentId: AgentId; role: SessionRole; phaseKind?: PhaseKind; baseTools: readonly string[] }` | yes |
| `SessionPlan` | new | `{ mcpServers: readonly McpServerSpec[]; tools: readonly string[]; excludeTools: readonly string[]; skipped: readonly { name: string; reason: "missing-variable" \| "denied"; variables?: readonly string[] }[] }` | yes |
| `McpLibraryErrorCode` | new | `"invalid-server" \| "name-taken" \| "server-not-found" \| "project-not-found" \| "invalid-setting"` | yes |
| `McpLibrary` | new | `addServer(d: ServerDefinition): Async<ServerDefinition,"invalid-server"\|"name-taken">`; `updateServer(d): Async<ServerDefinition,"invalid-server"\|"server-not-found">`; `removeServer(name): Async<{ optedIn: readonly ProjectId[] },"server-not-found">`; `optIn(p: ProjectId, name: string, l?: Partial<Limits>): Async<Limits,"project-not-found"\|"server-not-found"\|"invalid-setting">`; `optOut(p, name): Async<void,"project-not-found"\|"server-not-found">`; `checkServer(name): Async<ServerCheck,"server-not-found">`; `reportRuntimeTools(a: AgentId, r: RuntimeReport): Promise<void>`; `deny(p, d: Denial): Async<void,"project-not-found"\|"invalid-setting">`; `allow(p, d: Denial): Async<void,"project-not-found">`; `listServers(p?: ProjectId): Promise<readonly LibraryServerView[]>`; `runtimeTools(q: { projectId: ProjectId; agentId: AgentId }): Promise<RuntimeView>`; `planSession(r: PlanRequest): Async<SessionPlan,"project-not-found">` | yes |
| `SecretSource` | new | `{ get(name: string): Promise<string \| undefined> }` | yes |
| `Keychain` | new | `{ get(q: { service: string; name: string }): Promise<string \| null> }` | yes |
| `McpProbe` | new | `{ listTools(spec: McpServerSpec, o: { timeoutMs: number }): Async<readonly ToolInfo[], "start-failed" \| "timeout" \| "protocol-error"> }` | yes |
| `ProjectDirectory` | new | `{ exists(id: ProjectId): Promise<boolean> }` | yes |
| `McpLibraryDeps` | new | `{ db: Kysely<OutboxTables & McpLibraryTables>; secrets: SecretSource; probe: McpProbe; projects: ProjectDirectory; clock: Clock; logger: Logger; tracer: Tracer; checkTimeoutMs?: number }` (default 15000) | yes |
| `createMcpLibrary` | new | `(deps: McpLibraryDeps) => McpLibrary` | yes |
| `mcpLibraryMigrations` | new | `ModuleMigrations` with `module: "mcplibrary"`, migration `202612150000_mcplibrary_create_tables` | yes |
| `envThenKeychain` | new | `(o: { env: Readonly<Record<string, string \| undefined>>; keychain: Keychain; logger: Logger }) => SecretSource` | yes |
| `bunKeychain` | new | `Keychain` over `Bun.secrets.get({ service, name })` | yes |
| `sdkMcpProbe` | new | `() => McpProbe` | yes |
| `describeSecretSourceContract` | new | `(label: string, make: (values: Record<string,string>) => SecretSource) => void` in `./testing` | yes |
| Tables | new | `mcp_servers(name text pk, transport text json, variables text json, check_outcome text null, check_message text null, check_missing text null json, check_tools text null json, checked_at text null)`; `project_mcp_servers(project_id text, server_name text references mcp_servers(name) on delete cascade, roles text null json, phase_kinds text null json, pk(project_id, server_name))`; `runtime_tool_reports(agent_id text pk, reported_at text, servers text json, tools text json)`; `runtime_tool_denials(project_id text, role text /* '*' = all */, kind text, name text, pk(project_id, role, kind, name))` | no |
| `composeApp` deps | modified | adds `env: Readonly<Record<string, string \| undefined>>` and `keychain?: Keychain` (default `bunKeychain`) | no (app-internal) |
| `AppAdapters` | modified | adds `mcpLibrary?: { secrets?: SecretSource; probe?: McpProbe }`; absent secrets → `InMemorySecretSource({})`, absent probe → `sdkMcpProbe()` | no |
| `McpLibraryToken` | new | `token<McpLibrary>("McpLibrary")` in `tokens.ts` | no |

---

## Task 1: McpServerSpec stdio variant — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/agent-session/port.ts`, `packages/contracts/src/ports/agent-session/fake.ts`, `packages/contracts/src/ports/agent-session/fake.test.ts`

**Interfaces:** Produces `McpServerSpec` (Contracts), `ScriptedAgentSession.requestOf`.

- [ ] **Step 1:** In `fake.test.ts` add `test("Session with stdio and HTTP MCP servers")`: create with `mcpServers: [{ transport: "stdio", name: "docs", command: "/usr/local/bin/docs-mcp", args: ["--ro"], env: { DOCS_TOKEN: "t" } }, { transport: "http", name: "sentry", url: "https://mcp.sentry.dev/mcp" }]`; expect `sessions.requestOf(id)?.mcpServers` toEqual that array and `state(id)` is `idle`; add a typed constant with `// @ts-expect-error transport is required` over `{ name: "x", url: "https://x" }` as `McpServerSpec` (checked by `bun run typecheck`, since `tsconfig` includes `packages/*/src`).
- [ ] **Step 2:** `bun test packages/contracts/src/ports/agent-session` → FAIL (type error / `requestOf` missing).
- [ ] **Step 3:** Replace `McpServerSpec` with the union; store the request in `Entry` and add `requestOf`. Existing callers (`fake.test.ts`, `packages/inputs/src/testing.ts`, `packages/skills/src/server/prepare-session.test.ts`) pass `[]` and need no change; `packages/model-pools/src/adapters/acp-probe/session.ts` sends a literal `[]`.
- [ ] **Step 4:** `bun run typecheck && bun test packages/contracts` → PASS.
- [ ] **Step 5:** Commit `feat(contracts): add stdio variant to McpServerSpec`.

---

## Task 2: Package scaffold, domain, ports and fakes — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/mcp-library/package.json` (name `@livespec/mcp-library`, license `SEE LICENSE IN LICENSE.md`, exports `.`→`src/index.ts`, `./server`→`src/server/index.ts`, `./fakes`→`src/fakes/index.ts`, `./testing`→`src/testing/index.ts`; deps `@livespec/contracts`, `@livespec/store` `workspace:*`, `kysely` `0.29.9`)
- Create: `packages/mcp-library/src/index.ts`, `src/ports.ts`, `src/domain/{values,server-definition,limits,denials,flags,mask,plan}.ts` with a `.test.ts` each; `src/fakes/{index,secret-source,keychain,probe,project-directory}.ts`; `src/server/index.ts` and `src/testing/index.ts` (empty re-export stubs filled by later tasks)
- Create: `tests/repo/mcp-library-entries.test.ts`, `tests/repo/mcp-library-guard.test.ts` (copy of the skills guard with `SRC = "packages/mcp-library/src/"`, allowed domain imports `@livespec/contracts` and relative imports that resolve inside `src/domain/` (resolve the specifier against the file and reject `src/store/`, `src/server/`, `src/adapters/`), root forbidden `kysely`, `node:fs`, `@modelcontextprotocol/sdk`, `./server`)
- Modify: root `package.json` devDependencies and `apps/web/package.json` dependencies (add `"@livespec/mcp-library": "workspace:*"`), `bun.lock` via `bun install`

**Interfaces:** Produces every domain type of Contracts, plus:
- `validateServer(input: unknown): Result<ServerDefinition, DomainError<"invalid-server">>` (error `field`: `name`, `transport`, `command`, `url`, `headers.<Header>`, `variables`)
- `validateLimits(input: Partial<Limits>): Result<Limits, DomainError<"invalid-setting">>`; `admits(l: Limits, role: SessionRole, phaseKind?: PhaseKind): boolean`
- `validateDenial(d: unknown): Result<Denial, DomainError<"invalid-setting">>`
- `isForgeName(name: string): boolean`
- `maskSecrets(text: string, values: readonly string[]): string` (empty values ignored, longest first, `***`)
- `resolveServer(d: ServerDefinition, values: ReadonlyMap<string,string>): McpServerSpec` (placeholder regex `/\$\{([^}]*)\}/g`, substituted with a function replacer) and `missingVariables(d, values): string[]`
- `buildPlan(i: { servers: readonly { def: ServerDefinition; limits: Limits }[]; values: ReadonlyMap<string,string>; report: RuntimeReport | null; denials: readonly Denial[]; role: SessionRole; phaseKind?: PhaseKind; baseTools: readonly string[] }): SessionPlan`
- Fakes: `InMemorySecretSource(values: Record<string,string>)`, `InMemoryKeychain(entries?: Record<string,string>, opts?: { throws?: boolean })` (key `service/name`), `ScriptedProbe` (`script(name, Result<ToolInfo[], …>)`, `calls`), `InMemoryProjectDirectory(ids: ProjectId[])`.

- [ ] **Step 1:** Scaffold package and repo tests; `bun install`; `bun test tests/repo/mcp-library-*` → PASS.
- [ ] **Step 2:** Write `server-definition.test.ts`: valid stdio `docs`/`/usr/local/bin/docs-mcp`/`["--read-only"]`/`["DOCS_TOKEN"]` ok; relative `npx` and `./bin/x` → `command`; `livespec` → `invalid-server` field `name`; `Docs`, `Code_Review`, `-a`, `a-`, `a--b`, 65 chars → `name`; header name `Bad Header` → `headers`; value with `\r\n` → `headers.<Name>`; placeholders `${b}`, `${}` with no such variable → `headers.<Name>`; empty command → `command`; `http://mcp.example.com/mcp` → `url`; `http://localhost:3000/mcp`, `http://127.0.0.1/mcp`, `http://[::1]/mcp` ok; `https://u:p@h/mcp` → `url`; variables `["A"]` with header `Authorization: Bearer ${B}` → `headers.Authorization`; `docs-token` → `variables`; duplicate or 33 variables → `variables`. Run → FAIL; implement `validateServer`; run → PASS.
- [ ] **Step 3:** `limits.test.ts`: `roles: []` → `invalid-setting`; `roles: ["designer"]` → `invalid-setting`; `{}` → both null; `admits` table: limit `implementer`+`build` admits (`implementer`,`build`) only, rejects (`implementer`,`review`), (`implementer`, undefined), (`reviewer`,`build`); null limits admit all. FAIL → implement → PASS.
- [ ] **Step 4:** `denials.test.ts`: `mcp__github__*`, `a,b`, `+x`, `-x`, `""`, role `designer` → `invalid-setting`; `{ role: null, kind: "tool", name: "mcp__github__create_issue" }` ok. `flags.test.ts`: `github`, `GitLab-MCP`, `mcp_git`, `gh`, `forgejo` → true; `digital`, `notes`, `gitter` → false. `mask.test.ts`: `masks every occurrence`, `masks short values` (`"ab"` in `"xaby ab"` → `"x***y ***"`), empty value ignored. FAIL → implement → PASS.
- [ ] **Step 5:** `plan.test.ts` (pure): `substitutes every placeholder` (`${T}-${T}` → `v-v`); `keeps replacement patterns verbatim` (value `a$&b` → `a$&b-a$&b`); stdio env holds only declared variables; servers sorted; missing variable → `skipped` `missing-variable` with `variables`; server denial by name (reported or not) → `skipped` `denied` and `mcp__notes__*` in exclude; tool denial `mcp__docs__delete` keeps `docs` passed and excludes only that tool; allowlist order `baseTools` minus denied tools, then project servers, then runtime servers not denied, then extension tools not denied, de-duplicated; null report → only base + project servers; denial with `role: "reviewer"` applies only to `reviewer`. FAIL → implement `buildPlan` as a composition of `admittedServers`, `skipDenied`, `resolveOrSkip` and `toolLists` (one small function each in `plan.ts`), plus `resolveServer`, `missingVariables` → PASS.
- [ ] **Step 6:** Ports in `src/ports.ts` and fakes with a short `fakes.test.ts` (keychain `throws` option rejects; scripted probe records calls). PASS.
- [ ] **Step 7:** `bun run typecheck && bun run lint && bun test packages/mcp-library tests/repo` → PASS. Commit `feat(mcp-library): add domain, ports and fakes`.

---

## Task 3: SQLite store — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/mcp-library/src/store/{schema,migrations,servers-repository,opt-ins-repository,reports-repository,denials-repository,repository,index}.ts`, `migrations.test.ts`, `repository.test.ts`
- Modify: `packages/mcp-library/src/server/index.ts` (export `mcpLibraryMigrations`, `McpLibraryTables`)

**Interfaces:** Produces `mcpLibraryMigrations`, `McpLibraryTables`, and one repository per table in `src/store/{servers,opt-ins,reports,denials}-repository.ts`, combined by `mcpLibraryRepository(db: Kysely<McpLibraryTables>)` into `{ servers, optIns, reports, denials }`. Methods: servers `insertServer`, `updateServer` (an SQL `UPDATE` that clears the check; never replace or delete+insert, which would cascade-delete opt-ins), `deleteServer` (returns opted-in project ids, cascade), `serverByName`, `saveCheck`, `upsertOptIn`, `deleteOptIn`, `optInsFor(projectId)`, `servers()`, `saveReport(agentId, reportedAt, report)`, `report(agentId)`, `addDenial`, `removeDenial`, `denials(projectId)`. JSON columns parsed on read; a row that fails to parse throws naming the table and key.

- [ ] **Step 1:** `migrations.test.ts` "Migrations create the tables": `createTestStore` + store migrations + `mcpLibraryMigrations` → `sqlite_master` lists the four tables. FAIL → implement → PASS.
- [ ] **Step 2:** `repository.test.ts`: round-trip server and check; `updateServer` clears check and keeps opt-ins; `deleteServer` returns `[p1, p2]` and removes their opt-ins (`pragma foreign_keys` on, as the store sets); report replace; `addDenial` twice keeps one row; role `null` stored as `*`. FAIL → implement → PASS.
- [ ] **Step 3:** `bun test packages/mcp-library` → PASS. Commit `feat(mcp-library): add sqlite store`.

---

> Tasks 4 and 5 may run in parallel lanes (Task 6 waits for Task 5, whose probe its check tests use); each only appends export lines to `src/server/index.ts` and `src/testing/index.ts`, so a merge conflict there is resolved by keeping both lines.

## Task 4: Environment-then-keychain secret source — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Easy
**Blocked by:** Task 2

**Files:**
- Create: `packages/mcp-library/src/testing/secret-source-contract.ts`, `src/adapters/env-then-keychain.ts`, `src/adapters/env-then-keychain.test.ts`, `src/adapters/bun-keychain.ts`, `src/fakes/secret-source.test.ts`
- Modify: `src/testing/index.ts`, `src/server/index.ts`

**Interfaces:** Produces `describeSecretSourceContract`, `envThenKeychain`, `bunKeychain`. Contract: known name → value; unknown name → `undefined`; empty string counts as missing.

- [ ] **Step 1:** Contract suite + run against `InMemorySecretSource` (`src/fakes/secret-source.test.ts`). PASS.
- [ ] **Step 2:** `env-then-keychain.test.ts`: contract suite with `make = (v) => envThenKeychain({ env: v, keychain: new InMemoryKeychain(), logger })`; "Environment wins" (`env-value` over `keychain-value`); "Keychain fallback" (service `livespec`); empty env value falls back; "Locked keychain is missing" (keychain throws → `undefined`, one `warn` whose message and fields contain `DOCS_TOKEN` and no value). FAIL → implement → PASS.
- [ ] **Step 3:** `bunKeychain` delegates to `Bun.secrets.get({ service, name })`; no automated test (touches the user keychain); covered by type check.
- [ ] **Step 4:** Commit `feat(mcp-library): add environment and keychain secret source`.

---

## Task 5: MCP SDK probe — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Modify: `packages/mcp-library/package.json` (`bun add -E @modelcontextprotocol/sdk@1.32.2` in the package), `bun.lock`, `src/server/index.ts`
- Create: `packages/mcp-library/src/adapters/sdk-probe.ts`, `src/adapters/sdk-probe.test.ts`, `test/fixtures/echo-server.ts` (stdio server using the SDK `McpServer`, tool `echo` description `Echo text`; exits 1 when `FIXTURE_TOKEN !== "t"`; writes its pid to `FIXTURE_PID_FILE` when set; writes `JSON.stringify(process.env)` to `FIXTURE_ENV_FILE` when set), `test/fixtures/silent-server.ts` (writes pid, ignores SIGTERM and stdin EOF, never answers, so only SIGKILL ends it)

**Interfaces:** Produces `sdkMcpProbe(): McpProbe`. Stdio: `StdioClientTransport({ command, args, env: { ...getDefaultEnvironment(), ...spec.env }, stderr: "pipe" })`, with `transport.stderr` drained into a bounded tail (last 4 KiB) used in `start-failed` messages; the child pid (`transport.pid`) is kept so a timeout SIGKILLs it at once before `client.close()`. HTTP: `StreamableHTTPClientTransport(new URL(url), { requestInit: { headers } })`. `Client.connect` + `listTools` following `nextCursor`; whole call raced against `timeoutMs`; `client.close()` in `finally`. Spawn error (ENOENT) → `start-failed` naming the command; process exit before initialize → `start-failed` with exit info; timeout → `timeout`; JSON-RPC or schema error → `protocol-error`. Fixture commands run as `process.execPath` with the fixture path as first arg.

- [ ] **Step 1:** Write tests: "Stdio server checked through the SDK probe" (token `t` → ok, tools `[{ name: "echo", description: "Echo text" }]`); wrong token → `start-failed`; "Server that never answers" (timeout 1500 ms, raised from 200 ms so the fixture can record its pid first → `timeout`; after the call, `process.kill(pid, 0)` throws within 1 s; per-test timeout 10 s); "Command that cannot start" (`/nonexistent/mcp-cmd` → `start-failed`, message contains the command); "Daemon variable is not inherited" (set `process.env.LIVESPEC_TELEMETRY_DSN` in the test process; env file has `PATH` and `FIXTURE_TOKEN`, no `LIVESPEC_TELEMETRY_DSN`). HTTP transport: one test against an in-process `Bun.serve` whose `fetch` checks `Authorization: Bearer abc` and passes the `Request` to the SDK's `WebStandardStreamableHTTPServerTransport.handleRequest` (stateless, `sessionIdGenerator: undefined`) → ok.
- [ ] **Step 2:** `bun test packages/mcp-library/src/adapters/sdk-probe.test.ts` → FAIL.
- [ ] **Step 3:** Implement `sdkMcpProbe`. Run → PASS (no flakes over 3 runs: `for i in 1 2 3; do bun test …; done`).
- [ ] **Step 4:** Commit `feat(mcp-library): add MCP SDK start-check probe`.

---

## Task 6: MCP library service — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3, Task 5

**Files:**
- Create: `packages/mcp-library/src/server/{deps,mcp-library,servers,opt-ins,check,runtime,plan,queries,traced,test-support}.ts` with tests `servers.test.ts`, `opt-ins.test.ts`, `check.test.ts`, `runtime.test.ts`, `plan.test.ts`, `queries.test.ts`, `traced.test.ts`, `secrets.test.ts`, `rebuild.test.ts`
- Modify: `src/server/index.ts` (export `createMcpLibrary`, `McpLibrary`, `McpLibraryDeps`, `McpLibraryErrorCode`)

**Interfaces:** Consumes Task 2 domain and fakes, Task 3 repository. Produces `createMcpLibrary`, `McpLibrary`, `McpLibraryDeps` (Contracts). `test-support.ts` builds a library on a test store migrated with store + `mcpLibraryMigrations`, `ManualClock`, `InMemorySecretSource`, `ScriptedProbe`, `InMemoryProjectDirectory([p1, p2])`, recording logger/tracer (copy the helpers from `packages/skills/src/server/test-support.ts`). Writes run in `store` units of work as `@livespec/skills` does (`reposFor(uow)`); reads use `readRepos(db)` outside a unit. `projects.exists(id)` is awaited before any unit opens (it reads through `ProjectService` on the same single-connection store).

- [ ] **Step 1:** `servers.test.ts`: "Valid stdio server", "Invalid names are refused", "Invalid stdio and variable lists are refused", "Reserved name is refused" (library unchanged), "Plain http to a remote host is refused", "Undeclared placeholder is refused", "Invalid variable name is refused", "Name taken", "Update clears the check", "Update keeps opt-ins", update unknown → `server-not-found`, "Remove cascades opt-ins", remove unknown → `server-not-found`. FAIL → implement `servers.ts` → PASS.
- [ ] **Step 2:** `opt-ins.test.ts`: "Default is off", "Unknown project is refused", unknown server → `server-not-found`, "Empty role limit is refused" (no opt-in stored), unknown phase kind → `invalid-setting`, "Opt-out", changing limits replaces them. FAIL → implement → PASS.
- [ ] **Step 3:** `check.test.ts`: "Check lists tools" (tools and `checkedAt` = clock ISO time); "Missing variable" (`DOCS_TOKEN`, `DOCS_URL` named, `probe.calls` empty, no tools); "Value in server output is masked" (probe error message contains `s3cret-value` → stored message has `***`, not the value); failed check stores no tools and logs one `warn` with `server` and `outcome` fields; unknown → `server-not-found`; probe receives the resolved spec and `timeoutMs` 15000 by default; descriptions are masked like messages; `checks through the SDK probe` (services built with `sdkMcpProbe()`: `checkTimeoutMs: 8000` for echo and the missing command, `200` for the silent fixture): the echo fixture → stored `ok` with `echo`, the silent fixture → stored `timeout`, `/nonexistent/mcp-cmd` → stored `start-failed` naming it. FAIL → implement → PASS.
- [ ] **Step 4:** `runtime.test.ts`: "Report replaces the previous one"; report for `pi` leaves `codex` unchanged; "Denial survives a new report"; "Pattern is refused"; deny unknown project → `project-not-found`; deny twice → one entry; `allow` removes. FAIL → implement → PASS.
- [ ] **Step 5:** `plan.test.ts` (service level): "Server not opted in is not passed", "Role and phase limits", "Variables are resolved", "Missing variable skips the server", "Denied name skips the project server", "Role-limited denial skips only that role", "Tool denial on a project server", "Denial without a runtime report", "Denied runtime tool is excluded from the allowlist", "Denied runtime server", "No runtime report", "Flag is not a denial", "Value is substituted verbatim", "Only passed servers resolve variables" (a recording secret source lists the names asked), unknown project → `project-not-found`; a plan writes nothing (row counts of all four tables unchanged). FAIL → implement `plan.ts` (reads, resolves each declared variable once through `SecretSource`, calls `buildPlan`) → PASS.
- [ ] **Step 6:** `queries.test.ts`: "One read with opt-ins" (build the library deps with `db: store.db.withPlugin(counter)` where `counter = { transformQuery: (a) => { n++; return a.node; }, transformResult: async (a) => a.result }`; assert `n` ≤ 2 for the read); `listServers()` without project → `optIn: null` everywhere; "Forge names are flagged"; "Inventory with denials". FAIL → implement → PASS.
- [ ] **Step 7:** `traced.test.ts` "Refused opt-in is traced" (`mcp_library.optIn`, `error.code` `server-not-found`); every span's attributes contain no secret. `secrets.test.ts` "Value never reaches the database": add, check (probe ok), check again with a probe failure whose message and a tool description contain `s3cret-value`, opt in, plan with `s3cret-value`; scan every text/blob column of every table in `sqlite_master` with `instr(…, 's3cret-value')`, all recorded logs (message + JSON fields) and span attributes → none. `rebuild.test.ts` "State survives a rebuild". FAIL → implement `traced.ts` → PASS.
- [ ] **Step 8:** `bun run typecheck && bun run lint && bun test packages/mcp-library` → PASS. Commit `feat(mcp-library): add library service`.

---

## Task 7: Composition root wiring — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 4, Task 5, Task 6

**Files:**
- Modify: `apps/web/src/lib/server/composition/{compose,wire,tokens}.ts`, `apps/web/src/main.ts`, `apps/web/src/hooks.server.ts`, `tests/web/composition/compose.test.ts`, `tests/web/composition/wire.test.ts`
- Modify: `tests/web/composition/compose.test.ts` `compose` helper passes `env: {}` and `keychain: new InMemoryKeychain()`; `tests/web/composition/wire.test.ts` migration list adds `mcpLibraryMigrations`

**Interfaces:** Consumes `createMcpLibrary`, `mcpLibraryMigrations`, `envThenKeychain`, `bunKeychain`, `sdkMcpProbe`, `InMemorySecretSource`. Produces `McpLibraryToken`, `composeApp` deps `env`, `AppAdapters.mcpLibrary?` (Contracts). Project directory adapter: `{ exists: async (id) => (await scope.resolve(ProjectsToken).get(id)).ok }`.

- [ ] **Step 1:** `compose.test.ts`: extend "Container from AppConfig" to resolve `McpLibraryToken` and expect the applied migration `202612150000_mcplibrary_create_tables`; add "Data directory from before the mcplibrary migrations" (pre-migrate every other set, then build → `mcp_servers` exists); add "MCP library service reads variables from the process environment" (`composeApp(config, { home, env: { DOCS_TOKEN: "s3cret" } })`, add project via `ProjectsToken` using an initialised temp git repo as the existing tests do, add stdio `docs` (command `/usr/local/bin/docs-mcp`) with `DOCS_TOKEN`, opt in, plan → `env.DOCS_TOKEN === "s3cret"`; scan `<data dir>/livespec.db` columns for `s3cret` → none). Run → FAIL.
- [ ] **Step 2:** Add `env` to `composeApp` deps and an optional `keychain?: Keychain` (default `bunKeychain`; the env scenario passes `InMemoryKeychain` so the test never touches the user keychain); `main.ts` and `hooks.server.ts` pass `input.env`; add `mcpLibraryMigrations` to the migration list after `skillsMigrations`; build `envThenKeychain({ env: deps.env, keychain: deps.keychain ?? bunKeychain, logger })` inside the wiring path that has the logger, pass it as `AppAdapters.mcpLibrary.secrets`; bind `McpLibraryToken` in `wireApp` after the skill library. Extend `AppDatabase` with `McpLibraryTables`.
- [ ] **Step 3:** `wire.test.ts`: wiring with fakes resolves `McpLibraryToken`; with no `mcpLibrary` adapters a plan resolves no variable (server skipped `missing-variable`).
- [ ] **Step 4:** `bun run check` → PASS (full gate). Commit `feat(web): wire the MCP library into the composition root`.

---

## Task 8: Verify follow-ups — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4, 8.5, 8.6
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:**
- Modify: `packages/mcp-library/src/index.ts`, `src/domain/values.ts`, `src/domain/plan.ts`, `src/domain/server-definition.ts` (placeholder regex becomes module-private: a `placeholders(template)` helper in `server-definition.ts` or a non-exported constant), `src/server/index.ts`, `tests/repo/mcp-library-entries.test.ts`
- Create: `packages/mcp-library/src/domain/report.ts` (+ `report.test.ts`): `sanitizeReport(r: RuntimeReport): { report: RuntimeReport; dropped: readonly string[] }` reusing the name rule of `validateDenial` (extract a shared `isValidToolName(name)` in `domain/denials.ts`)
- Modify: `src/server/runtime.ts` (+ `runtime.test.ts`), `src/adapters/env-then-keychain.ts` (+ test), `src/server/check.ts` (+ `check.test.ts`), `src/store/servers-repository.ts`, `src/store/denials-repository.ts`, `src/store/json.ts`, `src/store/repository.test.ts`, `src/domain/mask.ts` (+ test), `src/adapters/sdk-probe.test.ts`, `src/adapters/env-then-keychain.test.ts`, `src/fakes/secret-source.test.ts`, `tests/repo/mcp-library-guard.test.ts`

**Interfaces:** No public contract change: `McpLibrary`, `McpProbe`, `SecretSource` keep their shapes. Public surface after 8.1: root `.` exports the domain functions and types, ports and `MASK`; `./server` exports `mcpLibraryMigrations`, `McpLibraryTables`, `createMcpLibrary`, `McpLibrary`, `McpLibraryErrorCode`, `McpLibraryDeps`, `envThenKeychain`, `bunKeychain`, `sdkMcpProbe`.

- [ ] **Step 1 (8.1):** In `mcp-library-entries.test.ts` assert `"PLACEHOLDER" in await import("@livespec/mcp-library")` is false and `"mcpLibraryRepository" in await import("@livespec/mcp-library/server")` is false → FAIL; make the regex module-private and drop the repository export (`server/deps.ts` imports it from `../store/index.ts`) → PASS.
- [ ] **Step 2 (8.2):** `report.test.ts` and `runtime.test.ts` "Invalid names are dropped" (servers `notes`, `bad,name`; tools `web_search`, `*`, `-x` → stored `notes` + `web_search`; three `warn` entries each with fields `agent: "pi"` and `name`) and `plan.test.ts` "Planned allowlist stays valid" (report server `a,b` → no list entry contains `,`) → FAIL; implement `sanitizeReport`, call it in `reportRuntimeTools` before saving, log each dropped name → PASS.
- [ ] **Step 3 (8.3):** `env-then-keychain.test.ts` "Locked keychain warns once per variable" (throwing keychain; `DOCS_TOKEN` ×3, `API_KEY` ×1 → exactly 2 warns) → FAIL; keep a per-source `Set` of warned names → PASS.
- [ ] **Step 4 (8.4):** `check.test.ts` "concurrent checks of one server both store": a ScriptedProbe that, during the first check, runs a second `checkServer` to completion; afterwards the stored check is the first check's result and no `server-not-found` is returned → FAIL; compare only `name`, `transport`, `variables` → PASS.
- [ ] **Step 5 (8.5):** `repository.test.ts`: a row with `check_outcome` set and `checked_at` null makes the read throw naming `mcp_servers <name> checked_at`; a row with `check_outcome = "bogus"` throws naming `check_outcome`; a denial row with role `designer` or kind `bogus` throws → FAIL; implement guards in `json.ts`-style helpers → PASS. `server-definition.test.ts`: `http://localhost:3000/mcp` and `http://[::1]:8080/mcp` stay valid after switching to `parsed.hostname` (note `URL.hostname` of `[::1]` is `[::1]`). `mask.test.ts`: values `*` and `a*` over `a* *` → `*** ***` (single pass with an escaped alternation regex, longest first). Replace `"review" as never` with `"review" as PhaseKind`.
- [ ] **Step 6 (8.6):** `sdk-probe.test.ts`: HTTP server answering 401 → `start-failed`; a `raw-server.ts` mode answering `tools/list` with error code -32001 → `timeout`. Rename tests to scenario names: "Environment wins", "Keychain fallback", "Locked keychain is missing", "Domain stays free of infrastructure", and `describeSecretSourceContract` suite title "Secret sources behave alike".
- [ ] **Step 7:** `bun run check` → PASS; run `sdk-probe.test.ts` and `check.test.ts` 3× consecutively. Commit per step (conventional commits).

---

## Scenario → test

**mcp-library**
- Domain stays free of infrastructure → `tests/repo/mcp-library-guard.test.ts`
- Migrations create the tables → `packages/mcp-library/src/store/migrations.test.ts`
- Valid stdio server → `src/server/servers.test.ts` (+ `src/domain/server-definition.test.ts`)
- Invalid names are refused → `src/server/servers.test.ts`
- Invalid stdio and variable lists are refused → `src/server/servers.test.ts` (+ `src/domain/server-definition.test.ts`)
- Reserved name is refused → `src/server/servers.test.ts`
- Invalid variable name is refused → `src/server/servers.test.ts`
- Plain http to a remote host is refused → `src/server/servers.test.ts`
- Value is substituted verbatim → `src/server/plan.test.ts` (+ `src/domain/plan.test.ts`)
- Undeclared placeholder is refused → `src/server/servers.test.ts`
- Name taken → `src/server/servers.test.ts`
- Update clears the check → `src/server/servers.test.ts`
- Remove cascades opt-ins → `src/server/servers.test.ts`
- Update keeps opt-ins → `src/server/servers.test.ts` (+ `src/store/repository.test.ts`)
- Value never reaches the database → `src/server/secrets.test.ts`
- Value in server output is masked → `src/server/check.test.ts`
- Environment wins → `src/adapters/env-then-keychain.test.ts`
- Keychain fallback → `src/adapters/env-then-keychain.test.ts`
- Locked keychain is missing → `src/adapters/env-then-keychain.test.ts`
- Locked keychain warns once per variable → `src/adapters/env-then-keychain.test.ts`
- Default is off → `src/server/opt-ins.test.ts`
- Unknown project is refused → `src/server/opt-ins.test.ts`
- Empty role limit is refused → `src/server/opt-ins.test.ts`
- Opt-out → `src/server/opt-ins.test.ts`
- Check lists tools → `src/server/check.test.ts`
- Stdio server checked through the SDK probe → `src/adapters/sdk-probe.test.ts` + `src/server/check.test.ts` (`checks through the SDK probe`)
- Server that never answers → `src/adapters/sdk-probe.test.ts` + `src/server/check.test.ts`
- Command that cannot start → `src/adapters/sdk-probe.test.ts` + `src/server/check.test.ts`
- Missing variable → `src/server/check.test.ts`
- Daemon variable is not inherited → `src/adapters/sdk-probe.test.ts`
- Report replaces the previous one → `src/server/runtime.test.ts`
- Invalid names are dropped → `src/server/runtime.test.ts` (+ `src/domain/report.test.ts`)
- Planned allowlist stays valid → `src/server/plan.test.ts`
- Forge names are flagged → `src/server/queries.test.ts` (+ `src/domain/flags.test.ts`)
- Flag is not a denial → `src/server/plan.test.ts`
- Denial survives a new report → `src/server/runtime.test.ts`
- Pattern is refused → `src/server/runtime.test.ts`
- Only passed servers resolve variables → `src/server/plan.test.ts`
- Server not opted in is not passed → `src/server/plan.test.ts`
- Role and phase limits → `src/server/plan.test.ts`
- Variables are resolved → `src/server/plan.test.ts`
- Missing variable skips the server → `src/server/plan.test.ts`
- Denied name skips the project server → `src/server/plan.test.ts`
- Role-limited denial skips only that role → `src/server/plan.test.ts`
- Tool denial on a project server → `src/server/plan.test.ts`
- Denial without a runtime report → `src/server/plan.test.ts`
- Denied runtime tool is excluded from the allowlist → `src/server/plan.test.ts`
- Denied runtime server → `src/server/plan.test.ts`
- No runtime report → `src/server/plan.test.ts`
- One read with opt-ins → `src/server/queries.test.ts`
- Inventory with denials → `src/server/queries.test.ts`
- Refused opt-in is traced → `src/server/traced.test.ts`
- State survives a rebuild → `src/server/rebuild.test.ts`
- Secret sources behave alike → `src/fakes/secret-source.test.ts` and `src/adapters/env-then-keychain.test.ts`

**domain-contracts**
- Session with stdio and HTTP MCP servers → `packages/contracts/src/ports/agent-session/fake.test.ts`
- Interrupt ends the turn, Resume keeps the agent session, Unknown session is not found, Close ends the session, Effort can be set on an open session → existing `describeAgentSessionContract` suite (unchanged)

**composition-root**
- Container from AppConfig → `tests/web/composition/compose.test.ts` (extended)
- Data directory from before the mcplibrary migrations → `tests/web/composition/compose.test.ts`
- MCP library service reads variables from the process environment → `tests/web/composition/compose.test.ts`
- All other existing scenarios → existing tests in `tests/web/composition/` (unchanged)
