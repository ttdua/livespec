## Context

`brainstorm.md` holds the intent, the agreed approach and the scope rules. This file records how they are built.

What exists today, and how it affects this change:

- **Roles and identifiers.** `@livespec/contracts` defines `SessionRole` (seven roles), branded ids (`ProjectId`, `ShapingId`, `ChangeId`, `SessionId`, `UnitId`), `Result`/`DomainError`, `Logger`, `Tracer`, `ForgePort` with `InMemoryForge`, and `McpServerSpec` (`name`, `url`, `headers`), which `session-pool` will use to hand the endpoint to agents.
- **References.** `@livespec/references/server` provides `ReferenceSearch` (`search`, `resolve`), always scoped by `ProjectId`. `@livespec/references/testing` provides `fakeItemSource`.
- **Composition.** The web app composes everything in `apps/web/src/lib/server/composition/` (`tokens.ts`, `wire.ts`, `compose.ts`). Every request gets a request scope (`event.locals.scope`). Module migrations are `ModuleMigrations` values run by `migrateToLatest`. The latest migration name is `202612090001_items_create`.
- **Daemon guard.** `apps/web/src/lib/server/daemon/guard.ts` applies Host/Origin checks, then the browser cookie. Only `/_livespec/health` is exempt from the cookie.
- **Libraries.** `valibot` `1.6.0` is already used by `@livespec/config`. A spike confirmed that `@modelcontextprotocol/sdk` `1.32.2` serves `initialize` and `tools/list` through `Server` and `WebStandardStreamableHTTPServerTransport`, in stateless JSON mode, on plain `Request`/`Response` under Bun. `bun build --compile` of the spike works. `@valibot/to-json-schema` `1.8.1` turns a `strictObject` into a draft-07 object schema with `additionalProperties: false`.

## Goals / Non-Goals

**Goals:**
- One transport-free registry and dispatcher. Both the MCP adapter and, later, the in-process orchestrator use it.
- Rules enforced in code, not by review:
  - Registration refuses decision and scope parameters.
  - A token resolves to a single binding.
  - Each role sees only its own tools.
  - Every call is validated and audited.
- Read tools that work against fakes, and composition wiring that later changes can extend without editing this package.

**Non-Goals:**
- Role-specific write tools.
- Issuing tokens from `session-pool`.
- The orchestrator's pi-durable binding.
- Real status data: `change-lifecycle` and `shaping` supply it later.
- Forge adapters: `forge-github` and `forge-gitea` supply them.
- CI log text.
- Audit retention.

## Decisions

### D1. Package `@livespec/mcp` with three entries
- **`.` (root)**: the pure domain (tool definition, registration rules, binding, call outcome) and the services (registry, dispatcher, session tokens, shared read tools). Ports are owned by this module: `StatusReader`, `ProjectForge`, `AuditLog`. The root imports no `kysely`, `bun:sqlite`, `@livespec/store` or `@modelcontextprotocol/sdk`, so registry code and tool modules stay transport-free.
- **`./server`**: `mcpMigrations`, the SQLite `AuditLog` and the MCP HTTP handler, which is the only place that imports the SDK.
- **`./testing`**: `InMemoryStatusReader`, `fakeProjectForge` and `RecordingAuditLog`.

*Why:* it follows the `@livespec/references` layout. Ports are owned by the consumer (hexagonal): `change-lifecycle` will not depend on `@livespec/mcp`, and the composition root adapts its service to `StatusReader`. *Alternative:* put `StatusReader` in `@livespec/contracts`. Rejected because it would widen the shared kernel for one consumer.

### D2. Tool definition and registration
- A tool is `defineTool({ name, description, roles, args, check?, run })`:
  - `args` is a Valibot object schema.
  - `check(ctx, args)` returns a `Result` whose refusal carries a message for the agent.
  - `run(ctx, args)` returns a `Result` with JSON-serialisable data, or a `DomainError`.
  - `ctx` carries the `SessionBinding`. Services reach the tool through the module factory that builds it (closure), never through a context bag.
- `registry.register(tool)` validates, then stores. A rule violation is a programming error raised at wiring time, so registration **throws** `ToolRegistrationError(tool, reason)` and does not return a `Result`. Registration rules:
  - Name: `^[a-z][a-z0-9_]{0,63}$`, unique.
  - `roles` is non-empty and contains only known roles.
  - The `args` JSON Schema is an object schema.
  - No decision parameter and no scope parameter (D3).
- The JSON Schema sent to agents is computed once at registration with `toJsonSchema(args, { errorMode: "ignore" })`. Valibot stays the authority on validation, and the JSON Schema is only a guide for the agent. Schemas with transforms are therefore still allowed.

### D3. Forbidden parameters are checked on the generated JSON Schema
- The check walks every property key, recursively through `properties`, `items`, `anyOf`, `oneOf`, `allOf` and `additionalProperties`.
- Each key is split into words (snake_case, kebab-case and camelCase) and lowercased.
- **Decision words**, refused when any word of the key matches: `answer`, `answers`, `approve`, `approved`, `approval`, `outcome`.
- **Scope keys**, refused when the whole key, normalised by joining the words without separators, matches: `project`, `projectid`, `repo`, `repository`, `owner`, `shapingid`, `changeid`, `sessionid`, `role`, `taskid`.
- A reference to another item of the same project, for example `request_dependency` naming another change, is passed as a reference (`ref:change/<id>@<v>`) and resolved inside the bound project.
- *Why the JSON Schema:* one walk covers every Valibot wrapper (`optional`, `pipe`, `union`, `array`). Introspecting the Valibot tree would have to track Valibot's internals.

### D4. Session binding and tokens
- `SessionBinding` is `{ sessionId, projectId, subject, role, taskId }`. `subject` is `{ kind: "shaping", id: ShapingId }` or `{ kind: "change", id: ChangeId }`, and `taskId` has 1 to 200 characters.
- `SessionTokens` provides:
  - `issue(binding)` returns `Result<string, DomainError<"invalid-binding">>`. The orchestrator role is refused, because it is in-process (D6 of the overview).
  - `resolve(token)` returns `SessionBinding | undefined`.
  - `revoke(sessionId)`.
- A token is 32 random bytes from `crypto.getRandomValues`, encoded as base64url. Only the SHA-256 of the token is kept, in an in-memory `Map`, so a lookup never compares secrets character by character. Issuing again for the same session revokes that session's previous token.
- Tokens live in memory only. A restart invalidates them, and `session-pool` issues new ones when it resumes.
- *Alternative:* persist tokens in SQLite. Rejected because sessions do not outlive the daemon process anyway.

### D5. Dispatcher: one path for every call
`calls.call(binding, name, rawArgs)` treats missing `rawArgs` as `{}`, then runs these steps in order:
1. **Look up the tool.** If it is missing or not allowed for the role, the outcome is `unavailable`, with the same message for both cases.
2. **Validate the arguments.** `v.safeParse` failing gives `invalid`, with issues `{ path, message }`.
3. **Check the state.** `check` refusing gives `refused`, with its message.
4. **Run the tool.** `run` returning an error gives `failed`, with its code and message.
5. **Handle a throw.** `run` or `check` throwing gives `error`. The agent sees the generic message "internal error"; the exception goes to the `Logger` at `error` level and to the span.

The result is a `ToolCallResult` (`ok` with data, or one of the five failure outcomes). Every call, whatever the outcome, is wrapped in the `mcp.tool_call` span (attributes `mcp.tool`, `mcp.role`, `project.id`, `mcp.outcome`), writes one `debug` log entry, and is then written to `AuditLog.record`.

### D6. Audit log
- Table `mcp_tool_calls` (migration `202612110000_mcp_create_tables`, module `mcp`) with columns:
  - `id` integer primary key autoincrement
  - `session_id`, `project_id`, `role`
  - `tool`: the requested name, truncated to 100 characters
  - `outcome`, `error_code` (nullable)
  - `duration_ms`, `called_at` (milliseconds since the epoch)
- Index on `(session_id, called_at)`.
- **No argument values and no results** are stored, because they may hold prompt or file contents (observability scrubbing rules).
- If an audit write fails, the failure is logged at `error` level and the call result is still returned. The call has already happened, and hiding its result from the agent would make it retry a write tool.
- Requests that fail authentication have no binding. They are not audited, and they are logged at `warn` level without the token.

### D7. MCP HTTP handler
`createMcpHandler({ tokens, registry, calls, logger })` returns `(request: Request) => Promise<Response>`:
- **Method.** Anything other than `POST` gets 405 with `Allow: POST`. No GET SSE stream and no session DELETE: the server is stateless.
- **Authentication.** A missing, malformed or unknown `Authorization: Bearer <token>` gets 401 with `WWW-Authenticate: Bearer` before the body is read.
- **Per request.** The handler creates a new SDK `Server` (`name: "livespec"`, capability `tools`) and a new `WebStandardStreamableHTTPServerTransport` (`sessionIdGenerator: undefined`, `enableJsonResponse: true`). It connects them and returns `transport.handleRequest(request)`.
- **`tools/list`** returns the binding role's tools: `name`, `description` and the stored JSON Schema as `inputSchema`, sorted by name.
- **`tools/call`** maps the dispatcher result:
  - `ok` becomes `content: [{ type: "text", text: JSON.stringify(data) }]`, plus `structuredContent` when the data is an object.
  - Every other outcome becomes `isError: true`, with a text message naming the outcome and its details (issues, refusal message, error code).

The agent runtime prefixes the server name, so tools appear as `mcp__livespec__<name>`.

*Why a new server per request:* it keeps no state between requests, and listing is per binding without filtering shared state. The spike showed the cost is negligible.

### D8. Route and guard
- `apps/web/src/routes/mcp/+server.ts` exports `POST`, `GET` and `DELETE`. Each handler resolves `McpHandlerToken` from `event.locals.scope` and delegates to it.
- `guard.ts` gains `MCP_PATH = "/mcp"`. After the Host/Origin checks, a request on that path goes to the handler without the cookie check.
- SvelteKit's CSRF origin check only concerns form content types, and MCP posts `application/json`.

### D9. Shared read tools
`createSharedReadTools({ status, references, projectForge })` returns four tools for all seven roles. Each one reads `projectId` only from `ctx.binding`:

| Tool | Arguments | Data |
|---|---|---|
| `get_status` | none | `StatusReader.read(binding)` → `SubjectStatus { subject { kind, id, title }, phase, status, openRequests[{ id, kind, title }], units[{ id, title, status }], allowedActions[] }` |
| `read_item` | `reference`: reference text | `parseReference` (failure gives `failed invalid-reference`), then `resolve(projectId, ref)` → `{ status, referencedVersion, item? }` |
| `search_project` | `query` (1–200 characters), `limit?` (1–50) | `search(projectId, query, { limit })` → results |
| `read_forge` | `item`: `issue`, `pull_request` or `checks`; `number` ≥ 1 | `ProjectForge.forProject(projectId)` → `{ forge, repo }`, then `getIssue`, `getPullRequest` or `getChecks` |

Errors from the forge and the ports map to `failed` with their code. A reference or number in another project is never reachable, because the project comes from the binding.

### D10. Composition
New tokens:
- `ToolRegistryToken`, `SessionTokensToken` and `ToolCallsToken`: the API later changes use.
- `McpHandlerToken`: used by the `/mcp` route.

Wiring:
- `wireApp` builds the audit log over the store, registers the shared read tools, and binds the four tokens above.
- `AppAdapters` gains `statusReader?` and `projectForge?`. When they are absent, the bound adapters answer `failed unavailable` with "not available yet". Later changes provide real adapters, and nothing in `@livespec/mcp` changes.
- `composeApp` adds `mcpMigrations`, and `AppDatabase` gains `McpTables`.

### D11. Dependencies
| Package | Version | Used in |
|---|---|---|
| `@modelcontextprotocol/sdk` | `1.32.2` | `./server` only |
| `@valibot/to-json-schema` | `1.8.1` | root |
| `valibot` | `1.6.0` | root (same version as `@livespec/config`) |

All versions are exact.

## Risks / Trade-offs

- **[Risk]** The SDK pulls express, hono and zod into the dependency tree. → Mitigation: it is imported only from `./server`, the existing `tests/web/executable.test.ts` covers `bun build --compile`, and the spike binary built (about 90 MB, in line with the 86 MB baseline in D9).
- **[Risk]** A future tool parameter needs a word on the deny list (for example, a finding's `outcome`). → Mitigation: rename the parameter. The list is the contract, and changing it is a spec change.
- **[Risk]** The scope keys miss a creative synonym (such as `targetProject`). → Mitigation: the handlers never accept a project anyway, because they read only `ctx.binding`. The key check is a second line of defence, and a review prompt for `mcp-tools-*` points to it.
- **[Trade-off]** `toJsonSchema` with `errorMode: "ignore"` may give agents a looser schema than the one Valibot enforces. → Validation still refuses bad input with precise issues, and the agent can correct itself.
- **[Trade-off]** Tokens are lost on restart. → `session-pool` re-issues them on resume, and the design already re-creates sessions after a restart.
- **[Risk]** The audit table grows without bound. → Retention is left to a later change, with an index on `(session_id, called_at)` ready for pruning.

## Migration Plan

This adds one migration (`mcp` module) and no data change. Rolling back means reverting the change; the table stays unused.

## Open Questions

- Audit retention and the UI that reads the audit log: later changes (`usage-metrics` or `ui-timelines`).
- Ordering with #90, which removes the browser token: whichever change merges second rebases the `guard.ts` edit.
- For `session-pool` (#42): the `McpServerSpec.url` handed to agents must use `http://127.0.0.1:<port>/mcp`, because the Host check is exact (until #90 also accepts `localhost`).
- Decision-word splitting of all-caps runs (`APPROVE`) lowercases the whole run, which is safe; no scenario pins acronym runs.
