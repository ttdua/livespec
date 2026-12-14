## Why

The worker pool runs only pi today: `session-pool` (#42) has one generic ACP client but knows a single agent profile, and every other agent falls back to a default that cannot run unattended or keep read-only roles read-only. Users want to run build work on opencode and Claude Code too, without approving anything during build, while reviewers, verifiers, scouts and Shaping sessions still cannot write.

## What Changes

**Agent profiles**
- From: `pi-acp` → `pi`, anything else → `default` (steering if advertised, `usage` from the prompt response, nothing else).
- To: a declarative profile each for `pi`, `opencode` (also matching the Rust port `ocd`) and `claude` (`claude-agent-acp`, also launched through `npx`/`bunx`), plus a conservative `default`. A profile declares the session mode and environment per role, its tool policy, steering, usage source, skill delivery method and whether it can enforce read-only roles.
- Reason: what ACP does not say must come from somewhere; one data structure per agent keeps the generic client generic.
- Impact: non-breaking for sessions; a known agent's skill delivery now comes from its profile, so a `pi-acp` row set to another method gets `flag`.

**Unattended writing roles**
- From: every agent asks per its own defaults; the pool's policy answers whatever comes.
- To: writing roles (`main`, `implementer`) run with full rights: claude in mode `bypassPermissions`, opencode with its no-ask default. Read-only roles stay limited: claude through a tool deny list in `_meta.claudeCode.options` (also in `bypassPermissions`, so reviewers can still run tests), opencode through config forcing permission requests that the policy denies with `role-read-only`.
- Reason: no user prompts during build (owner decision).
- Impact: a writing role on these agents can write outside its worktree without a request or a record wherever the agent does not ask (accepted; agents still cannot push). opencode still asks for paths outside the worktree, and the policy denies those.

**Read-only eligibility**
- From: any enabled model is a candidate for any non-orchestrator role.
- To: models of an agent whose profile cannot enforce read-only (the `default` profile) are not offered for `shaping`, `scout`, `reviewer` and `verifier`, and the launch records a warning naming the agent.

**Proof against real adapters**
- Fixture tests built from recorded `initialize` and session answers of opencode and claude-agent-acp.
- Opt-in smoke tests per agent (create, turn, resume after restart, usage, reviewer edit denied), skipped when the binary or opt-in is absent.

Out of scope: pig (change `pig-runtime`, through `crates/pi-acp`), codex-acp, agy and Gemini CLI (follow-up issue), ACP v2, the pool settings screen (#58), custom adapters, shared agent processes.

## Capabilities

### New Capabilities

### Modified Capabilities
- `session-pool`: profile selection and the new agent profiles (*ACP client initialization*), per-role session mode, environment and metadata (*Session creation over ACP*), excluded tools and skill delivery by profile (*Session assembly*), read-only eligibility (*Session decision*), and the reach of the permission policy for bypassing agents (*Permission policy*).

## Impact

- Code: `packages/session-pool` (`domain/profiles.ts`, `acp/session-runtime.ts`, `acp/adapter.ts`, `acp/protocol.ts`, `acp/v1/*`, `server/assemble.ts`, `server/launch-decision.ts`, `testing/fake-acp-agent.ts`), `apps/web/src/lib/server/composition/wire-sessions.ts`.
- ACP: the client sends `session/set_mode` when a profile asks for a mode.
- No new dependency, no DB migration; `model-pools` keeps its schema (profile chosen from the agent's command).
- Docs: a note in the session-pool docs on supported agents, `ocd` as recommended opencode binary, and not installing runtime subagent plugins for pool runtimes.
