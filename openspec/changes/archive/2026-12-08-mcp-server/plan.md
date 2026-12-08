# MCP Server Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (mcp-server, app-daemon, composition-root) and `design.md`.

**Goal:** The livespec MCP server on `/mcp` and the role-scoped, transport-free tool registry, with session tokens bound to one project/subject/role/task, validated and audited calls, and the four shared read tools.

**Architecture:** New package `@livespec/mcp`:

- `domain/` (pure): tool definition, parameter rules, binding.
- `services/`: registry, session tokens, call dispatcher.
- `tools/`: shared read tools.
- `ports.ts`: `StatusReader`, `ProjectForge`, `AuditLog`.
- `server/` (`./server`): migrations, SQLite audit log, MCP HTTP handler, the only importer of `@modelcontextprotocol/sdk`.
- `testing/`: fakes.

The web app routes `/mcp` past the cookie check to the handler bound in the composition root.

**Tech Stack:** Bun, TypeScript (strict), Valibot `1.6.0`, `@valibot/to-json-schema` `1.8.1`, `@modelcontextprotocol/sdk` `1.32.2` (`Server` + `WebStandardStreamableHTTPServerTransport`), Kysely `0.29.9` on `bun:sqlite`, `bun:test`.

## Global Constraints

- **Package manifest:**
  - Bun only. Exact versions (`tests/repo/versions.test.ts`).
  - `"private": true`, `"type": "module"`, `"license": "SEE LICENSE IN LICENSE.md"`.
- **Imports:**
  - The root entry of `@livespec/mcp` imports nothing from `kysely`, `bun:sqlite`, `@livespec/store` or `@modelcontextprotocol/sdk`.
  - `src/domain/` imports only `@livespec/contracts`, `valibot`, `@valibot/to-json-schema` and relative domain files. It never uses `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.` or `process.`.
  - `packages/*` never import `@livespec/di` and never read `process.env`.
- **Fixed values:**
  - Migration `202612110000_mcp_create_tables`, module `mcp`, table `mcp_tool_calls`.
  - Tool name pattern `^[a-z][a-z0-9_]{0,63}$`.
  - Token: 32 random bytes, base64url, SHA-256 digest kept.
  - Audit `tool` is cut to 100 characters.
  - Span name `mcp.tool_call`.
  - MCP server name `livespec`. Path exactly `/mcp`.
- **Errors:** business outcomes are `Result` with `DomainError`. Registration rule violations and handler throws are defects.
- **Gate:** `bun run check` passes at the end of every task.

## Review Focus

1. **Huge or deeply nested argument payloads.** A deeply nested `rawArgs`, or a tool name of 10 000 characters, must not crash dispatch or bloat the audit. Expect `unavailable` with the name cut to 100 in the audit row. *Test (Task 2):* `call(binding, "x".repeat(10_000), {})` gives `unavailable` and the audit `tool.length === 100`.
2. **Bearer header variants.**
   - `authorization: bearer <t>` (lowercase scheme), `Bearer  <t>` (two spaces) and `Bearer <t> extra` must not throw.
   - Expected: the scheme is case-insensitive; one or more spaces are accepted; anything after the token gives 401.
   - *Test (Task 4):* a table over these header values.
3. **Malformed JSON-RPC body with a valid token.** The SDK must answer with a JSON-RPC parse error (HTTP 400), not a 500, and no audit row is written. *Test (Task 4):* posting `{not json` gives status 400.
4. **A handler that returns non-serialisable data** (a `bigint` or a cycle). It must become `error` with a generic message, not crash the MCP response. The dispatcher serialises the data inside its try block. *Test (Task 2):* `run` returning `{ n: 1n }` gives `error`.
5. **Revoking a session while a call is in flight.** The binding was resolved at request start, so the call finishes, and the next request gives 401. *Test (Task 4):* revoke after `tools/list`; the next `tools/call` gives 401.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `SessionSubject` | new | `{ readonly kind: "shaping"; readonly id: ShapingId } \| { readonly kind: "change"; readonly id: ChangeId }` | yes |
| `SessionBinding` | new | `Readonly<{ sessionId: SessionId; projectId: ProjectId; subject: SessionSubject; role: SessionRole; taskId: string }>` | yes |
| `ToolContext` | new | `Readonly<{ binding: SessionBinding }>` | yes |
| `ToolArgs` | new | `v.ObjectSchema<v.ObjectEntries, any> \| v.StrictObjectSchema<v.ObjectEntries, any> \| v.LooseObjectSchema<v.ObjectEntries, any>` | yes |
| `ToolError` | new | `DomainError<string>` | yes |
| `Tool<A extends ToolArgs>` | new | `interface { readonly name: string; readonly description: string; readonly roles: readonly SessionRole[]; readonly args: A; check?(ctx: ToolContext, args: v.InferOutput<A>): Promise<Result<void, { message: string }>>; run(ctx: ToolContext, args: v.InferOutput<A>): Promise<Result<unknown, ToolError>> }`. `check` and `run` use method syntax (bivariant), so any `Tool<A>` is assignable to `AnyTool`. | yes |
| `AnyTool` | new | `Tool<ToolArgs>`: the type the registry stores and tool factories return. The dispatcher passes Valibot's parsed output, which is the one documented unchecked spot. | yes |
| `defineTool` | new | `<A extends ToolArgs>(tool: Tool<A>) => Tool<A>` (identity, for inference) | yes |
| `forbiddenParameter` | new (domain) | `(schema: JsonSchema) => { key: string; rule: "decision" \| "scope" } \| undefined`, where `JsonSchema = Readonly<Record<string, unknown>>` | no |
| `DECISION_WORDS` | new | `["answer","answers","approve","approved","approval","outcome"] as const` | yes |
| `SCOPE_KEYS` | new | `["project","projectid","repo","repository","owner","shapingid","changeid","sessionid","role","taskid"] as const` | yes |
| `ToolRegistrationError` | new | `class extends Error { readonly tool: string; readonly reason: string }`, with message `` `tool ${tool}: ${reason}` `` | yes |
| `ListedTool` | new | `Readonly<{ name: string; description: string; inputSchema: JsonSchema }>` | yes |
| `ToolRegistry` | new | `{ register(tool: AnyTool): void; list(role: SessionRole): readonly ListedTool[]; get(name: string): AnyTool \| undefined }`. Tools are kept in a `Map`, so `get("constructor")` is `undefined`. | yes |
| `createToolRegistry` | new | `() => ToolRegistry`. The JSON Schema comes from `toJsonSchema(args, { errorMode: "ignore" })` without the `$schema` key. | yes |
| `validateBinding` | new | `(b: SessionBinding) => Result<SessionBinding, DomainError<"invalid-binding">>` | yes |
| `SessionTokens` | new | `{ issue(b: SessionBinding): Result<string, DomainError<"invalid-binding">>; resolve(token: string): SessionBinding \| undefined; revoke(sessionId: SessionId): void }` | yes |
| `createSessionTokens` | new | `(deps?: { random?: (bytes: Uint8Array) => void }) => SessionTokens`. Default random: `crypto.getRandomValues`. Digest: `new Bun.CryptoHasher("sha256")`, hex. | yes |
| `CallOutcome` | new | `"ok" \| "invalid" \| "refused" \| "unavailable" \| "failed" \| "error"` | yes |
| `ToolCallResult` | new | `{ outcome: "ok"; data: unknown } \| { outcome: "invalid"; issues: readonly { path: string; message: string }[] } \| { outcome: "refused"; message: string } \| { outcome: "unavailable"; message: string } \| { outcome: "failed"; code: string; message: string } \| { outcome: "error"; message: string }`. The `unavailable` message is `` `tool ${name} is not available in this session` ``; the `error` message is `"internal error"`. An issue path is the dotted path, or `""` for the root. | yes |
| `ToolCalls` | new | `{ call(binding: SessionBinding, name: string, rawArgs: unknown): Promise<ToolCallResult> }` | yes |
| `createToolCalls` | new | `(deps: { registry: ToolRegistry; audit: AuditLog; logger: Logger; tracer: Tracer; clock: Clock }) => ToolCalls` | yes |
| `AuditRecord` | new | `Readonly<{ sessionId: SessionId; projectId: ProjectId; role: SessionRole; tool: string; outcome: CallOutcome; errorCode?: string; durationMs: number; calledAt: Date }>` | yes |
| `AuditLog` | new (port) | `{ record(r: AuditRecord): Promise<void> }` | yes |
| `SubjectStatus` | new | `Readonly<{ subject: { kind: "shaping" \| "change"; id: string; title: string }; phase: string; status: string; openRequests: readonly { id: string; kind: string; title: string }[]; units: readonly { id: string; title: string; status: string }[]; allowedActions: readonly string[] }>` | yes |
| `StatusReader` | new (port) | `{ read(binding: SessionBinding): Promise<Result<SubjectStatus, DomainError<string>>> }` | yes |
| `ProjectForge` | new (port) | `{ forProject(projectId: ProjectId): Promise<Result<{ forge: ForgePort; repo: RepoRef }, DomainError<string>>> }` | yes |
| `ReferenceReader` | new (port) | `{ search(projectId: ProjectId, query: string, options?: { limit?: number }): Promise<readonly unknown[]>; resolve(projectId: ProjectId, ref: Reference): Promise<{ status: "current" \| "changed" \| "missing"; referencedVersion: number; item?: { updatedAt: Date } & Record<string, unknown> }> }`. It is structural, so `ReferenceSearch` satisfies it without the root entry importing `@livespec/references/server`. `Reference` comes from the browser-safe `@livespec/references` root. | yes |
| `createSharedReadTools` | new | `(deps: { status: StatusReader; references: ReferenceReader; projectForge: ProjectForge }) => readonly AnyTool[]` | yes |
| `unavailableStatusReader`, `unavailableProjectForge` | new | Adapters whose methods answer `err(domainError("unavailable", "not available yet"))` | yes |
| `McpTables` | new | `{ mcp_tool_calls: { id: Generated<number>; session_id: string; project_id: string; role: string; tool: string; outcome: string; error_code: string \| null; duration_ms: number; called_at: number } }`. Index `mcp_tool_calls_session_called_at` on `(session_id, called_at)`. | yes |
| `mcpMigrations` | new (`./server`) | `ModuleMigrations` `{ module: "mcp", migrations: { "202612110000_mcp_create_tables": … } }` | yes |
| `createSqliteAuditLog` | new (`./server`) | `(db: Kysely<McpTables>) => AuditLog` | yes |
| `createMcpHandler` | new (`./server`) | `(deps: { tokens: SessionTokens; registry: ToolRegistry; calls: ToolCalls; logger: Logger }) => (request: Request) => Promise<Response>` | yes |
| `InMemoryStatusReader` | new (`./testing`) | `class implements StatusReader { set(subjectId: string, s: SubjectStatus \| DomainError<string>): void }`. A missing subject gives `not-found`. | yes |
| `fakeProjectForge` | new (`./testing`) | `(map: Readonly<Record<string, { forge: ForgePort; repo: RepoRef }>>) => ProjectForge`. A missing project gives `not-found`. | yes |
| `recordingTracer`, `recordingLogger` | new (`./testing`) | `() => Tracer & { spans: { name: string; attributes: Record<string, unknown> }[] }` and `() => Logger & { logs: { level: LogLevel; msg: string; fields: Record<string, unknown> }[] }`, with the shape of `packages/projects/src/server/test-support.ts` | yes |
| `RecordingAuditLog` | new (`./testing`) | `class implements AuditLog { readonly records: AuditRecord[]; failNext(error: Error): void }` | yes |
| `MCP_PATH` | new (web) | `"/mcp" as const` in `guard.ts` | no |
| `AppDatabase` | modified (web) | adds `& McpTables` | no |
| `ToolRegistryToken`, `SessionTokensToken`, `ToolCallsToken`, `McpHandlerToken` | new (web) | `token<ToolRegistry>("ToolRegistry")`, `token<SessionTokens>("SessionTokens")`, `token<ToolCalls>("ToolCalls")`, `token<(r: Request) => Promise<Response>>("McpHandler")` | yes (later changes resolve them) |
| `AppAdapters` | modified (web) | adds `statusReader?: StatusReader; projectForge?: ProjectForge`, defaulting to the `unavailable*` adapters | no |
| `/mcp` route | new (web) | `apps/web/src/routes/mcp/+server.ts`. `POST`, `GET` and `DELETE` are `RequestHandler`s returning `locals.scope.resolve(McpHandlerToken)(request)` (`locals.scope` is non-optional in `app.d.ts`). | yes |

---

## Task 1: MCP package and tool registry — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create:
  - `packages/mcp/package.json`
  - `packages/mcp/src/index.ts`
  - `packages/mcp/src/server/index.ts` (empty export)
  - `packages/mcp/src/testing/index.ts` (empty export)
  - `packages/mcp/src/domain/tool.ts`
  - `packages/mcp/src/domain/binding.ts` (types only)
  - `packages/mcp/src/domain/parameter-rules.ts` (+ `.test.ts`)
  - `packages/mcp/src/services/registry.ts` (+ `.test.ts`)
- Create: `tests/repo/mcp-guard.test.ts`, `tests/repo/mcp-entries.test.ts`
- Modify: `bun.lock`, and the root `package.json` `devDependencies` (add `@livespec/mcp: workspace:*`, as for the other packages)

**Interfaces:**
- Produces: `Tool`, `AnyTool`, `ToolArgs`, `ToolContext`, `ToolError`, `defineTool`, `SessionBinding`, `SessionSubject` (types only, in `domain/binding.ts`, created in this task so `ToolContext` compiles; Task 2 adds `validateBinding` to it), `forbiddenParameter`, `DECISION_WORDS`, `SCOPE_KEYS`, `ToolRegistrationError`, `ListedTool`, `ToolRegistry`, `createToolRegistry`.

- [ ] **Step 1: Scaffold the package.**
  - Copy `packages/sample` and rename it to `@livespec/mcp`, with exports `.`, `./server` and `./testing`.
  - Declare every dependency of the package here, so Tasks 3 and 4 never touch `package.json` or `bun.lock`:
    - `@livespec/contracts`, `@livespec/references` and `@livespec/store` (`workspace:*`)
    - then `bun add -E valibot@1.6.0 @valibot/to-json-schema@1.8.1 kysely@0.29.9 @modelcontextprotocol/sdk@1.32.2` in `packages/mcp`
  - Run `bun install`.
- [ ] **Step 2: Write the repo tests.** Model them on `tests/repo/references-guard.test.ts` and `references-entries.test.ts`:
  - The guard walks the static import graph from `packages/mcp/src/index.ts` and fails on `kysely`, `bun:sqlite`, `@livespec/store`, `@modelcontextprotocol/sdk` and `@livespec/references/server`.
  - The guard also applies the `domain/` purity rules from Global Constraints.
  - The entries test imports `.`, `./server` and `./testing`.
  - Run `bun test tests/repo/mcp-*` → FAIL until the entries exist, then PASS.
- [ ] **Step 3: Write failing tests in `parameter-rules.test.ts`.** Use JSON Schemas produced from Valibot via `toJsonSchema`.
  - Refused as `decision`: `{answer}`, `{approvalState}`, `{review_outcome}`, `{items: array(strictObject({approved_by}))}`, `{x: union([strictObject({answers}), string()])}` and `{APPROVE}`.
  - Refused as `scope`: `{projectId}`, `{change_id}`, `{repo}`, `{filters: strictObject({project})}`, `{"task-id"}` and `{Role}`.
  - Refused through `$defs`: a hand-written schema `{ type: "object", properties: { x: { $ref: "#/$defs/X" } }, $defs: { X: { type: "object", properties: { approval: {} } } } }`.
  - Allowed: `{question, candidates: array(strictObject({consequence}))}`, `{reference}`, `{projects_count}` (not exact scope) and `{reproach}` (no word match).
  - Return value: `forbiddenParameter` names the offending key as a dotted path, for example `items[].approved_by`.
- [ ] **Step 4: Implement `forbiddenParameter`.**
  - Words come from `key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[\s_-]+/)`.
  - The scope check compares `key.toLowerCase().replace(/[_-]/g, "")` with `SCOPE_KEYS`.
  - The recursion covers:
    - `properties`, `patternProperties` and an object-valued `additionalProperties`
    - `items` (object or array)
    - `anyOf`/`oneOf`/`allOf`, `not` and `if`/`then`/`else`
    - the schemas under `$defs`/`definitions`, each visited once
  - Run → PASS.
- [ ] **Step 5: Write failing tests in `registry.test.ts`.**
  - `report_progress` for `["shaping","main"]` with `strictObject({ text: string() })`: `list("shaping")` → `[{ name: "report_progress", description, inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false } }]`, and `list("scout")` → `[]`.
  - Duplicate registration throws `ToolRegistrationError` with `tool === "report_progress"`, and the first tool's description is unchanged.
  - These are refused, each with a `ToolRegistrationError` naming the tool:
    - name `Report-Progress`
    - name `x` with roles `[]`
    - name `y` with role `"admin"` (cast)
    - args `v.string()` (cast)
    - args containing `answer`, with reason `decision parameter answer`
    - args containing `projectId`, with reason `scope parameter projectId`
  - `get("constructor")`, `get("__proto__")` and `get("toString")` → `undefined`.
  - Listing order: tools registered as `submit_finding` (reviewer) and `get_status` (all roles). `list("reviewer")` → names `["get_status","submit_finding"]`, and `list("scout")` → `["get_status"]`.
- [ ] **Step 6: Implement `createToolRegistry`.**
  - It validates in this order: name, duplicate, roles (`SESSION_ROLES`), object schema (`schema.type === "object"`), forbidden parameters.
  - It stores `{ tool, inputSchema }` with `$schema` removed, in a `Map<string, …>`.
  - Run `bun test packages/mcp tests/repo` → PASS. Run `bun run check` → PASS.
- [ ] **Step 7: Commit** `feat(mcp): tool registry with decision and scope parameter checks`.

---

## Task 2: Session tokens and call dispatch — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create:
  - `packages/mcp/src/domain/binding.test.ts`
  - `packages/mcp/src/services/session-tokens.ts` (+ `.test.ts`)
  - `packages/mcp/src/ports.ts`
  - `packages/mcp/src/services/tool-calls.ts` (+ `.test.ts`)
  - `packages/mcp/src/testing/recording-audit-log.ts`
  - `packages/mcp/src/services/execute.ts`
  - `packages/mcp/src/testing/recording.ts`: `recordingTracer` and `recordingLogger` (Contracts)
- Modify: `packages/mcp/src/domain/binding.ts` (add `validateBinding`), `packages/mcp/src/index.ts`, `packages/mcp/src/testing/index.ts`

**Interfaces:**
- Consumes: `ToolRegistry`, `Tool`, `SessionBinding` (Task 1).
- Produces: `validateBinding`, `SessionTokens`, `createSessionTokens`, `AuditRecord`, `AuditLog`, `CallOutcome`, `ToolCallResult`, `ToolCalls`, `createToolCalls`, `RecordingAuditLog`.

- [ ] **Step 1: Write failing tests in `binding.test.ts`.**
  - Valid `main`/change binding → ok.
  - Role `orchestrator` → `invalid-binding`.
  - `taskId` `""` → `invalid-binding`.
  - `taskId` of 201 characters → `invalid-binding`.
  - Implement `validateBinding` → PASS.
- [ ] **Step 2: Write failing tests in `session-tokens.test.ts`.**
  - "Token resolves to its binding": resolving returns a deep-equal binding, and the token matches `/^[A-Za-z0-9_-]{43}$/`.
  - "Revoked and replaced tokens stop working", as in the spec.
  - "Token of a previous run": issue with service A, resolve with a new service B → `undefined`.
  - "Orchestrator gets no token" → `invalid-binding`.
  - With an injected `random` that fills `0x01`, the token is `"AQEB…"`, and resolving the hex SHA-256 digest of that token returns `undefined`, because only digests are keys.
- [ ] **Step 3: Implement `createSessionTokens`.**
  - A `Map<digest, SessionBinding>` and a `Map<SessionId, digest>`.
  - The token is `Buffer.from(bytes).toString("base64url")`.
  - `issue` calls `revoke(sessionId)` first.
  - Run → PASS.
- [ ] **Step 4: Write failing tests in `tool-calls.test.ts`.**
  - Fixtures: a registry with `echo` (main, `strictObject({ text: string() })`), `locked` (main, a check refusing `the plan is locked`), `submit_finding` (reviewer), `boom` (main, `run` throws `new Error("boom")`), `gone` (main, run → `err(domainError("not-found","no such unit"))`) and `big` (main, run → `ok({ n: 1n })`). Plus a `RecordingAuditLog`, `recordingLogger`, `recordingTracer` and `ManualClock`.
  - The tests:
    - "Token for one role cannot call another role's tool": a scout calls `submit_finding` → `unavailable`. The check and run spies were not called, and the message equals the one for `call(scout, "nope", {})`.
    - "Missing arguments are an empty object": a tool with `strictObject({})` called with `undefined` → `ok`.
    - "Invalid arguments…": `echo` with `{ text: 5 }` → `invalid` with `issues[0].path === "text"`, and the check is not called.
    - "State check refuses…" → `refused` with `the plan is locked`.
    - "Handler error result": `gone` → `failed` with `not-found` and `no such unit`.
    - "Handler throws": `boom` → `{ outcome: "error", message: "internal error" }`. An `error` log has `fields.tool === "boom"` and `String(fields.error)` contains `boom`.
    - Review Focus 4: `big` → `error`.
    - "Every call is audited": four calls (ok, invalid, refused, unavailable) give four records with the matching `outcome`, `sessionId`, `projectId`, `role` and `tool`. `JSON.stringify(records)` does not contain the argument value `"secret-arg"`.
    - "Audit failure does not change the result": `audit.failNext(new Error("disk"))`, then `echo` → `ok`, and an `error` log is written.
    - "Span per call" (dispatcher level, with the local `echo` tool, because Task 2 does not depend on Task 3): one span named `mcp.tool_call` with attributes `{ "mcp.tool": "echo", "mcp.role": "main", "project.id": "p1", "mcp.outcome": "ok" }`, and one `debug` log with the same fields plus `durationMs`.
    - Review Focus 1:
      - A name of 10 000 characters → `unavailable`. The audit `tool`, the span attribute `mcp.tool` and the name in the message are each cut to 100 characters.
      - A `rawArgs` nested 10 000 levels deep for `echo` → `invalid`, with no throw.
- [ ] **Step 5: Implement `createToolCalls`.**
  - Split by responsibility:
    - `execute(registry, binding, name, rawArgs): Promise<ToolCallResult>` in `services/execute.ts`: the pure pipeline (look up, validate, check, run, serialise).
    - `createToolCalls` in `services/tool-calls.ts`: observation (span, `debug` log, audit).
  - The tool name is cut to 100 characters once, at the start.
  - Inside `tracer.span("mcp.tool_call", …)`, compute the result in a `try` block. JSON-serialisability is checked with `JSON.stringify(data)` inside that block.
  - The duration comes from `clock.now()` before and after.
  - The span attributes, the `debug` log and `audit.record(...)` follow, with the audit in its own `try`/`catch` that logs at `error` level.
  - Issue paths come from `v.getDotPath(issue) ?? ""`.
  - Run `bun test packages/mcp` → PASS. Run `bun run check` → PASS.
- [ ] **Step 6: Commit** `feat(mcp): session tokens and the validated, audited call dispatcher`.

---

## Task 3: Shared read tools — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create:
  - `packages/mcp/src/tools/shared-read.ts` (+ `.test.ts`)
  - `packages/mcp/src/testing/status-reader.ts`
  - `packages/mcp/src/testing/project-forge.ts`
- Modify:
  - `packages/mcp/src/ports.ts`: add `SubjectStatus`, `StatusReader`, `ProjectForge`, `ReferenceReader`, `unavailableStatusReader` and `unavailableProjectForge`
  - `packages/mcp/src/index.ts`
  - `packages/mcp/src/testing/index.ts`

**Interfaces:**
- Consumes: `ToolCalls`, `createToolRegistry`, `defineTool`, `SessionBinding` (Tasks 1–2); `ReferenceSearch` (type) and `createReferenceSearch` (tests only) from `@livespec/references/server`; `InMemoryForge` and `ManualClock` from `@livespec/contracts/fakes`.
- Produces: `createSharedReadTools`, the ports, the `unavailable*` adapters, `InMemoryStatusReader` and `fakeProjectForge`.

- [ ] **Step 1: Write failing tests in `shared-read.test.ts`.** Everything goes through `createToolCalls`, with the four tools registered.
  - **Fixtures:**
    - A test store with `referencesMigrations`. Items are seeded through the public path only (`upsertItem` is internal to `@livespec/references`): `attachProjectors(db, [createReferencesProjector([fakeItemSource("t", { "change.created": (e) => [{ op: "upsert", item }] })])])`, then `transact` records a `change.created` event for the item's project, as `tests/web/composition/wire.test.ts` › "Wired item sources feed the index" does.
    - An `InMemoryForge` with repo `{ host: "github.com", owner: "o", name: "r" }`, set up in this order:
      - create an issue and comment on it
      - set a branch head with `setBranchHead` and create a PR
      - `setChecks` on that PR with one passing check
    - Numbers come from the forge's shared counter, so tests use the returned numbers, not fixed `7` and `3`.
    - `fakeProjectForge({ p1: { forge, repo } })`.
    - Bindings for `main`, change `c1`, project `p1`.
  - **Status:**
    - "Status of the bound subject": `InMemoryStatusReader.set("c1", status)` → `ok` with deep-equal data.
    - "Status port error": `set("c1", domainError("not-found", "x"))` → `failed` with `not-found`.
  - **Items:**
    - "Read a current item" and "Read an item that changed": an item at version 3, read with reference version 2 → status `changed`, `referencedVersion` 2, `item.version` 3.
    - "Malformed reference": `{ reference: "chg:c1" }` → `failed` with `invalid-reference`.
  - **Search:**
    - "Another project's item is missing": an item only in `p2` → `read_item` gives `missing`, and `search_project` with its exact title gives `[]`.
    - "Search within the project": two `p1` items and one `p2` item matching `cache` → exactly the two `p1` ids.
    - "Out-of-range search arguments": `{query:""}`, `{query:"cache",limit:0}` and `{query:"cache",extra:1}` → each `invalid`.
  - **Forge:**
    - "Read an issue from the project's forge" → `ok` with title, body and `comments[0].body`.
    - "Read checks of a pull request" → `state: "success"` and one check.
    - "Missing forge item": PR 99 → `failed` with `not-found`.
    - Unwired forge: `unavailableProjectForge` → `failed` with `unavailable`.
  - **Listing:** all four tools are listed for each of the six non-orchestrator roles.
- [ ] **Step 2: Implement the ports, the fakes and `createSharedReadTools`.**
  - Every tool has `roles: SESSION_ROLES` and `v.strictObject` arguments:
    - `get_status: {}`
    - `read_item: { reference: v.pipe(v.string(), v.maxLength(400)) }`
    - `search_project: { query: v.pipe(v.string(), v.minLength(1), v.maxLength(200)), limit: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(50))) }`
    - `read_forge: { item: v.picklist(["issue","pull_request","checks"]), number: v.pipe(v.number(), v.integer(), v.minValue(1)) }`
  - `read_item` uses `parseReference` from `@livespec/references`, and an error is returned as is.
  - Item `updatedAt` is serialised as an ISO string.
  - Run → PASS. Run `bun run check` → PASS.
- [ ] **Step 3: Commit** `feat(mcp): shared read tools scoped to the bound project`.

---

## Task 4: Audit storage and MCP HTTP handler — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create:
  - `packages/mcp/src/server/migrations.ts` (+ `.test.ts`)
  - `packages/mcp/src/server/schema.ts`
  - `packages/mcp/src/server/sqlite-audit-log.ts` (+ `.test.ts`)
  - `packages/mcp/src/server/mcp-handler.ts` (+ `.test.ts`)
  - `packages/mcp/src/server/bearer.ts`, `call-result.ts`, `mcp-server.ts`
- Modify: `packages/mcp/src/server/index.ts`. The dependencies were declared in Task 1.

**Interfaces:**
- Consumes: `SessionTokens`, `ToolRegistry`, `ToolCalls`, `AuditLog`, `AuditRecord` (Tasks 1–2).
- Produces: `McpTables`, `mcpMigrations`, `createSqliteAuditLog`, `createMcpHandler`.

- [ ] **Step 1: Write failing tests in `migrations.test.ts`.** With `createTestStore({ modules: [mcpMigrations] })`, the table `mcp_tool_calls` exists with the listed columns, and the index `mcp_tool_calls_session_called_at` exists in `sqlite_master`. Implement → PASS.
- [ ] **Step 2: Write failing tests in `sqlite-audit-log.test.ts`.** "SQLite audit log": record one call with `errorCode` undefined → one row with `error_code` null, `called_at` equal to `calledAt.getTime()`, and the other fields as given. Implement → PASS.
- [ ] **Step 3: Write failing tests in `mcp-handler.test.ts`.**
  - **Client setup:** the SDK `Client` with `StreamableHTTPClientTransport(new URL("http://127.0.0.1/mcp"), { fetch: (url, init) => handler(new Request(url, init)), requestInit: { headers: { authorization: `Bearer ${token}` } } })`.
  - **Authentication:**
    - "Request without a valid token": no header, a never-issued token and a revoked token → each 401 with `www-authenticate: Bearer`, using raw `fetch` with a `tools/list` body. The `RecordingAuditLog` stays empty, and no log record contains the token.
    - "GET is not served": a valid bearer → 405 with `allow: POST`. `DELETE` also gives 405.
  - **Protocol:**
    - "Listing over MCP": a shaping token, then `client.connect` and `client.listTools()`. `serverVersion.name === "livespec"`, and the tool names and `inputSchema`s equal `registry.list("shaping")`.
    - "Call over MCP" (transport mapping): Task 4 does not depend on Task 3, so a local test tool `echo_items` (main, `strictObject({ query: string() })`, returning `[{ id: "c1" }]`) stands in for `search_project`.
      - `isError` is falsy, and `JSON.parse(content[0].text)` deep-equals the array.
      - A tool returning an object also yields `structuredContent`.
      - Task 5's route test covers the scenario with the real `search_project`.
    - "Refused call over MCP": a scout calls `submit_finding` → `isError: true`, with text containing `unavailable`.
  - **Review Focus:**
    - 2: `bearer <t>` and `Bearer  <t>` (two spaces) → 200. `Bearer <t> extra`, `Basic <t>` and `Bearer` alone → 401.
    - 3: posting `{not json` with a valid token → 400.
    - 5: revoke between calls → the next request gives 401.
- [ ] **Step 4: Implement `createMcpHandler`.**
  - Split by responsibility in `src/server/`:
    - `parseBearer(header: string | null): string | undefined` in `bearer.ts`
    - `toCallToolResult(result: ToolCallResult)`, the D7 mapping, in `call-result.ts`
    - `buildServer(binding, registry, calls)` in `mcp-server.ts`
    - the handler itself in `mcp-handler.ts`
  - Check the method.
  - Parse the bearer with `/^bearer +(\S+)$/i`.
  - `tokens.resolve` the token; a miss returns 401.
  - Build a new `Server({ name: "livespec", version: "1" }, { capabilities: { tools: {} } })` with handlers for `ListToolsRequestSchema` and `CallToolRequestSchema`. Use `request.params.arguments` (possibly `undefined`) and map the `ToolCallResult` as `design.md` D7 describes. The error text is `` `${outcome}: ${detail}` ``.
  - Connect a new `WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })`.
  - Return `transport.handleRequest(request)`.
  - Close the server after the response is produced, in `finally`.
  - Run `bun test packages/mcp` → PASS. Run `bun run check` → PASS.
- [ ] **Step 5: Commit** `feat(mcp): audit table, SQLite audit log and the stateless MCP HTTP handler`.

---

## Task 5: Web wiring and daemon guard — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4

**Files:**
- Modify:
  - `apps/web/src/lib/server/daemon/guard.ts`
  - `apps/web/src/lib/server/composition/tokens.ts`
  - `apps/web/src/lib/server/composition/wire.ts`
  - `apps/web/src/lib/server/composition/wire-mcp.ts` (new)
  - `apps/web/src/lib/server/composition/compose.ts`
  - `apps/web/package.json` (add `@livespec/mcp: workspace:*`)
- Create: `apps/web/src/routes/mcp/+server.ts`
- Test:
  - `tests/web/executable.test.ts`
  - `tests/web/daemon/guard.test.ts`
  - `tests/web/composition/wire.test.ts`
  - `tests/web/composition/compose.test.ts`
  - `tests/web/mcp-route.test.ts` (new)

**Interfaces:**
- Consumes: everything Produced by Tasks 1–4.
- Produces: `MCP_PATH`, the four web tokens, and the `AppAdapters` additions (Contracts).

- [ ] **Step 1: Write failing tests in `guard.test.ts`.**
  - "MCP endpoint does not need the browser token": `POST /mcp` with `Host: 127.0.0.1:<port>`, no `Origin` and no cookie reaches the handler spy, and the response has no `set-cookie`.
  - "MCP endpoint keeps the Host and Origin checks": `Origin: https://evil.example` → 403, and a wrong Host → 403.
  - Exact path: `POST /mcp/x` without a cookie → 401.
  - Implement the bypass in `guard()` right after the Host/Origin checks: `if (url.pathname === MCP_PATH) return handler(request, server)`.
  - Run `bun test tests/web/daemon` → PASS.
- [ ] **Step 2: Write failing tests in `wire.test.ts`.** Add `mcpMigrations` to `MODULES`.
  - The four new tokens resolve.
  - "Shared read tools are registered": `registry.list("verifier").map(t => t.name)` → `["get_status","read_forge","read_item","search_project"]`.
  - "Unwired status reader answers unavailable": `calls.call(mainBinding, "get_status", {})` → `failed` with `unavailable`, and `select count(*) from mcp_tool_calls` is 1.
  - "Unwired project forge answers unavailable": the same for `read_forge` with `{ item: "issue", number: 1 }`.
- [ ] **Step 3: Implement the wiring.**
  - In `tokens.ts`, add `McpTables` to `AppDatabase` and add the four tokens.
  - Keep `wireApp` short: the MCP bindings live in a helper `bindMcp(registry, a)` in `apps/web/src/lib/server/composition/wire-mcp.ts`, called from `wireApp`.
  - `bindMcp(registry: Registry, a: Pick<AppAdapters, "statusReader" | "projectForge">): Registry` in `wire-mcp.ts` holds all four bindings. `wire.ts` only calls it, after `ReferenceSearchToken` is bound. Through the resolver, it reads `ReferenceSearchToken`, `StoreToken`, `LoggerToken`, `TracerToken` and `ClockToken`. The bindings are:
    - `ToolRegistryToken`: a `singleton` that creates the registry and registers `createSharedReadTools({ status: a.statusReader ?? unavailableStatusReader, references: r.resolve(ReferenceSearchToken), projectForge: a.projectForge ?? unavailableProjectForge })`
    - `SessionTokensToken`: `singleton(() => createSessionTokens())`
    - `ToolCallsToken`: `createToolCalls` with `createSqliteAuditLog(store)`, the Logger, the Tracer and the Clock
    - `McpHandlerToken`: `createMcpHandler` from the three tokens above and the Logger
  - In `compose.ts`, add `mcpMigrations` after `docsMigrations`.
  - Run → PASS.
- [ ] **Step 4: Update the compose test.** In `compose.test.ts` "Container from AppConfig", assert that `mcp_tool_calls` exists in `<data dir>/livespec.db` and that the new tokens resolve. Run → PASS.
- [ ] **Step 5: Add the route and its test.**
  - Create `routes/mcp/+server.ts` with `POST`, `GET` and `DELETE`, typed with `RequestHandler` from `./$types`, each delegating to `locals.scope.resolve(McpHandlerToken)`.
  - Write `tests/web/mcp-route.test.ts` modelled on `tests/web/telemetry/remote-error.test.ts`. Through the app's `handle` with a wired container, issue a token via `SessionTokensToken`; `POST /mcp` `tools/list` then returns 200 with the four tools.
  - "Call over MCP" with the real tool: seed one reference item matching `cache` for the bound project, then `tools/call` `search_project` `{ query: "cache" }` → not an error, and the text content is the JSON of that result.
  - "Span per call" with the real tool: the container is wired with a recording tracer (`recordingTracer` from `@livespec/mcp/testing`), and one `mcp.tool_call` span holds `mcp.tool` `search_project`, `mcp.role` `main`, `project.id` of the binding and `mcp.outcome` `ok`.
  - Run → PASS.
- [ ] **Step 6: Gate and smoke check.**
  - Run `bun run check`, which includes `tests/web/executable.test.ts` and the compiled binary → PASS.
  - Extend `tests/web/executable.test.ts`. The compiled daemon is the only path through `guard()`.
    - An unauthenticated `POST /mcp` with a `tools/list` body → 401 **with** `WWW-Authenticate: Bearer`. The browser gate's 401 has no such header, so this proves the cookie gate was bypassed and token auth answered.
    - `POST /mcp` with `Origin: https://evil.example` → 403.
  - Issuing a real token from outside is `session-pool`'s job; the authenticated path is covered by `mcp-route.test.ts`.
- [ ] **Step 7: Commit** `feat(web): serve the livespec MCP endpoint on /mcp with the shared read tools`.

---

## Scenario → test

**mcp-server**

| Scenario | Test |
|---|---|
| Entries resolve | `tests/repo/mcp-entries.test.ts` |
| Root entry is transport-free | `tests/repo/mcp-guard.test.ts` |
| Valid tool is registered | `packages/mcp/src/services/registry.test.ts` › valid tool |
| Duplicate name is refused | `registry.test.ts` › duplicate |
| Invalid name or roles are refused | `registry.test.ts` › invalid name/roles/schema |
| Answer-like parameter is refused | `packages/mcp/src/domain/parameter-rules.test.ts` › decision; `registry.test.ts` › answer refused |
| Similar but allowed key | `parameter-rules.test.ts` › allowed keys |
| Scope parameter is refused | `parameter-rules.test.ts` › scope; `registry.test.ts` › projectId refused |
| Reference to an item is allowed | `parameter-rules.test.ts` › allowed keys |
| Orchestrator gets no token | `packages/mcp/src/domain/binding.test.ts`; `session-tokens.test.ts` |
| Empty task id is refused | `binding.test.ts` |
| Token resolves to its binding | `packages/mcp/src/services/session-tokens.test.ts` |
| Revoked and replaced tokens stop working | `session-tokens.test.ts` |
| Token of a previous run | `session-tokens.test.ts` |
| Each role sees its own tools | `registry.test.ts` › listing order |
| Token for one role cannot call another role's tool | `packages/mcp/src/services/tool-calls.test.ts` |
| Missing arguments are an empty object | `tool-calls.test.ts` |
| Invalid arguments are refused before the state check | `tool-calls.test.ts` |
| State check refuses the call | `tool-calls.test.ts` |
| Handler error result | `tool-calls.test.ts` |
| Handler throws | `tool-calls.test.ts` |
| Every call is audited | `tool-calls.test.ts` |
| Audit failure does not change the result | `tool-calls.test.ts` |
| SQLite audit log | `packages/mcp/src/server/sqlite-audit-log.test.ts` |
| Span per call | `tool-calls.test.ts` (local `echo` tool); `tests/web/mcp-route.test.ts` asserts the `mcp.tool_call` span for `search_project` with a recording tracer |
| Request without a valid token | `packages/mcp/src/server/mcp-handler.test.ts` |
| GET is not served | `mcp-handler.test.ts` |
| Listing over MCP | `mcp-handler.test.ts` |
| Call over MCP | `mcp-handler.test.ts` (mapping, local tool); `tests/web/mcp-route.test.ts` (real `search_project`) |
| Refused call over MCP | `mcp-handler.test.ts` |
| Another project's item is missing | `packages/mcp/src/tools/shared-read.test.ts` |
| Status of the bound subject | `shared-read.test.ts` |
| Status port error | `shared-read.test.ts` |
| Read a current item | `shared-read.test.ts` |
| Read an item that changed | `shared-read.test.ts` |
| Malformed reference | `shared-read.test.ts` |
| Search within the project | `shared-read.test.ts` |
| Out-of-range search arguments | `shared-read.test.ts` |
| Read an issue from the project's forge | `shared-read.test.ts` |
| Read checks of a pull request | `shared-read.test.ts` |
| Missing forge item | `shared-read.test.ts` |

**app-daemon › Access token**

| Scenario | Test |
|---|---|
| The six existing scenarios | `tests/web/daemon/guard.test.ts` (unchanged) |
| MCP endpoint does not need the browser token | `guard.test.ts`; `tests/web/executable.test.ts` |
| MCP endpoint keeps the Host and Origin checks | `guard.test.ts` |

**composition-root › Composition root**

| Scenario | Test |
|---|---|
| The existing scenarios | `tests/web/composition/compose.test.ts` and `wire.test.ts` |
| Container from AppConfig (updated) | `compose.test.ts` |
| Shared read tools are registered | `wire.test.ts` |
| Unwired status reader answers unavailable | `wire.test.ts` |
| Unwired project forge answers unavailable | `wire.test.ts` |
