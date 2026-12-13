## Context

Brainstorm (approved) settles scope, the agent-neutral approach, steering and the protocol version. This document records how the pool is built on what is merged.

What exists:
- `AgentSessionPort` and `ScriptedAgentSession` with a contract suite (`packages/contracts/src/ports/agent-session/`, `testing/agent-session.ts`); `McpServerSpec` union.
- `inputs`: `InputQueue` (enqueue, list, `hasWakingInput`) and `InputDelivery` (`deliver(s, {wake})`, `watch(s)`, `transfer`, `settled`), serialised per session; `ScriptedAgentSession`-based testbed.
- `model-pools`: `ModelPools` with `candidates({role, frontierAllowed})`, `offeredEfforts(ref)`, `reportCacheLoss(ref)`, `findModel`, `findAgent`; `SlotLedger` (`acquire` idempotent per session, `release`, `wouldFit`, `user-wake` allows total + 1); `WorkerAgent {command, args, skillDelivery}`; `createAcpProbe` (ACP v1 over stdio with the SDK, `selectByCategory`).
- `decider-system-one`: `DeciderList.decideSession(req, ctx, rules)` and `decideEffort(req, ctx)` with the re-decision policy (`RedecisionInput.milestone`, dedupe per milestone id, `noop`); `@livespec/decider` `decideSessionByRules`, `workProfile`, `Work`.
- `mcp`: `SessionTokens.issue/revoke`, `/mcp` on the daemon's own port; `mcp-library`: `reportRuntimeTools`, `planSession` → `{mcpServers, tools, excludeTools, skipped}`; `skills`: `prepareSession` → `{skillPaths, links, inlineText}`, `Materialiser.ensure`; `prompts`: `renderRolePrompt`, `CORE_SKILLS`.
- `changes`: `MainSessions {open, replace, interrupt, close}` port, bound to `unavailableMainSessions`.
- Catalog events `session.created` / `session.ended` (no emitter); `UsagePort`; `piAcpEnv(telemetry)`; trace propagator.
- The daemon learns its port after `composeApp` (`daemon.ts` `setOrigin`), so the MCP URL is unknown while composing.

Agent survey (2026-12-13, sources: pi-acp spec; opencode `packages/cli/src/acp/*`; pig-acp `Pi-in-Go/pigpen components/acp`; claude-agent-acp `src/v1/acp-agent.ts`, `src/v1/steering.ts`; codex-acp `src/CodexAcpServer.ts`, `docs/steering.md`; agy CHANGELOG; Gemini CLI `packages/cli/src/acp/*`): all speak ACP v1; reattach is `resume` or `load`; the effort option ids differ but share category `thought_level`; claude, codex and opencode advertise `_session/steering` through `initialize` `_meta.steering.supported`; pi-acp answers `-32003` to a prompt during a turn.

## Goals / Non-Goals

**Goals:** the settled #42 scope with the brainstorm decisions, on the existing ports, testable end to end against a fake ACP agent process.

**Non-Goals:** profiles for agents other than pi (#158), pi-acp steering (#157), ACP v2 (#159), the fix loop (#43), UI (#56), a slot ledger persisted across restarts.

## Decisions

**D1. Package layout.** `packages/session-pool`: `domain/` (pure: session record and state machine, scheduler ordering, milestone timing, permission policy, usage mapping, activity coalescing), `server/` (pool service, recovery, MainSessions adapter, list reads), `store/` (migration set `sessions`), `acp/` (the `AgentSessionPort` adapter: connection, protocol seam, profiles), `fakes/` (in-memory repository), `testing/` (fake ACP agent script and testbed). Domain imports neither Kysely nor the ACP SDK.

**D2. Protocol seam.** `acp/protocol.ts` defines an internal `AcpSessionProtocol` (initialize, newSession, resumeSession, prompt, steer, setOption, cancel, close, onUpdate, onPermission). `acp/v1/` implements it with `@agentclientprotocol/sdk@2.13.0` (`client()`, `ndJsonStream`, `PROTOCOL_VERSION` = 1). Nothing outside `acp/` sees ACP types. #159 adds `acp/v2/`.

**D3. One agent process per session.** Each session spawns `WorkerAgent.command`/`args` (own process group, as the probe does) in the session's cwd, with the daemon environment minus `LIVESPEC_*` keys plus `piAcpEnv(telemetry)`. Crash isolation and per-session env win over sharing a process; pi-acp already runs one pi per session.

**D4. Capabilities and profile.** `initialize` sends `clientCapabilities: {}` (no fs, terminal or elicitation). The profile is chosen from the pool agent before spawning, by the basename of `WorkerAgent.command` (`pi-acp` → `pi`; anything else → `default`), so the pool can report runtime tools and build exclude lists before `create`, and `model-pools` needs no schema change; `initialize` `agentInfo.name` only confirms it (mismatch → warning). #158 may move the choice to an agent row field. A profile declares: `name` (`pi` | `default`), `steering` (`ext` | `hold`; `ext` is used only when the agent also advertises `_meta.steering.supported`), `sessionMeta(req)` (pi: `_meta.piAcp {excludeTools, skills}`, never `tools`, see D9), `usageSource` (`pi-meta` reads `_meta.piAcp.usage`, `usage` reads the prompt response's `usage`; mapped by the domain `usageOf`), and an optional `runtimeReport` (the runtime's own MCP servers and extension tools when known; pi: none yet). There is no tool-policy or unattended field yet: the permission policy (D7) applies to every agent, and per-agent unattended settings come with `agent-profiles` (#158). Everything else is read from ACP: reattach (`sessionCapabilities.resume`, else `loadSession`, else none), MCP transports (`mcpCapabilities.http`; stdio always), config options by category (`model`, `thought_level`).

**D5. Create request.** `CreateSessionRequest` gains optional `excludeTools` and `preamble`. The adapter: filters MCP servers by transport (a skipped server becomes a `warning` update naming the server only), calls `session/new` with cwd, servers and profile `_meta`, sets `model` then `thought_level` through `session/set_config_option` when the current values differ (values matched by `provider/id` and effort name; an effort without a matching value keeps the agent's current level and adds a warning), and prepends `preamble` to the first prompt only. On resume no preamble is sent.

**D6. Turns and steering.** The adapter keeps one prompt in flight per session. Deliver to idle → `session/prompt`, `turn-started {inputIds}`, result `started`. Deliver while running → `steered`; with `ext` it sends `_session/steering` (a "prompt required" answer means the turn just ended: start a turn instead; an error answer switches the session to hold mode); with `hold` it keeps the Input in the session inbox and, when the prompt returns, immediately sends the held Inputs as the next prompt of the same logical turn. `turn-ended` is emitted once, when no held Input remains, with usage summed over the prompts. This keeps the contract (no second `turn-started` for a steer, one `turn-ended`) and the `inputs` read rule correct. After an interrupt the inbox is kept and prepended to the next prompt.

**D6b. Trace propagation.** Every `session/prompt` and `_session/steering` carries the propagator's `sentry-trace`/`baggage` at the top level of `_meta` (observability "Trace propagation to pi-acp").

**D7. Permission policy.** The session cwd is resolved with `realpath` once at create (macOS `/var` → `/private/var`). `session/request_permission` is answered at once, checks in order `no-location`, `outside-worktree` (`realpath` of the deepest existing parent), `role-read-only` (read-only roles `shaping`, `scout`, `reviewer`, `verifier` deny `edit`, `delete`, `move`); pass → `allow_once` (never `allow_always`), reason `inside-worktree`; fail → `reject_once`, or outcome `cancelled` when absent. Each answer is a `permission` update (tool title, kind, decision, reason; no arguments). Rationale: deny-by-default is the only safe answer without a person; pi never asks for tools.

**D8. Pool state and store.** Migration set `sessions`:
- `sessions(id, project_id, subject_kind, subject_id, role, generation, task_id, cwd, work, phase_kind, pack, priority, paused, decision_id, agent_id, model_id, effort, agent_session_id, state, warm_until, activity_version, created_at, ended_at, end_reason)` (`pack` json `{versionId, phaseId}` or null; `priority` the subject's priority, `normal` for Shaping; `paused` 0/1; `decision_id` the decider record that chose model and effort); unique `(subject_kind, subject_id, role, generation)` for main and Shaping sessions, so `open` is idempotent;
- `session_milestones(input_id pk, session_id, kind, milestone_id, outcome, decision_id, decided_at)`;
- `session_activity(session_id, seq, kind, text, at)`.
States: `pending` (waiting for a slot) → `starting` → `idle` ⇄ `running` → `closed`; `failed` when creation fails. Every transition writes through the store's unit of work and publishes after commit.

**D9. Creation.** `open(req)` stores a `pending` session and returns its id at once; the scheduler launches it when a slot is free and the MCP origin is known (`McpOrigin.get()`; launches wait until the daemon sets it). Launch: candidates from `ModelPools.candidates({role, frontierAllowed})`; the decider list with the rules thunk `decideSessionByRules({work, candidates, mode, frontierAllowed, recentScores: []})` (the score window belongs to #149); effort clamped to `offeredEfforts(model)`; the decision's `recordId` is stored as `sessions.decision_id`, and the decision is cached for a launch that waits for a slot; model and effort come only from the decider list or rules (owner decision 2026-12-13: no user override in this change; a change that adds overrides adds them to `OpenSessionRequest` with their precedence and the milestone rule); `slots.acquire`; `reportRuntimeTools` with the profile's runtime report when it has one, always before `planSession`; the session's tools are the agent's defaults minus an exclude list: the plan's `excludeTools` plus, for read-only roles, the built-in write tools (`edit`, `write`). No allowlist is sent, because pi's `--tools` replaces the whole selection and would disable runtime extension tools that were never reported; a denied runtime tool or server is still removed through the exclude list; `skills.prepareSession` with the agent's delivery method; the core skill materialised and `renderRolePrompt` as preamble (inline skills appended); token issued and the livespec server `{transport: "http", name: "livespec", url: <origin>/mcp, headers: {Authorization: "Bearer <token>"}}` added (no tool pattern: no allowlist is sent); `port.create`. `skipped` plan servers become session warnings. Logs and spans carry server names and counts only.

**D10. Slots and scheduling.** A session holds a slot while it is `starting` or `running`; it releases it on `turn-ended`. A delivery to an idle session needs a slot: purpose `user-wake` when the waking Input is an `instruction` or `answer`, else `work`. When `acquire` fails the request waits in the scheduler. On every release the scheduler finishes work in progress first (owner decision 2026-12-13, replaces "wakes before launches, launches by change slot order" of `20-agents.md`): tier 1 = wakes and launches of a subject whose main/Shaping session is live; tier 2 = main session launches with generation > 1; tier 3 = first main session of a change, new Shaping. Within a tier: priority, subject start (first main/Shaping session `created_at`), warm wake first (`warm_until` = turn end + 30 minutes, pi's cache-warming horizon), request time, id. Launches of a paused change are held. Every input to the order is in the `sessions` table: the pool subscribes to `change.priority-changed`, `change.paused` and `change.resumed` and updates `priority`/`paused` of the change's sessions, and `open` takes the change's priority; no lookup into `changes`. The user-wake reserved slot is unchanged. Slots are in memory; recovery re-acquires them.

**D11. Delivery and milestones.** `SessionInputs.enqueue(input, milestone?)` enqueues through `InputQueue` and, for a milestone, records it in `session_milestones`; then the pool schedules delivery. `InputDelivery.deliver` gains `holdAt?: InputId` and stops before that Input. A milestone is eligible when the session is `main` or `shaping` and its model is not flagged. If an eligible milestone is queued and the session is running, delivery stops before it; on `turn-ended` the pool calls `decideEffort` with `RedecisionInput {sessionKind, breaksCache, milestone, current, highest}`, sends `setEffort` only when the outcome is not a no-op and differs, stores the effort and outcome, then delivers with wake. A milestone on an idle session runs the same step before delivery. Other Inputs never call the decider. Milestone producers (gate answers in `requests` #23, phase moves in `mcp-tools-change` #40, stuck and scope answers) call `SessionPool.enqueue(input, milestone)`; `change-lifecycle`'s `InputSink` stays milestone-free (its context package is not a milestone). Until those land, milestones enter only through the pool API, which the tests drive. A decider failure keeps the effort (policy outcome `kept`). After a sent effort change, a next turn with `cacheRead` 0 while the previous turn had `cacheRead` > 0 calls `reportCacheLoss(model)`.

**D12. Updates.** The pool subscribes to every live session: `turn-started` → `running`; `turn-ended` → `idle`, slot released, usage recorded (`UsagePort.record`, id from `IdGenerator`, role, phase kind, agent, model, tier, effort, duration), scheduler run; `exited` with the session not closing → `failed` and `session.ended {reason: "exited"}`; `message`, `tool-call`, `warning`, `permission`, effort changes → `session_activity`. Consecutive `message` updates of a turn append to one row. `activity_version` increases on every write; event `session.activity {sessionId, version}` is published at most every 250 ms per session (trailing). `inputs.watch` records reads.

**D12b. Main session request.** `poolMainSessions` builds the open request in composition: cwd from `RepoWorkspace.openChange({repo, change: name}, {from: integrationBranch})` (project and change read through their services; nothing opens change worktrees today), work `{kind: "main", phase, areas: [], ui: false}`, task id `change:<id>`, role `main`.

**D13. Interrupt, stop, replace, close.** Interrupt of a main session: `port.interrupt` and stop of every running subagent session of the same change; Inputs stay. Stop (`close`): `port.close`, token revoked, slot released, state `closed`, `session.ended {reason: "closed"}`. Replace (main): open generation n+1, `InputDelivery.transfer(from, to)`, enqueue a handoff `instruction` (key `session:<to>:handoff`) naming the previous session, close `from`. `MainSessions` is implemented by the pool; composition replaces `unavailableMainSessions`.

**D14. Recovery after restart.** After the daemon binds, it hands the origin to the pool, which then recovers: for every session `idle` or `running`, issue a fresh token, `port.resume` with the stored agent session id (no preamble), mark `idle`, watch, requeue its delivered-but-unread Inputs with `InputDelivery.requeue(s)` (new transition `requeued`, same session; the port's idempotency is per process, so the fresh adapter accepts them) and deliver with wake. A session whose resume fails becomes `failed` and its unread Inputs stay for a replacement. `pending` sessions return to the scheduler; `starting` sessions are failed and re-opened.

**D15. List reads.** `listSessions({changeId} | {shapingId})` returns every session of the subject with role, state, model, effort, created and ended times and `activityVersion` in one query; `activity(sessionId, {after, limit})` pages activity rows. The UI never calls `AgentSessionPort.state`.

**D16. Tokens.** Issued at create and at resume; revoked at close, replace and failure; the `SessionTokensToken` binding gets a `dispose` that revokes every issued session (a new `clear()` on `SessionTokens`).

**D17. Composition.** New `wire-sessions.ts` binds the pool service, the ACP adapter (spawner, profiles), the `sessions` migrations (after `changes`), the `MainSessions` adapter, and an `McpOrigin` holder the daemon sets after `listen`, which starts recovery without awaiting it (failures logged), so startup never blocks on agents. Tests wire the `ScriptedAgentSession`.

## Contracts

Public shapes changed here (full shapes in plan.md):
- `AgentSessionPort`: `CreateSessionRequest.excludeTools?`, `CreateSessionRequest.preamble?`; `SessionUpdate` member `{kind: "permission", tool, toolKind, decision: "allowed" | "denied", reason}`.
- `InputDelivery.deliver(s, {wake, holdAt?})`, `InputDelivery.requeue(s)`; transition and event state `requeued`.
- Events `session.activity {sessionId, version}`; `input.state-changed.state` gains `requeued`.
- `SessionTokens.clear()`.
- `@livespec/session-pool`: `SessionPool` (`open`, `enqueue`, `interrupt`, `close`, `replace`, `listSessions`, `activity`, `recover`), `createAcpAgentSessions`.

## Risks / Trade-offs

- [pi sessions take a mid-turn Input only after the turn, until #157] → hold mode keeps it in the same logical turn; acceptance proved with a fake agent that steers.
- [Summed usage per logical turn hides per-prompt detail in hold mode] → accepted; steering agents keep one prompt per turn.
- [Deny-by-default may block agents that ask for shell commands without locations] → pi never asks; #158 sets unattended modes per agent.
- [pi-acp does not expose the runtime's own MCP servers and extension tools, so nothing is reported for pi] → exclude-only tool lists keep every undenied runtime tool callable (D9); the inventory shown in settings stays empty for pi until pi-acp exposes it (follow-up).
- [Slots are not persisted] → after a restart every recovered session is `idle` and holds no slot; slots are acquired again on the next wake.
- [Score window is empty] → rules use seed cut points (`decider-rules` behaviour with < 100 scores).
- [One process per session costs memory] → bounded by the slot limits for running sessions; idle sessions keep their process for cache warming.

## Migration Plan

New tables only (`sessions` set). Rollback: unbind the pool and rebind `unavailableMainSessions`; the tables are inert.

## Open Questions

None.
