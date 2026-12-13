## 1. Contracts: agent session port, fake, catalog

Blocked by: none

- [x] 1.1 Add optional `excludeTools` and `preamble` to `CreateSessionRequest` and the `permission` member to `SessionUpdate` in `packages/contracts/src/ports/agent-session/port.ts`; `ScriptedAgentSession` (`fake.ts`) records them, reports the preamble with the first received Input only, and can emit a permission update (scenarios "Excluded tools and preamble are recorded", "Permission update")
- [x] 1.2 Extend `describeAgentSessionContract` (`packages/contracts/src/testing/agent-session.ts`) with the preamble scenario, so every adapter runs it
- [x] 1.3 Add `session.activity {sessionId, version}` to `packages/contracts/src/events/catalog.ts` (project event), widen `input.state-changed.state` with `requeued`, update `catalog.test.ts` (38 types, sample scenario)

## 2. Inputs: hold and requeue

Blocked by: 1

- [x] 2.1 `InputDelivery.deliver(s, {wake, holdAt?})` stops before the held Input (`packages/inputs/src/server/deliver.ts`, `input-delivery.ts`), with tests for the three "Delivery stops at a held Input" scenarios
- [x] 2.2 `InputDelivery.requeue(s)`: repository `requeue(session, at)` returning moved refs (`packages/inputs/src/store/input-repository.ts`), transition kind `requeued` (`domain/values.ts`, `store/rows.ts`), serialised in `session-chain.ts`, `input.state-changed` per Input after commit; tests for "Requeue after an agent restart", "Requeue is part of the history", "Requeued Input is handed once more", "Requeue publishes per requeued Input"

## 3. MCP session tokens clear

Blocked by: none

- [x] 3.1 `SessionTokens.clear()` in `packages/mcp/src/services/session-tokens.ts` with test "Clear invalidates every token"

## 4. Session pool package scaffold, domain and store

Blocked by: 1

- [x] 4.1 Create `packages/session-pool` (`@livespec/session-pool`, entries `.`, `./server`, `./acp`, `./fakes`, `./testing`; deps pinned exactly), add it to `apps/web` dependencies, add `tests/repo/session-pool-entries.test.ts` and `tests/repo/session-pool-guard.test.ts` (domain imports neither Kysely nor the ACP SDK)
- [x] 4.2 Domain: session record and state machine (`pending`, `starting`, `idle`, `running`, `closed`, `failed`; live states), subject, generation
- [x] 4.3 Domain: permission policy (ordered reasons, deepest existing parent resolution behind a `PathResolver` port, role kinds) with every "Permission policy" scenario
- [x] 4.4 Domain: scheduler ordering (wakes before launches, warm first with the 30-minute horizon, change slot order then Shaping), milestone eligibility, usage mapping (`usage` / `_meta.piAcp.usage`), stop-reason mapping, activity coalescing (consecutive messages of a turn)
- [x] 4.5 `sessions` migration set (`sessions`, `session_milestones`, `session_activity`) and the session repository (SQLite and in-memory) with a shared repository contract suite in `./testing`

## 5. ACP adapter with the pi profile

Blocked by: 1, 4

- [x] 5.1 Fake ACP agent process in `packages/session-pool/src/testing/` exported through `fakeAcpAgentCommand` (scenario file: capabilities, steering flag, config options, scripted turns and updates, permission requests, load replay, exit), modelled on `packages/model-pools/test/fixtures/fake-acp-agent.ts`
- [x] 5.2 Protocol seam `acp/protocol.ts` and the v1 implementation over `@agentclientprotocol/sdk@2.13.0`; agent process spawn with the filtered environment plus `piAcpEnv`; `initialize` without client capabilities; profile selection (`pi`, `default`)
- [x] 5.3 Create and resume: MCP transport filter with warnings, profile `_meta` (pi: `excludeTools`, `skills`, never `tools`), model and `thought_level` selection by category, reattach by `resume` or `load` with replay suppressed
- [x] 5.4 Turns: one prompt in flight, steering by `_session/steering` when advertised, hold-and-continue otherwise, one `turn-started`/`turn-ended` per turn with summed usage, preamble on the first prompt, trace `_meta` from the propagator, interrupt keeps held Inputs, close, process exit
- [x] 5.5 Permission requests answered by the domain policy and emitted as `permission` updates; update mapping (message, tool-call, warning)
- [x] 5.6 Run `describeAgentSessionContract` against the adapter and the fake agent, plus the adapter scenarios of the `session-pool` spec

## 6. Pool service

Blocked by: 2, 3, 4

- [ ] 6.1 `McpOrigin` holder; `SessionPool.open` (idempotent per subject and generation, `invalid-role` for orchestrator) and launch: candidates, decider list with the `decideSessionByRules` fallback, user model/effort, clamp, slot acquire, runtime report then plan, skill preparation and core skill, role prompt preamble, token and livespec server, warnings for skipped servers, `port.create`, `session.created`
- [ ] 6.2 Scheduler: slot purposes, waiting wakes and launches, release on turn end, close and failure
- [ ] 6.3 Enqueue with optional milestone, delivery through `InputDelivery`, watch; milestone hold to the turn boundary, `decideEffort` once per milestone, `setEffort` only on change, cache-loss report
- [ ] 6.4 Update handling: states, usage records, activity rows and version, coalesced `session.activity`, `exited` → `failed` and `session.ended`
- [ ] 6.5 Interrupt (with subagents of the change), stop, replace with transfer and handoff, `MainSessions` adapter
- [ ] 6.6 Recovery: resume idle and running sessions with fresh tokens, requeue and deliver, failed resume, pending and starting sessions; dispose stops processes without closing sessions
- [ ] 6.7 List reads (`listSessions`, `activity`), traced commands, secret-free logs (scenario "Secret variable is not logged" at `debug`)
- [ ] 6.8 Owner decisions 2026-12-13: remove user model/effort override; store `decision_id` on sessions and milestones and `pack` on sessions; slot order by tiers (running change, re-opened change, new change) then priority and subject start; paused change holds launches; priority/pause from change events

## 7. Composition and end-to-end proof

Blocked by: 5, 6

- [ ] 7.1 `apps/web/src/lib/server/composition/wire-sessions.ts`: bind the pool, the `mainSessionRequest` builder (change, project, `RepoWorkspace.openChange`; failures → `unavailable`), the ACP adapter, `sessions` migrations after `changes`, the `MainSessions` adapter in place of `unavailableMainSessions`, `SessionTokensToken` dispose with `clear()`, an `McpOrigin` holder set through `DaemonDeps.onListening` after `listen` (`daemon.ts`, `main.ts`; `hooks.server.ts` on the dev server) that starts recovery without awaiting it; update `tokens.ts` and `AppDatabase`
- [ ] 7.2 Composition tests for the new `composition-root` scenarios (migrations from an older data dir, started change gets a main session, recovery waits for the origin, disposal keeps sessions resumable)
- [ ] 7.3 End-to-end test through the real HTTP `/mcp` route: a stopped session's token answers 401
- [ ] 7.4 Acceptance tests against the fake ACP agent: an Input reaches a running session at its next step; a restart resumes sessions and delivers unread Inputs once; an effort change is never sent to a flagged model
- [ ] 7.5 `bun run check` passes
