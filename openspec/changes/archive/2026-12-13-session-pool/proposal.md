## Why

Every flow after wave 7 needs a live agent session: the main session of a change, Shaping, the subagents of `fix-loop` (#43) and the live views of `ui-timelines` (#56). Today composition binds `unavailableMainSessions`, so a started change stays `main-session-missing`, and `session.created` / `session.ended` are declared but never published. This change adds the one owner of live sessions over ACP, so Inputs reach agents without blocking anyone and sessions survive a restart.

## What Changes

- New package `@livespec/session-pool` with its own `sessions` migration set:
  - a generic ACP v1 client (`@agentclientprotocol/sdk@2.13.0`) behind an internal protocol seam, driven by the agent's `initialize` capabilities and config option categories, plus a declarative agent profile; this change ships the `pi` profile;
  - session creation through the global decider list (rules fallback), with the role prompt, skills (`skill-library`), MCP servers (`mcp-library` plan plus the livespec server with a session token) and tools;
  - slots through the `model-pools` slot ledger: a slot is held while a turn runs, wakes go before launches, a warm cache goes first among wakes, and a user Input may use the reserved slot;
  - Input delivery through `inputs`: steering a running turn with `_session/steering` when the agent advertises it, otherwise holding the Input to the turn boundary;
  - effort changes only for milestone Inputs of main and Shaping sessions on models not flagged `effort-change-breaks-cache`, sent before the milestone's prompt;
  - `session/request_permission` answered by policy (allow inside the worktree, deny otherwise) and recorded;
  - resume after a restart with unread Inputs delivered once; Interrupt; stop; replace; usage records per turn; measured cache loss after an effort change;
  - list reads for the UI: sessions of a change or Shaping with their state in one call, and an activity cursor per session with its activity rows.
- The pool implements the `MainSessions` port of `change-lifecycle`, issues and revokes MCP session tokens, and never logs resolved MCP plans.

**AgentSessionPort (domain-contracts)**
- From: a create request with tools, skill paths and MCP servers; updates without permissions.
- To: optional excluded tools and a first-turn preamble on the request; a `permission` update. Existing scenarios hold.
- Reason: the denylist part of a session plan and the role prompt have no field today; permission answers must be recorded.
- Impact: non-breaking (optional fields, a new union member handled by the fake and the contract suite).

**Inputs**
- From: delivery hands every queued Input; a delivered-but-unread Input is never handed to the same session again.
- To: delivery can stop before a held Input; after a restart the pool can requeue a resumed session's delivered-but-unread Inputs once (transition `requeued`).
- Reason: effort must change before a milestone's prompt; a restarted agent lost its inbox.
- Impact: non-breaking; the default delivery is unchanged.

## Capabilities

### New Capabilities
- `session-pool`: ACP client and agent profiles, session creation, slots, Input delivery and steering, milestone effort changes, permission policy, resume, interrupt, stop, replace, usage capture, token lifecycle, list reads.

### Modified Capabilities
- `domain-contracts`: Agent session lifecycle (excluded tools, preamble), Agent session updates (`permission`), Domain event catalog (`session.activity`; `requeued` input state).
- `inputs`: new Delivery stops at a held Input and Requeue after an agent restart; No Input is delivered twice, Input states and Input state events gain `requeued`.
- `mcp-server`: Session tokens can be cleared, and are cleared on container disposal.
- `composition-root`: Composition root binds the session pool, its migrations, the `MainSessions` adapter, recovery at start, the MCP endpoint origin and token disposal.

## Impact

- New: `packages/session-pool` (domain, services, SQLite store, ACP adapter, pi profile, fakes, fake ACP agent for tests).
- Changed: `packages/mcp` (`SessionTokens.clear`); `packages/contracts` (agent-session port, fake, contract suite, event catalog); `packages/inputs` (delivery hold, requeue); `apps/web/src/lib/server/composition/` (`compose.ts`, `wire.ts`, `tokens.ts`, `changes-adapters.ts`, a new `wire-sessions.ts`) and the daemon's origin hand-off.
- Dependencies: `@agentclientprotocol/sdk@2.13.0` (already pinned in `model-pools`).
- Follow-ups: `pi-acp-steering` (#157), `agent-profiles` (#158), `acp-v2` (#159).
- Unblocks `fix-loop` (#43) and `ui-timelines` (#56).
