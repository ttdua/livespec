## Design Summary

`session-pool` runs the workbench's agent sessions over ACP. It is the one owner of live sessions: it creates them through the decider list within the slot limits, delivers their Inputs, changes effort at milestones, answers permission requests by policy, resumes them after a restart, interrupts and stops them, captures usage, and gives the UI one read per change or Shaping. Scope, out of scope and acceptance criteria are settled in issue #42; this brainstorm confirmed the design and settled how the pool stays agent-neutral.

**Why:** every flow after wave 7 (main sessions of changes, Shaping, subagents in `fix-loop` #43, live views in `ui-timelines` #56) needs a real session behind `AgentSessionPort`. Today composition binds `unavailableMainSessions`, and `session.created` / `session.ended` are declared but never published.

**Goals**
- One generic ACP client that works for any ACP v1 agent, driven by what the agent advertises in `initialize`, with a small declarative **agent profile** for what ACP does not say. This change ships the generic client and the `pi` profile; other agents come in `agent-profiles` (#158).
- The settled behaviour of #42: creation via the decider list, slots (total, per agent, per model, shaping, one reserved for the user, wakes before launches, warm cache preferred), Input delivery at the next step (idempotent, delivered and read recorded), effort changes only at milestone turn boundaries on unflagged models, permission policy, resume, Interrupt, stop, usage, list reads.
- The carried-over items from `mcp-server` #38 (token revoke and endpoint URL) and `mcp-library` #63 (transport filter, no secret logging, runtime report before planning, skipped servers as warnings).

**Non-goals**
- Profiles for agents other than pi (#158). Steering inside pi-acp (#157).
- ACP v2 (#159). The fix loop (#43). UI screens (#56).

**Anti-goals**
- A session that waits for a person: no elicitation, client file system or terminal capability; every permission request is answered by policy at once.
- Any secret (resolved MCP env values, headers, session tokens) in a log line or span attribute.
- An effort change sent mid-generation or to a model flagged `effort-change-breaks-cache`.
- Pi-specific shapes in the shared port.

**Existing requirements involved**
- `domain-contracts` › Agent session lifecycle, Agent session Input delivery, Agent session updates: **changed by this change** (additive): the create request gains optional excluded tools, and updates gain a `permission` update that records the policy answer. Existing scenarios hold.
- `inputs` › Delivery to a running session, Waking an idle session, Read from session updates: **changed by this change** (additive): delivery can stop before an Input the caller holds (a milestone waiting for the turn boundary), keeping per-session order; and a resumed session after a restart can take back its delivered-but-unread Inputs once (today they are never handed again to the same session).
- `change-lifecycle` › Main session, Interrupt: unchanged; the pool implements the `MainSessions` port.
- `model-pools` › Slot limits, Slot ledger, Offered efforts: unchanged; the pool uses the ledger and candidates.
- `decider-system-one` › Effort re-decision policy: unchanged; the pool supplies milestone, session kind and the cache flag.
- `mcp-server` › Session tokens; `mcp-library` › Session plan servers / tool lists; `skill-library` › Per-session skill set; `pi-acp` › Per-session tools and skills, Model and thinking-level options, Thinking-level change timing, Usage per turn: unchanged; the pool is their client.
- `pi-acp` › Turn streaming ("Prompt while a turn runs" answers `-32003`): unchanged here; #157 adds steering.

## Alternatives Considered

Survey of ACP agents (2026-12-13; sources in the research report summarised in design.md): pi-acp, opencode, pig-acp, claude-agent-acp, codex-acp, agy, Gemini CLI. They differ on reattach (`resume` vs `load`), MCP over HTTP, the id of the effort option, tool allow/deny on the wire, what a prompt during a running turn does (error, queued, steered, `_session/steering`), how to run unattended, and where usage is reported.

### Alternative A: Generic ACP client plus a declarative agent profile (chosen)
- **Approach**: one adapter of `AgentSessionPort` that reads capabilities from `initialize` and config options by category (`model`, `thought_level`); a per-agent profile declares only what ACP does not: spawn command, args and env, steering method, tool policy, unattended setting, usage mapping.
- **Pros**: one copy of resume, permission, usage and delivery logic; a new agent is mostly data; one contract suite.
- **Cons**: the profile shape must anticipate the variations found in the survey.
- **Why chosen**: the variations are few and well known; everything else is derivable from ACP.

### Alternative B: One adapter class per agent
- **Approach**: a separate `AgentSessionPort` implementation per agent.
- **Pros**: full freedom per agent.
- **Cons**: seven copies of the shared logic, each with its own contract run and bugs.
- **Why not chosen**: high lifetime cost for differences that fit in data.

### Alternative C: pi only, generalise later
- **Approach**: build directly against pi-acp's shapes.
- **Pros**: smallest change.
- **Cons**: the shared port would encode pi's `_meta` and steering behaviour and need reopening for claude or codex.
- **Why not chosen**: the port is shared by every later change; reworking it costs more than the profile now.

## Agreed Approach

Alternative A. The pool is a domain service over ports (`AgentSessionPort`, decider list, slot ledger, Input queue and delivery, MCP library, skill library, session tokens, usage, store, event bus), with the ACP adapter as the only code that speaks the protocol.

**Steering across agents** (user decision): the adapter uses `_session/steering` when the agent advertises it; otherwise it holds Inputs that arrive during a turn and sends them as the next prompt at the turn boundary. pi-acp gains `_session/steering` in #157; until then a pi session takes a mid-turn Input when the turn ends. The acceptance criterion "an Input reaches a running session at its next step" is proved against a fake ACP agent that advertises steering.

**Protocol version** (user decision): ACP v1 only, behind an internal protocol seam (create, resume, prompt, steer, set option, updates) so a v2 implementation can be added later (#159). v2 would make steering, resume and turn state native, but it is a Preview (schema `2.0.0-beta.7`, SDK entry `experimental/v2`, marked experimental) and only claude-agent-acp and codex-acp serve it; pi-acp, opencode, pig-acp and Gemini CLI are v1 only, and a v2-only client could not drive pi.

**Tool policy**: agents with a wire allowlist get it (pi: `_meta.piAcp.tools` / `excludeTools` / `skills`); the permission policy (allow inside the session worktree, deny otherwise, recorded) is the second line for every agent and the only one for agents without an allowlist (#158).

**Effort at milestones**: the pool knows which Inputs are milestones (phase transition, gate decision, answer to a stuck report or scope decision). For a change main session or Shaping session on an unflagged model, a milestone Input is held until the running turn settles; the pool asks the decider list once per milestone id, sends the new level only when it differs, and only then delivers the milestone Input. Other Inputs never trigger a call; flagged models keep their creation effort.

**Restart**: on start, every session not closed is resumed by its stored agent session id with a freshly issued MCP token, watched again, and its Inputs not yet read are delivered once.

## Key Decisions

1. Generic ACP client plus declarative agent profile; this change ships the `pi` profile only (#158 adds the rest).
2. Steering via `_session/steering` when advertised, else hold until the turn boundary; pi steering in #157.
3. `AgentSessionPort` is extended additively (optional excluded tools, a `permission` update); the in-memory fake and contract suite follow.
4. `inputs` gains a delivery stop before a held Input and a restart re-delivery of unread Inputs, both additive.
5. Sessions are created through the global decider list with the rules fallback, not a single `DeciderPort` (composition binds none).
6. The pool publishes `session.created` and `session.ended`, implements `MainSessions` for `change-lifecycle`, and serves list reads (sessions of a change or Shaping with state, and an activity cursor per session) from its own store.
7. ACP v1 only, behind an internal protocol seam; v2 in #159.
8. Session tokens are issued at create and at resume, revoked at close or replace, and all cleared when the container is disposed; the agent gets `http://127.0.0.1:<port>/mcp` with a bearer header.

## Open Questions

None. Agent-specific unknowns (agy, Gemini, opencode details) belong to #158.
