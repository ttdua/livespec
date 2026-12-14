## Design Summary

**Intent.** The session pool steers running sessions on every ACP adapter that advertises `_session/steering`, using the answers those adapters really send, so an Input reaches a running agent at its next step instead of always waiting for the turn boundary. Today the first real steering answer is a decode error, the session falls back to holding Inputs for the rest of its life, and steering never happens (no Input is lost).

**Scope (settled in issue #162).** Decode the real answers (`injected`, `promptRequired` with `reason`, `startedNewTurn`); send `_meta.steering.idleBehavior: "promptRequired"` on every `_session/steering` request next to the trace `_meta`; `pi` profile to `steering: "ext"`; codex-acp holds Inputs on ACP v1; the fake ACP agent speaks the real wire and checks the opt-in; a contract test from a recorded pi-acp steering exchange; the living spec `session-pool` › *Turns and steering* gets the wire values and the opt-in.

**Non-goals.** ACP v2 (#159); new agent profiles (#158, and codex-acp, agy, Gemini in #176); pi-acp itself (#157); read tracking (stays "read when the turn completes").

**Anti-goal.** Fixing the decode must not make any agent less safe than today (P5 of the agent runtime contract): an agent whose steering is lossy or unverified must keep holding Inputs.

**Existing requirements involved** (`openspec/specs/session-pool/spec.md`):
- *Turns and steering*: altered. The wire values and the opt-in become part of it; the "steering answer that the session is idle" now names `promptRequired`, and `startedNewTurn` is added.
- *Trace propagation to the agent*: unchanged; the steering `_meta` carries the trace values plus the steering opt-in.
- *Agent profile contents*: altered explicitly. Scenario *pi profile values* goes from steering `hold` to `ext`; scenario *default profile values* goes from steering `ext` to `hold`.
- *Agent profile selection*: unchanged. No codex-specific selection is added.

**Findings that shaped the design** (verified 2026-12-14 against adapter sources):
- pi-acp (`crates/pi-acp`) answers `{outcome: "injected"}` or `{outcome: "promptRequired", reason: "noRunningTurn"}` and rejects any `idleBehavior` other than `promptRequired`.
- claude-agent-acp 0.117.1 and `@agentclientprotocol/codex-acp` 2.14.1 honour the opt-in (`promptRequired` + `noRunningTurn`) and answer `startedNewTurn` without it.
- codex-acp reports the agent name `@agentclientprotocol/codex-acp` and the program name `codex-acp`; it has no profile today, so it runs on `default`.
- The pool only steers when it believes a turn runs, so `promptRequired` and `startedNewTurn` arise only in the race where the agent ended its turn before the pool saw the prompt answer.

## Alternatives Considered

### Alternative A: A minimal `codex` profile selected by program name
- **Approach**: add `codex-acp` to the profile selection with a profile that only sets `steering: "hold"`.
- **Pros**: names codex explicitly; `default` keeps steering for unknown agents.
- **Cons**: does part of #176 early, against the owner decision (2026-12-14, `agent-profiles` brainstorm) that moved codex-acp to #176.
- **Why not chosen**: codex-acp profiles are deferred to #176.

### Alternative B: Detect codex by the agent name from `initialize`
- **Approach**: downgrade steering to `hold` when `initialize` reports a codex name.
- **Pros**: catches a renamed codex binary.
- **Cons**: profile choice becomes two-step, against *Agent profile selection* (chosen before the process starts); adds agent-specific code instead of one semantic flag.
- **Why not chosen**: breaks the single selection function and the "one semantic flag" rule.

### Alternative C: Drop codex from this change, keep `default` at `ext`
- **Approach**: fix the wire only; codex keeps the `default` profile with steering on.
- **Pros**: smallest diff.
- **Cons**: once decoding works, a pool agent on `codex-acp` steers lossily (a steer can be dropped silently), which is less safe than today; drops the codex acceptance criterion.
- **Why not chosen**: violates the anti-goal (P5).

## Agreed Approach

**`default` profile holds** (owner choice, 2026-12-14). The `default` profile moves to `steering: "hold"`: an agent without its own profile is unverified, so it holds Inputs to the turn boundary, as the agent matrix in `20-agents.md` already says for "none or unverified". This covers codex-acp until #176 adds its profile, with no codex-specific code here. The acceptance criterion "a codex-acp session holds Inputs until the turn boundary" is met through `default`. Steering stays on for `pi` (now `ext`), `opencode` and `claude`.

## Key Decisions

1. The codex-acp profile is deferred to #176; this change selects no codex profile (owner, 2026-12-14).
2. `default` profile steering is `hold`, with the reason recorded next to the value (owner, 2026-12-14).
3. `pi` profile steering is `ext` now that pi-acp steers (#157).
4. A `startedNewTurn` answer while the pool's prompt is still in flight: the result is `steered`, the Input counts as delivered, no second `session/prompt` and no new `turn-started` are sent; the turn ends when the running prompt returns (v1 read rule). My call, accepted without objection.
5. A `promptRequired` answer keeps today's behaviour for an idle answer: the Input starts (or continues) a turn through `session/prompt`; steering stays on for the session.
6. Any other steering answer stays a protocol error, and the existing fallback (hold Inputs for the rest of the session, with a log warning) is kept.

## Open Questions

None. The issue's only open question (how to choose the codex-acp profile before #158) is settled by decisions 1 and 2.
