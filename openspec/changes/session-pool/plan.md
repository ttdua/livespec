# Session Pool Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`session-pool`, `domain-contracts`, `inputs`, `mcp-server`, `composition-root`) and `design.md`.

**Goal:** Add `@livespec/session-pool`, the one owner of live agent sessions over ACP v1: creation through the decider list within slots, Input delivery with steering, milestone effort changes, permission policy, resume, interrupt, stop, usage and list reads, wired into the web composition root.

**Architecture:** Pure `src/domain/` (state machine, permission policy, scheduler order, milestone eligibility, mappings), a Kysely store under the `sessions` migration set, an ACP `AgentSessionPort` adapter behind an internal protocol seam with declarative agent profiles (`pi`, `default`), and a pool service that composes the existing ports (`ModelPools`, `DeciderList`, `InputQueue`/`InputDelivery`, `McpLibrary`, `SkillLibrary`, `SessionTokens`, `UsagePort`). Small additive changes land in `contracts`, `inputs` and `mcp`.

**Tech Stack:** Bun 1.4 (`bun test`, `Bun.spawn`), TypeScript, `@agentclientprotocol/sdk@2.13.0` (ACP v1 entry), Kysely 0.29.9 over `@livespec/store`, valibot 1.6.0 for decoding agent payloads.

## Global Constraints

- Bun only (`bun`, `bunx`); exact versions (`bun add -E`); code, comments, commits in English.
- Follow `coding-standards` and `ddd-standards`; TDD: failing test first.
- `src/domain/` imports only `@livespec/contracts` and relative domain modules; no `Date.now()`, `Bun.`, `process.`, `kysely`, `node:*`, `@agentclientprotocol/sdk`.
- No module reads `process.env`; the environment reaches the package only through `composeApp`'s deps.
- No resolved MCP env value, header value or session token in a log entry, span attribute or activity row.
- Config only from `AppConfig`; logs and spans only through `Logger` / `Tracer`.
- ACP protocol version 1 only; nothing outside `src/acp/` imports ACP types.
- Gate: `bun run check`.

## Review Focus

- An agent that answers `session/prompt` with an error while a held batch is sent → the turn ends `failed` once and the held Inputs stay delivered-not-read (Task 5 test `held batch failure ends the turn once`).
- An agent that sends `session/request_permission` for a path with `..` segments (`<cwd>/../x`) → denied `outside-worktree` (Task 4 test `dot-dot escapes the worktree`).
- Two milestones queued back to back on one session → each decided once, efforts applied in order, each before its own prompt (Task 6 test `two milestones in a row`).
- A wake and a stop racing on one session → the stop wins, no prompt is sent after `closed` (Task 6 test `stop during a pending wake`).
- The daemon is disposed while a launch is in `starting` → the agent process is killed and the session is failed then re-opened at next start (Task 6 test `dispose during start`).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `CreateSessionRequest` | modified | adds `readonly excludeTools?: readonly string[]; readonly preamble?: string` | yes |
| `SessionUpdate` | modified | adds `{ readonly kind: "permission"; readonly tool: string; readonly toolKind: string; readonly decision: "allowed" \| "denied"; readonly reason: PermissionReason }` | yes |
| `PermissionReason` | new | `"inside-worktree" \| "no-location" \| "outside-worktree" \| "role-read-only"` (in `@livespec/contracts`) | yes |
| `ScriptedAgentSession` | modified | `receivedPreambles(id): readonly (string \| undefined)[]` (one entry per received Input), `emit(id, u)` accepts `permission` | yes (fake) |
| `AgentSessionSubject` | modified | adds `receivedPreambles(id: SessionId): readonly (string \| undefined)[]` | yes (testing) |
| Event `session.activity` | new | payload `{ sessionId: SessionId; version: number }`, project event | yes |
| `InputStateChange` / event `input.state-changed` | modified | `InputStateChange` (`catalog.ts`) adds `"requeued"` | yes |
| `TransitionKind` and `TRANSITION_KINDS` (inputs `domain/values.ts`, `store/rows.ts`) | modified | adds `"requeued"` | yes |
| `InputDelivery` | modified | (inputs service type, imported in session-pool as `InputDeliveryService` to avoid the contracts `InputDelivery` name) `deliver(s, opts: { wake: boolean; holdAt?: InputId })`; adds `requeue(s: SessionId): Promise<Result<readonly InputId[], DomainError<"store-failed">>>` | yes |
| `InputRepository.requeue` | new | `requeue(s: SessionId, at: Date): Promise<readonly InputRef[]>` | no |
| `SessionTokens.clear` | new | `clear(): void` | yes |
| `SessionSubject` (session-pool) | new | `{ kind: "change"; id: ChangeId } \| { kind: "shaping"; id: ShapingId }` (reuse `@livespec/mcp`'s type) | yes |
| `PoolSessionState` | new | `"pending" \| "starting" \| "idle" \| "running" \| "closed" \| "failed"` | yes |
| `OpenSessionRequest` | new | `{ projectId: ProjectId; subject: SessionSubject; role: Exclude<SessionRole, "orchestrator">; cwd: string; work: Work /* @livespec/decider */; phaseKind?: PhaseKind; generation?: number /* main, shaping */; taskId: string; priority?: Priority /* change subject; default normal */; pack?: { versionId: string; phaseId: string } }` (owner decision 2026-12-13: `userModel`/`userEffort` removed; model and effort come only from the decider list) | yes |
| `Milestone` | new | `{ kind: "phase" \| "gate" \| "answer"; id: string }` | yes |
| `SessionView` | new | `{ id: SessionId; role: SessionRole; state: PoolSessionState; model: ModelRef \| null; effort: Effort \| null; createdAt: Date; endedAt: Date \| null; activityVersion: number }` | yes |
| `ActivityRow` | new | `{ seq: number; kind: "message" \| "tool-call" \| "warning" \| "permission" \| "effort"; text: string; at: Date }` | yes |
| `SessionPoolErrorCode` | new | `"invalid-role" \| "session-not-found" \| "unavailable" \| "store-failed"` | yes |
| `SessionPool` | new | `open(r: OpenSessionRequest): Async<SessionId, "invalid-role" \| "store-failed">`; `enqueue(s: SessionId, input: Omit<NewInput, "sessionId">, milestone?: Milestone): Async<Input, "invalid-input" \| "session-not-found">`; `interrupt(s): Async<void, "session-not-found" \| "unavailable">`; `close(s): Async<void, "session-not-found">`; `replace(s, generation: number): Async<SessionId, "session-not-found" \| "unavailable">`; `listSessions(q: { changeId: ChangeId } \| { shapingId: ShapingId }): Promise<readonly SessionView[]>`; `activity(s, q: { after: number; limit: number }): Promise<readonly ActivityRow[]>`; `recover(origin: string): Promise<void>`; `dispose(): Promise<void>` | yes |
| `SessionPoolDeps` | new | `{ db: Kysely<OutboxTables & SessionsTables>; repo: SessionRepository; port: AgentSessionPort; pools: ModelPools; deciders: DeciderList; projects: { settings(p: ProjectId): Promise<{ mode: ProjectMode; frontier: boolean }> }; queue: InputQueue; delivery: InputDeliveryService; mcp: McpLibrary; skills: SkillLibrary; coreSkills: CoreSkillPaths; tokens: SessionTokens; usage: UsagePort; origin: McpOrigin; profiles: { forAgent(a: WorkerAgent): AgentProfile }; clock: Clock; ids: IdGenerator; bus: EventBus; logger: Logger; tracer: Tracer; timers: PoolTimers }` | yes |
| `McpOrigin` | new | `{ get(): string \| undefined; set(origin: string): void; onSet(f: (origin: string) => void): void }` (holder; `set` once, later calls ignored) | yes |
| `CoreSkillPaths` | new | `{ pathFor(role: SessionRole): Promise<string> }` (materialises the core skill through `Materialiser.ensure`) | yes |
| `PoolTimers` | new | `{ after(ms: number, f: () => void): { cancel(): void } }` (fake: manual) | yes |
| `createSessionPool` | new | `(deps: SessionPoolDeps) => SessionPool` | yes |
| `poolMainSessions` | new | `(pool: SessionPool, open: (r: { projectId: ProjectId; changeId: ChangeId; generation: number }) => Promise<OpenSessionRequest \| undefined>) => MainSessions` (`undefined` → `unavailable`) | yes |
| `AgentProfile` | new | `{ name: "pi" \| "default"; steering: "ext" \| "hold"; sessionMeta(r: CreateSessionRequest): Record<string, unknown> \| undefined; usageSource: "pi-meta" \| "usage"; runtimeReport?: RuntimeReport }`; `profileFor(command: string): AgentProfile` by basename (domain `usageOf(source, resp)` does the mapping) | yes |
| `AcpSessionProtocol` | new | internal seam: `initialize(): Promise<AgentInfo>`; `newSession(p)`, `resumeSession(p)`, `prompt(sid, text, meta)`, `steer(sid, text, meta): Promise<"steered" \| "prompt-required">`, `setOption(sid, configId, value)`, `cancel(sid)`, `close(sid)`, `onUpdate(f)`, `onPermission(f)` | no |
| `AgentSpawner` | new | `{ spawn(a: { command: string; args: readonly string[]; cwd: string; env: Record<string,string> }): AgentProcess }` | no |
| `AgentProcess` | new | `{ stdin: WritableStream<Uint8Array>; stdout: ReadableStream<Uint8Array>; exited: Promise<number \| null>; stderrTail(): string; kill(): Promise<void> }` | no |
| `createAcpAgentSessions` | new | `(deps: { agents(id: AgentId): Promise<WorkerAgent \| undefined>; spawner: AgentSpawner; env: Readonly<Record<string,string \| undefined>>; telemetryEnv: Record<string,string>; propagator: TracePropagator /* @livespec/telemetry */; paths: PathResolver; logger: Logger }) => AgentSessionPort & { disposeAll(): Promise<void> }`; exported from `@livespec/session-pool/acp` | yes |
| `fakeAcpAgentCommand` | new | `(scenarioPath: string) => { command: string; args: string[] }` from `@livespec/session-pool/testing` | yes (testing) |
| `CreateSessionRequest.tools` usage | — | the pool always passes `[]`; the ACP adapter ignores `tools` (no allowlist is sent, design D9) | — |
| `PathResolver` | new | `{ realpathOfDeepestExisting(path: string): Promise<string> }` | no |
| `SessionRepository` | new | `setSubjectPriority(subject, priority)`, `setSubjectPaused(subject, paused)`, `insert`, `findByKey(subject, role, generation)`, `find(id)`, `setState`, `setLaunch(id, {agentId, model, effort, agentSessionId})`, `setEffort`, `listBySubject`, `listLive()`, `appendActivity(id, row)`, `activity(id, after, limit)`, `saveMilestone`, `milestoneOf(inputId)`, `pendingMilestone(sessionId)` | no |
| `sessionsMigrations` | new | `ModuleMigrations` `module: "sessions"`, migration `202612200000_sessions_create_tables` | yes |
| Tables | new | `sessions(id text pk, project_id text, subject_kind text, subject_id text, role text, generation integer null, task_id text, cwd text, work text json, phase_kind text null, pack text null json, priority text not null default 'normal', paused integer not null default 0, decision_id text null, agent_id text null, model_id text null, effort text null, agent_session_id text null, state text, warm_until text null, activity_version integer default 0, created_at text, ended_at text null, end_reason text null, unique(subject_kind, subject_id, role, generation))`; `session_milestones(input_id text pk, session_id text, kind text, milestone_id text, outcome text null, decision_id text null, decided_at text null)`; `session_activity(session_id text, seq integer, kind text, text text, at text, pk(session_id, seq))` | no |
| `SessionPoolToken`, `McpOriginToken`, `AgentSessionsToken` | new | DI tokens in `tokens.ts` | no |
| `AppAdapters.mainSessions` default | modified | absent → `poolMainSessions(pool, mainSessionRequest)`; `unavailableMainSessions` deleted | no |
| `AppAdapters.agentSessions` | new | optional `AgentSessionPort & { disposeAll(): Promise<void> }`; absent → `createAcpAgentSessions` | no |
| `DaemonDeps.onListening` | new | `(app: Scope, origin: string) => void`, called after `setOrigin`, synchronous and non-throwing (errors logged); `main.ts` passes `(app, o) => app.resolve(McpOriginToken).set(o)`; recovery runs from `McpOrigin.onSet` without being awaited | no |

---

## Task 1: Contracts — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/agent-session/port.ts`, `fake.ts`, `fake.test.ts`; `packages/contracts/src/testing/agent-session.ts`; `packages/contracts/src/events/catalog.ts` (`InputStateChange`, `session.activity`), `catalog.test.ts`; `packages/inputs/src/testing.ts` (subject `receivedPreambles`)

**Interfaces:** Produces `CreateSessionRequest`, `SessionUpdate`, `PermissionReason`, `ScriptedAgentSession.receivedPreambles`, `session.activity`, `input.state-changed` (Contracts).

- [ ] **Step 1:** In `fake.test.ts` add `test("Excluded tools and preamble are recorded")` (create with `excludeTools: ["write"]`, `preamble: "P"`; deliver `i-1`, finish, deliver `i-2`; expect `requestOf(id)?.excludeTools` `["write"]`, `receivedPreambles(id)` `["P", undefined]`) and `test("Permission update")` (`emit(id, {kind:"permission", tool:"Edit file", toolKind:"edit", decision:"denied", reason:"outside-worktree"})` reaches a subscriber).
- [ ] **Step 2:** `bun test packages/contracts/src/ports/agent-session` → FAIL.
- [ ] **Step 3:** Add the fields and union member; the fake tracks whether the first Input was received and records the preamble for it only (never after `resume`).
- [ ] **Step 4:** Add a `preamble is received with the first Input only` case to `describeAgentSessionContract`; extend `AgentSessionSubject` with `receivedPreambles`; update every subject (`fake.test.ts`, `packages/inputs/src/testing.ts`).
- [ ] **Step 5:** `catalog.test.ts`: "Catalog is closed and complete" expects 38 types incl. `session.activity`; add "Session activity event" sample; widen `input.state-changed` sample with `requeued`. FAIL → implement → PASS.
- [ ] **Step 6:** `bun run typecheck && bun test packages/contracts packages/inputs` → PASS. Commit `feat(contracts): add excluded tools, preamble, permission update and session activity event`.

---

## Task 2: Inputs hold and requeue — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/inputs/src/server/input-delivery.ts`, `deliver.ts`, `session-chain.ts` (if the chain needs a requeue op), `input-events.ts`; `packages/inputs/src/store/input-repository.ts`, `input-repository.test.ts`; `packages/inputs/src/domain/values.ts` (`TransitionKind`), `packages/inputs/src/store/rows.ts` (`TRANSITION_KINDS`)
- Create: `packages/inputs/src/server/requeue.ts`, `requeue.test.ts`
- Test: `packages/inputs/src/server/input-delivery.test.ts`, `input-events.test.ts`

**Interfaces:** Consumes `input.state-changed` with `requeued` (Task 1). Produces `InputDelivery.deliver(s, {wake, holdAt?})`, `InputDelivery.requeue(s)`, `InputRepository.requeue`.

- [ ] **Step 1:** In `input-delivery.test.ts` add the three "Delivery stops at a held Input" tests (names as the spec scenarios). FAIL.
- [ ] **Step 2:** In `deliver.ts`, cut the queued list at the index of `holdAt` (ignore when absent), then apply the existing waking rule to the remaining prefix. PASS.
- [ ] **Step 3:** `input-repository.test.ts`: `requeue` sets every `delivered` Input of the session to `queued`, appends a `requeued` transition, returns refs in position order, touches nothing else, and `history()` reads a `requeued` transition back. FAIL → implement (one `update … where session_id = ? and state = 'delivered'` plus transition inserts in the same unit) → PASS.
- [ ] **Step 4:** `requeue.test.ts`: "Unread Inputs return to the queue", "Nothing to requeue", "Requeue is part of the history", "Requeued Input is handed once more" (fresh `ScriptedAgentSession` after requeue). `input-events.test.ts`: "Requeue publishes per requeued Input". FAIL → implement `requeue` on the session chain with publish after commit → PASS.
- [ ] **Step 5:** `bun test packages/inputs` → PASS. Commit `feat(inputs): hold delivery at an Input and requeue after an agent restart`.

---

## Task 3: Session tokens clear — implements 3

**Covers:** 3.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/mcp/src/services/session-tokens.ts`, `session-tokens.test.ts`

**Interfaces:** Produces `SessionTokens.clear`.

- [ ] **Step 1:** Test "Clear invalidates every token". FAIL.
- [ ] **Step 2:** Implement `clear()` (empty both maps). PASS. Commit `feat(mcp): clear every session token`.

---

## Task 4: Package scaffold, domain and store — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/session-pool/package.json` (`@livespec/session-pool`, license `SEE LICENSE IN LICENSE.md`, exports `.`, `./server`, `./acp`, `./fakes`, `./testing`; deps `@livespec/contracts`, `@livespec/store`, `@livespec/inputs`, `@livespec/model-pools`, `@livespec/decider`, `@livespec/decider-system-one`, `@livespec/mcp`, `@livespec/mcp-library`, `@livespec/skills`, `@livespec/prompts`, `@livespec/telemetry` as `workspace:*`; `@agentclientprotocol/sdk` `2.13.0`, `kysely` `0.29.9`, `valibot` `1.6.0`)
- Create: `src/index.ts`, `src/domain/{values,session,permission,schedule,milestone,usage-map,stop-reason,activity}.ts` + `.test.ts` each; `src/store/{schema,migrations,session-repository,index}.ts` + tests; `src/fakes/{index,session-repository}.ts`; `src/testing/{index,repository-contract}.ts`; `src/server/index.ts` and `src/acp/index.ts` (stubs; Task 5 owns `src/acp/index.ts`, Task 6 owns `src/server/index.ts`, so the two parallel tasks never edit one file); `src/testing/fake-agent.ts` (path helper `fakeAcpAgentCommand`, filled by Task 5)
- Create: `tests/repo/session-pool-entries.test.ts`, `tests/repo/session-pool-guard.test.ts` (copy of `mcp-library-guard.test.ts` with `SRC = "packages/session-pool/src/"`, root forbidden `kysely`, `node:fs`, `@agentclientprotocol/sdk`, `./server`)
- Modify: root `package.json`, `apps/web/package.json`, `bun.lock`

**Interfaces:** Produces `PoolSessionState`, `SessionSubject`, `Milestone`, `ActivityRow`, `SessionRepository`, `sessionsMigrations`, `SessionsTables`, and pure functions:
- `decidePermission(i: { role: SessionRole; cwd: string; toolKind: string; locations: readonly string[] /* already resolved */ }): { decision: "allowed" \| "denied"; reason: PermissionReason }`
- `nextToServe(w: readonly Waiting[], now: Date): Waiting \| undefined` with `Waiting = { kind: "wake"; sessionId; requestedAt; warmUntil?: Date } \| { kind: "launch"; sessionId; requestedAt; order: { subject: "change"; priority: Priority; startedAt: Date; changeId } \| { subject: "shaping" } }`
- `milestoneEligible(s: { role: SessionRole; breaksCache: boolean }): boolean`
- `usageOf(source: "pi-meta" \| "usage", resp: unknown): TokenUsage`; `profileFor(command: string): AgentProfile` (`src/domain/profiles.ts`, data only); `turnReason(stop: string): { reason: "completed" \| "interrupted" \| "failed"; warning?: string }`
- `appendActivity(last: ActivityRow \| undefined, u: SessionUpdate, turn: number): { replace?: ActivityRow; add?: ActivityRow }`
- `transition(state: PoolSessionState, ev: SessionEvent): PoolSessionState \| "invalid"`; `isLive(state)`.

- [ ] **Step 1:** Scaffold package and repo tests (entries test covers `.`, `./server`, `./acp`, `./fakes`, `./testing`; guard forbids `kysely`, `node:fs`, `@agentclientprotocol/sdk`, `./server` and `./acp` from the root and the domain); `bun install`; `bun test tests/repo/session-pool-*` → PASS.
- [ ] **Step 2:** `permission.test.ts` (inputs are already-resolved cwd and locations): every "Permission policy" scenario as a pure case (paths given already resolved), plus `dot-dot escapes the worktree` (resolved `/w/../x` → normalised `/x`), `read kind without location is denied`. FAIL → implement → PASS.
- [ ] **Step 3:** `schedule.test.ts`: "Wake goes before a launch", "Warm cache goes first" (warm horizon 30 min), launches by priority, start time, id, Shaping after changes oldest first. FAIL → implement → PASS.
- [ ] **Step 4:** `session.test.ts` (state machine, live states), `milestone.test.ts`, `usage-map.test.ts` ("pi usage is read from its metadata" mapping; missing fields 0), `stop-reason.test.ts` (`max_tokens` → completed + warning), `activity.test.ts` (consecutive messages merge, new turn starts a row). FAIL → implement → PASS.
- [ ] **Step 5:** Migration and repository: `migrations.test.ts`, repository contract suite in `src/testing/repository-contract.ts` run against SQLite (`createTestStore`) and in-memory ("Repositories agree"); covers idempotent `findByKey`, activity paging ("Activity pages by sequence"), milestones. FAIL → implement → PASS.
- [ ] **Step 6:** `bun run typecheck && bun run lint && bun test packages/session-pool tests/repo` → PASS. Commit `feat(session-pool): add domain, store and fakes`.

---

## Task 5: ACP adapter with the pi profile — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5, 5.6
**Difficulty:** Very Hard
**Blocked by:** Task 1, Task 4

**Files:**
- Create: `packages/session-pool/src/testing/fake-acp-agent.ts` (run as a script; `fakeAcpAgentCommand` in `src/testing/fake-agent.ts` returns its command) (scenario JSON: `agentInfo.name`, `capabilities` incl. `steering`, `loadSession`, `resume`, `mcpHttp`; `configOptions`; `turns` scripted per prompt (updates, permission requests, usage in `usage` or `_meta.piAcp.usage`, stop reason, delay until steer); `replay` on load; `exitDuring`; writes every received request to a `record` JSONL file)
- Create: `src/acp/{protocol.ts,v1/connection.ts,v1/decode.ts,process.ts,env.ts,session-runtime.ts,turns.ts,permissions.ts,adapter.ts,index.ts}` with tests `src/acp/{v1/connection,turns,permissions,adapter}.test.ts`
- Modify: `src/acp/index.ts` (export `createAcpAgentSessions`, `nodePathResolver`, `bunSpawner`), `src/testing/fake-agent.ts`
- Note: `process.ts` reuses the probe's process-group kill and stderr tail approach (`packages/model-pools/src/adapters/acp-probe/process.ts`); the probe's helpers are private and tied to a temp dir, so they are re-implemented here (~60 lines, recorded debt: extract into a shared ACP process helper with #158)

**Interfaces:** Consumes `CreateSessionRequest`, `SessionUpdate`, `PermissionReason` (Task 1), `decidePermission`, `usageOf`, `turnReason` (Task 4). Produces `createAcpAgentSessions`, `AgentProfile`, `AcpSessionProtocol`, `AgentSpawner`, `PathResolver`.

- [ ] **Step 0 (spike):** `v1/connection.test.ts` `extension request reaches the agent`: through the SDK client's untyped overload `agent.request<Res, Params>("_session/steering", params)` (`dist/v1/bindings.d.ts:94`), the fake agent records the request and its answer `{ outcome: "prompt-required" }` is decoded. Also handlers for `session/update` and `session/request_permission` via `client().onRequest`/`onNotification`; the fake agent receives the extension through `agent().onRequest("_session/steering", …)` (untyped method name, as the probe's client uses `onRequest("*", …)`), and a JSON-RPC error answer (`-32003` from pi-acp, `-32601` method not found) is decoded as `RequestError` with its code, which the adapter treats as "steering unavailable" and falls back to hold mode for that session. If any is missing in 2.13.0, stop and report.
- [ ] **Step 1:** Write the fake ACP agent (ACP v1 over stdio with the SDK `agent()` side, as `packages/model-pools/test/fixtures/fake-acp-agent.ts` does) and a smoke test that it answers `initialize`.
- [ ] **Step 2:** `adapter.test.ts`: "Client advertises nothing interactive", "Daemon variables do not reach the agent" (env `{PATH, LIVESPEC_TELEMETRY_DSN}`, telemetry env `{PI_ACP_SENTRY_DSN}`), "pi session metadata", "Model and effort are selected by category", "Unknown model fails creation", "Agent without HTTP support". FAIL.
- [ ] **Step 3:** Implement `process.ts` (spawn in own process group, kill group on dispose), `env.ts` (drop `LIVESPEC_*`, add telemetry), `v1/connection.ts` (SDK `client()`, `ndJsonStream`, `PROTOCOL_VERSION`, `clientCapabilities: {}`, decode with valibot), profile from `profileFor(agent.command)` (Task 4) with an `initialize` name check, create in `adapter.ts` (cwd realpath'd once). PASS. Commit `feat(session-pool): create ACP sessions`.
- [ ] **Step 4:** `turns.test.ts`: "Steering agent takes the Input at its next step", "Agent without steering gets the Input at the turn boundary", "Prompt continues the daemon trace", "Telemetry off sends no trace keys", preamble on first prompt only, `held batch failure ends the turn once`, "Held Input survives an interrupt", "Agent process dies". FAIL → implement `turns.ts` (per-session inbox, one prompt in flight, `_session/steering` when `profile.steering === "ext"` and `agentMeta.steering.supported`, `prompt-required` fallback, summed usage) → PASS. Commit.
- [ ] **Step 5:** `permissions.test.ts`: allowed and denied answers choose `allow_once` / `reject_once` / `cancelled`, never `allow_always`, emit `permission` updates without arguments; "New file inside the worktree" with a real temp dir and symlink to `/etc`, and `symlinked cwd` (session cwd given through a symlink, e.g. macOS `/var`, still allows files inside). FAIL → implement → PASS. Commit.
- [ ] **Step 6:** Resume: "Load replay is not reported", `resume` preferred over `load`, neither → `unavailable`, no preamble on resume. FAIL → implement → PASS. Commit.
- [ ] **Step 7:** "Adapter passes the port contract": `describeAgentSessionContract("acp adapter", …)` with the fake agent. PASS.
- [ ] **Step 8:** `bun test packages/session-pool` → PASS. Commit `feat(session-pool): add the ACP v1 agent session adapter with the pi profile`.

---

## Task 6: Pool service — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7
**Difficulty:** Very Hard
**Blocked by:** Task 2, Task 3, Task 4

**Files:**
- Create: `packages/session-pool/src/server/{deps,pool,live-sessions,origin,open,launch,assemble,scheduler,inputs,milestones,updates,lifecycle,main-sessions,recovery,reads,traced,timers}.ts` (`pool.ts` is only a facade composing the units; `live-sessions.ts` alone owns the in-memory map of watched sessions and their unsubscribe functions) with a `.test.ts` each; `src/testing/testbed.ts` (store with every needed migration set, `ScriptedAgentSession`, model pools with in-memory repo, `createDeciderList` over the in-memory store and scripted transport, MCP library and skill library fakes, `createSessionTokens`, `InMemoryUsage`, `ManualClock`, manual `Timers`, recording logger and tracer)
- Modify: `src/server/index.ts`, `src/testing/index.ts`

**Interfaces:** Consumes `InputDelivery.deliver/requeue` (Task 2), `SessionTokens.clear` (Task 3), domain, `profileFor` and repository (Task 4); `AgentSessionPort` through the scripted fake only (recovery tests reuse the same fake instance after `dispose`, and a fresh instance for the restart case). Produces `SessionPool`, `SessionPoolDeps`, `McpOrigin`, `createSessionPool`, `poolMainSessions`, `CoreSkillPaths`, `PoolTimers`.

- [ ] **Step 1:** `open.test.ts`: "Open is idempotent per generation", "Orchestrator is refused"; `origin.test.ts` (set once). FAIL → implement → PASS. Commit.
- [ ] **Step 2:** `launch.test.ts`: "Decider picks the model", "User model skips the decider", "Every decider fails", "No candidate keeps the session pending", "Effort is clamped and the user's effort wins". `assemble.test.ts`: "Livespec server is added with a token", "Skipped server is a warning", "Runtime tools are reported before planning", "Flag and inline skills", "Reviewer cannot write", "Secret variable is not logged" (logger level `debug`), "Launch waits for the origin", "Created and failed sessions publish events", effort without a matching value warns (adapter-level, see Task 5). FAIL → implement `launch.ts` (decision) and `assemble.ts` (runtime report from the profile, plan, skills, core skill, preamble, token, livespec server, excluded tools) as separate units → PASS. Commit.
- [ ] **Step 3:** `scheduler.test.ts`: "Wake goes before a launch", "User Input uses the reserved slot", "Warm cache goes first" through the real `SlotLedger`. FAIL → implement → PASS. Commit.
- [ ] **Step 4:** `inputs.test.ts` / `milestones.test.ts`: "Input reaches a running session at its next step" (scripted fake: `steered`), "Milestone waits for the turn boundary", "Flagged model is never changed", "Chat message never asks", "Same effort sends nothing", "Cache loss is measured", `two milestones in a row`. FAIL → implement → PASS. Commit.
- [ ] **Step 5:** `updates.test.ts`: "Turn records usage", "Agent exits", "Activity events are coalesced" (manual timers, 250 ms). FAIL → implement → PASS. Commit.
- [ ] **Step 6:** `lifecycle.test.ts` / `main-sessions.test.ts`: "Interrupt stops subagents", "Stopped session refuses Inputs", `stop during a pending wake`, "Replace moves unread Inputs", "Stopping a pending session", interrupt of an idle session does nothing. FAIL → implement → PASS. Commit.
- [ ] **Step 7:** `recovery.test.ts`: "Restart delivers unread Inputs once" (second pool on the same store, fresh fake), "Failed resume keeps Inputs", pending and starting sessions, `dispose during start`. FAIL → implement → PASS. Commit.
- [ ] **Step 8:** `reads.test.ts`: "List does not touch the agent", "Activity pages by sequence"; `traced.test.ts`: "Failed launch is traced". FAIL → implement → PASS.
- [ ] **Step 9:** `bun test packages/session-pool` → PASS. Commit `feat(session-pool): add the session pool service`.

---

## Task 7: Composition and end-to-end proof — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Hard
**Blocked by:** Task 5, Task 6

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-sessions.ts`, `main-session-request.ts` (+ test); `tests/web/composition/sessions.test.ts`; `tests/web/session-pool-acceptance.test.ts`
- Modify: `apps/web/src/lib/server/composition/{compose.ts,wire.ts,wire-mcp.ts,tokens.ts,changes-adapters.ts}`; `apps/web/src/lib/server/daemon/daemon.ts`; `apps/web/src/main.ts`; `apps/web/src/hooks.server.ts` (dev server only; covered by the dev journey, no unit test); `tests/web/composition/compose.test.ts`, `wire.test.ts`; `tests/web/mcp-route.test.ts`

**Interfaces:** Consumes everything above. Produces `SessionPoolToken`, `McpOriginToken`, `AgentSessionsToken`, `AppAdapters.agentSessions`, `DaemonDeps.onListening`.

- [ ] **Step 1:** `compose.test.ts`: extend "Container from AppConfig" (`sessions` migrations, `SessionPoolToken` resolves) and add "Data directory from before the sessions migrations". FAIL.
- [ ] **Step 2:** `wire-sessions.ts`: bind the repository, `createAcpAgentSessions` (unless `AppAdapters.agentSessions`), the pool, `poolMainSessions` as the default when `AppAdapters.mainSessions` is absent (`unavailableMainSessions` is deleted), `SessionTokensToken` dispose calling `clear()`, `McpOriginToken` holder (`McpOrigin`) whose `onSet` runs `pool.recover(origin)` once without awaiting (errors logged); `mainSessionRequest` in `wire-sessions.ts` reads the change (changes service) and project (project service), opens the change worktree with `RepoWorkspace.openChange({repo, change: name}, {from: integrationBranch})` and returns `{role: "main", cwd, work: {kind: "main", phase, areas: [], ui: false}, taskId: "change:<id>", subject, generation}`; append `sessionsMigrations` after `changes`; add `SessionsTables` to `AppDatabase`. PASS.
- [ ] **Step 2b:** `main-session-request.test.ts`: change not found, project not found and an `openChange` error each give `undefined` (→ `MainSessions.open` answers `unavailable`, so `change-lifecycle` keeps `main-session-missing` and `ensureMainSession` retries); success gives the request with the worktree path. FAIL → implement → PASS.
- [ ] **Step 3:** `sessions.test.ts`: "Started change gets a main session", "Recovery waits for the origin", "Disposal keeps sessions resumable". FAIL → implement disposal order (pool `dispose` before the store; adapter `disposeAll`) → PASS.
- [ ] **Step 4:** `daemon.ts`: call `deps.onListening(app, origin)` after `setOrigin` (synchronous, wrapped so a throw is logged and startup continues); `main.ts` passes `(app, o) => app.resolve(McpOriginToken).set(o)`; `hooks.server.ts` sets the origin from the first request's URL on the dev server. Daemon test `onListening receives the origin after listen, and a throwing callback does not stop startup`.
- [ ] **Step 5:** `mcp-route.test.ts`: "Token is refused after close" (session opened through the pool with the scripted adapter, closed, old bearer → 401 with `WWW-Authenticate: Bearer`).
- [ ] **Step 6:** `session-pool-acceptance.test.ts` with the real ACP adapter and the fake ACP agent: an Input reaches a running session at its next step; a restart (dispose container, compose again on the same data dir, set origin) resumes and delivers unread Inputs once; an effort change is never sent to a flagged model.
- [ ] **Step 7:** `bun run check` → PASS. Commit `feat(web): wire the session pool and recover sessions after start`.

---

## Scenario → test

**session-pool**
- Adapter passes the port contract → `packages/session-pool/src/acp/contract.test.ts`
- Repositories agree → `packages/session-pool/src/store/session-repository.test.ts`, `packages/session-pool/src/fakes/session-repository.test.ts`
- Client advertises nothing interactive → `packages/session-pool/src/acp/adapter.test.ts`
- Daemon variables do not reach the agent → `packages/session-pool/src/acp/adapter.test.ts`
- pi session metadata → `packages/session-pool/src/domain/profiles.test.ts`, `packages/session-pool/src/acp/adapter.test.ts`
- Model and effort are selected by category → `packages/session-pool/src/acp/adapter.test.ts`
- Unknown model fails creation → `packages/session-pool/src/acp/adapter.test.ts`
- Agent without HTTP support → `packages/session-pool/src/acp/adapter.test.ts`
- Steering agent takes the Input at its next step → `packages/session-pool/src/acp/turns.test.ts`
- Agent without steering gets the Input at the turn boundary → `packages/session-pool/src/acp/turns.test.ts`
- Prompt continues the daemon trace → `packages/session-pool/src/acp/turns.test.ts`
- Telemetry off sends no trace keys → `packages/session-pool/src/acp/turns.test.ts`
- Write inside the worktree → `packages/session-pool/src/acp/permissions.test.ts`
- Write outside the worktree → `packages/session-pool/src/acp/permissions.test.ts`
- Read-only role cannot edit → `packages/session-pool/src/acp/permissions.test.ts`
- New file inside the worktree → `packages/session-pool/src/acp/permissions.test.ts`
- First failing reason wins → `packages/session-pool/src/acp/permissions.test.ts`
- Request without a location → `packages/session-pool/src/acp/permissions.test.ts`
- pi usage is read from its metadata → `packages/session-pool/src/domain/usage-map.test.ts`, `packages/session-pool/src/acp/turns.test.ts`
- Agent process dies → `packages/session-pool/src/acp/turns.test.ts`
- Load replay is not reported → `packages/session-pool/src/acp/resume.test.ts`
- Open is idempotent per generation → `packages/session-pool/src/server/open.test.ts`
- Orchestrator is refused → `packages/session-pool/src/server/open.test.ts`
- Decider picks the model → `packages/session-pool/src/server/launch.test.ts`
- Decision is linked to the session → `packages/session-pool/src/server/launch.test.ts`
- Every decider fails → `packages/session-pool/src/server/launch.test.ts`
- No candidate keeps the session pending → `packages/session-pool/src/server/launch.test.ts`
- Effort is clamped → `packages/session-pool/src/server/launch.test.ts`
- Livespec server is added with a token → `packages/session-pool/src/server/assemble.test.ts`
- Launch waits for the origin → `packages/session-pool/src/server/launch.test.ts`
- Skipped server is a warning → `packages/session-pool/src/server/assemble.test.ts`
- Runtime tools are reported before planning → `packages/session-pool/src/server/assemble.test.ts`
- Flag and inline skills → `packages/session-pool/src/server/assemble.test.ts`
- Reviewer cannot write → `packages/session-pool/src/server/assemble.test.ts`
- Secret variable is not logged → `packages/session-pool/src/server/assemble.test.ts`
- Wake goes before a launch → `packages/session-pool/src/server/scheduler.test.ts`, `packages/session-pool/src/domain/schedule.test.ts`
- User Input uses the reserved slot → `packages/session-pool/src/server/scheduler.test.ts`
- Warm cache goes first → `packages/session-pool/src/server/scheduler.test.ts`, `packages/session-pool/src/domain/schedule.test.ts`
- Running change goes before a new change → `packages/session-pool/src/server/slot-order.test.ts`, `packages/session-pool/src/domain/schedule.test.ts`
- Priority orders a tier → `packages/session-pool/src/server/slot-order.test.ts`, `packages/session-pool/src/domain/schedule.test.ts`
- Paused change waits → `packages/session-pool/src/server/slot-order.test.ts`, `packages/session-pool/src/domain/schedule.test.ts`
- Priority change reaches waiting sessions → `packages/session-pool/src/server/slot-order.test.ts`
- Input reaches a running session at its next step → `packages/session-pool/src/server/inputs.test.ts`, `tests/web/session-pool-acceptance.test.ts`
- Milestone waits for the turn boundary → `packages/session-pool/src/server/milestones.test.ts`
- Flagged model is never changed → `packages/session-pool/src/server/milestones.test.ts`, `tests/web/session-pool-acceptance.test.ts`
- Chat message never asks → `packages/session-pool/src/server/milestones.test.ts`
- Same effort sends nothing → `packages/session-pool/src/server/milestones.test.ts`
- Cache loss is measured → `packages/session-pool/src/server/milestones.test.ts`
- Turn records usage → `packages/session-pool/src/server/updates.test.ts`
- Created and failed sessions publish events → `packages/session-pool/src/server/launch.test.ts`
- Agent exits → `packages/session-pool/src/server/updates.test.ts`
- Interrupt stops subagents → `packages/session-pool/src/server/lifecycle.test.ts`
- Token is refused after close → `packages/session-pool/src/server/lifecycle.test.ts`, `tests/web/mcp-route.test.ts`
- Held Input survives an interrupt → `packages/session-pool/src/acp/turns.test.ts`
- Stopping a pending session → `packages/session-pool/src/server/lifecycle.test.ts`
- Stopped session refuses Inputs → `packages/session-pool/src/server/lifecycle.test.ts`
- Replace moves unread Inputs → `packages/session-pool/src/server/lifecycle.test.ts`
- Pending session keeps its pack after a restart → `packages/session-pool/src/server/recovery.test.ts`
- Restart delivers unread Inputs once → `packages/session-pool/src/server/recovery.test.ts`, `tests/web/session-pool-acceptance.test.ts`
- Failed resume keeps Inputs → `packages/session-pool/src/server/recovery.test.ts`
- List does not touch the agent → `packages/session-pool/src/server/reads.test.ts`
- Activity pages by sequence → `packages/session-pool/src/server/reads.test.ts`
- Activity events are coalesced → `packages/session-pool/src/server/updates.test.ts`
- Failed launch is traced → `packages/session-pool/src/server/traced.test.ts`

**domain-contracts**
- Session with stdio and HTTP MCP servers → `packages/contracts/src/ports/agent-session/fake.test.ts`
- Excluded tools and preamble are recorded → `packages/contracts/src/ports/agent-session/fake.test.ts`
- Interrupt ends the turn → `packages/contracts/src/testing/agent-session.ts` (via `packages/contracts/src/ports/agent-session/fake.test.ts` and `packages/session-pool/src/acp/contract.test.ts`)
- Resume keeps the agent session → `packages/contracts/src/testing/agent-session.ts` (via `packages/contracts/src/ports/agent-session/fake.test.ts` and `packages/session-pool/src/acp/contract.test.ts`)
- Unknown session is not found → `packages/contracts/src/testing/agent-session.ts` (via `packages/contracts/src/ports/agent-session/fake.test.ts` and `packages/session-pool/src/acp/contract.test.ts`)
- Close ends the session → `packages/contracts/src/testing/agent-session.ts` (via `packages/contracts/src/ports/agent-session/fake.test.ts` and `packages/session-pool/src/acp/contract.test.ts`)
- Effort can be set on an open session → `packages/contracts/src/testing/agent-session.ts` (via `packages/contracts/src/ports/agent-session/fake.test.ts` and `packages/session-pool/src/acp/contract.test.ts`)
- Turn end carries usage → `packages/contracts/src/testing/agent-session.ts` (via `packages/contracts/src/ports/agent-session/fake.test.ts` and `packages/session-pool/src/acp/contract.test.ts`)
- Permission update → `packages/contracts/src/ports/agent-session/fake.test.ts`
- Catalog is closed and complete → `packages/contracts/src/events/catalog.test.ts` (lists the 38 types)
- Payloads carry their subjects → `packages/contracts/src/events/catalog.test.ts` (session activity and requeued input payloads carry their fields)
- Session activity event → `packages/contracts/src/events/catalog.test.ts`
- Handlers switch exhaustively → `packages/contracts/src/events/catalog.test.ts` (switch handles listed types)
- Workflow outcome events → `packages/contracts/src/events/catalog.test.ts` (workflow outcome events)
- Input and routing events → `packages/contracts/src/events/catalog.test.ts`
- Change lifecycle events → `packages/contracts/src/events/catalog.test.ts`
- Docs live signals → `packages/contracts/src/events/catalog.test.ts`

**inputs**
- Running session stops before the held Input → `packages/inputs/src/server/input-delivery.test.ts`
- Held Input first hands nothing → `packages/inputs/src/server/input-delivery.test.ts`
- Unknown held Input is ignored → `packages/inputs/src/server/input-delivery.test.ts`
- Unread Inputs return to the queue → `packages/inputs/src/server/requeue.test.ts`
- Nothing to requeue → `packages/inputs/src/server/requeue.test.ts`
- Transitions form the history → `packages/inputs/src/server/input-delivery.test.ts`
- Requeue is part of the history → `packages/inputs/src/server/requeue.test.ts`
- Repeated delivery hands nothing new → `packages/inputs/src/server/input-delivery.test.ts`
- Concurrent deliveries do not duplicate → `packages/inputs/src/server/input-delivery.test.ts`
- Crash between send and record → `packages/inputs/src/server/input-delivery.test.ts`
- Port failure stops the batch → `packages/inputs/src/server/input-delivery.test.ts`
- Requeued Input is handed once more → `packages/inputs/src/server/requeue.test.ts`
- Lifecycle publishes one event per transition → `packages/inputs/src/server/input-events.test.ts`
- Transfer publishes per moved Input → `packages/inputs/src/server/input-events.test.ts`
- Requeue publishes per requeued Input → `packages/inputs/src/server/input-events.test.ts`
- Refused or repeated changes publish nothing → `packages/inputs/src/server/input-events.test.ts`
- Events follow commit → `packages/inputs/src/server/input-events.test.ts`

**mcp-server**
- Token resolves to its binding → `packages/mcp/src/services/session-tokens.test.ts`
- Revoked and replaced tokens stop working → `packages/mcp/src/services/session-tokens.test.ts`
- Token of a previous run → `packages/mcp/src/services/session-tokens.test.ts` (token of a previous run resolves to nothing)
- Clear invalidates every token → `packages/mcp/src/services/session-tokens.test.ts`

**composition-root**
- Container from AppConfig → `tests/web/composition/compose.test.ts`
- Default attention source reports nothing → `tests/web/composition/compose.test.ts`
- App settings default from the home directory → `tests/web/composition/compose.test.ts`
- Settings reach the adapters → `tests/web/composition/compose.test.ts`
- Store is closed last → `tests/web/composition/wire.test.ts`
- Container from fakes → `tests/web/composition/wire.test.ts`
- Wired item sources feed the index → `tests/web/composition/wire.test.ts`
- Input queue from fakes → `tests/web/composition/wire.test.ts`
- Tea config path reaches the forge services → `tests/web/composition/compose.test.ts`
- No DSN binds the no-op tracer → `tests/web/composition/compose.test.ts`
- DSN binds the Sentry adapters → `tests/web/composition/compose.test.ts`
- Durable docs service uses the app store → `tests/web/composition/compose.test.ts`
- Model pools service uses the app store and limits → `tests/web/composition/compose.test.ts`
- Data directory from before the mcp migrations → `tests/web/composition/compose.test.ts`
- Data directory from before the dialogs migrations → `tests/web/composition/compose.test.ts`
- Data directory from before the mcplibrary migrations → `tests/web/composition/compose.test.ts`
- Shared read tools are registered → `tests/web/composition/wire.test.ts`
- Unwired status reader answers unavailable → `tests/web/composition/wire.test.ts`
- Unwired project forge answers unavailable → `tests/web/composition/wire.test.ts`
- Usage from fakes → `tests/web/composition/wire.test.ts`
- Retention sweep stops on dispose → `tests/web/composition/wire.test.ts`
- Skill library service uses the app store and data dir → `tests/web/composition/compose.test.ts`
- MCP library service reads variables from the process environment → `tests/web/composition/compose.test.ts`
- Bundled pack is installed and resolvable → `tests/web/composition/wire.test.ts` (workflow packs: bundled pack, guard and pack skills)
- Pack switch guard is wired → `tests/web/composition/compose.test.ts`
- Data directory from before the packs migrations → `tests/web/composition/compose.test.ts`
- Started change holds the project's pack → `tests/web/composition/wire.test.ts`
- Data directory from before the changes migrations → `tests/web/composition/compose.test.ts`
- Data directory from before the sessions migrations → `tests/web/composition/compose.test.ts`
- Started change gets a main session → `tests/web/composition/sessions.test.ts`
- Recovery waits for the origin → `tests/web/composition/sessions.test.ts`
- Disposal keeps sessions resumable → `tests/web/composition/sessions.test.ts`

## Revision 2026-12-13 (owner decisions during apply)

- No user model/effort override: `OpenSessionRequest.userModel`/`userEffort` removed; spec "Session decision" updated.
- Decision linkage: `sessions.decision_id`, `session_milestones.decision_id`; `sessions.pack` persisted so a pending session keeps its skills across a restart.
- Slot order: finish work in progress first (tiers 1-3, then priority, subject start, warm, request time, id); paused changes hold their launches; priority and pause kept on the session rows from `change.priority-changed` / `change.paused` / `change.resumed`. `domain/schedule.ts` `Waiting`/`LaunchOrder` reshaped (internal). Task 7 subscribes the pool to those events and passes the change priority on `open`.
