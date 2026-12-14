## Design Summary

**Intent.** The worker pool must run real work on ACP agents other than pi, so a project is not tied to one runtime and the user can mix cheaper or stronger agents. Today `session-pool` (#42) ships one generic ACP client and two profiles (`pi`, `default`). This change adds a declarative profile for each supported agent and proves each against the real adapter.

**Scope (owner decisions 2026-12-14, narrows #158).** Profiles for **opencode** (including its Rust port `ocd`) and **claude-agent-acp**; `pi` already exists and only gains the new profile fields. Moved out:
- **pig-acp → change `pig-runtime`** (module `pi-acp`). The upstream pig-acp cannot serve the pool: it accepts MCP servers but never starts them (so no livespec tools), offers `session/load` only, reports no token usage, and has no wire allowlist and no permission requests. PiG is a Go port of pi and `pig-acp` runs `pig --mode rpc`, so the cheapest path is to let this repo's `crates/pi-acp` launch `pig` instead of `pi`, which brings exclude lists, skills, the MCP bridge, usage, steering and resume. That change starts with a spike measuring how compatible `pig --mode rpc` is with pi's RPC and flags (the MCP bridge is a TypeScript extension; PiG needs Node for those); only if it is not compatible is a separate Rust adapter considered.
- **codex-acp, agy and Gemini CLI → a follow-up issue**, with the probe results below.

The rest of #158 stands for the remaining agents: tool policy, permission-based read-only enforcement, skill delivery per agent, a conservative default profile, opt-in smoke tests and fixture-based unit tests. Because no agent in scope lacks both a wire allowlist and permission requests, the "refused for read-only roles" rule applies to the default profile only (see Key Decisions).

**Unattended work (owner decision 2026-12-14).** Agents get full working rights in writing roles, so the user is not asked during build. Read-only roles stay enforced.

| Agent | `main`, `implementer` | `shaping`, `scout`, `reviewer`, `verifier` |
|---|---|---|
| pi | unchanged (`_meta.piAcp.excludeTools`) | unchanged (excludes `edit`, `write`) |
| opencode / ocd | the agent's default: it does not ask (probed) | config forces `ask` for edits, so every edit reaches the pool's permission policy and is denied with `role-read-only` and recorded; shell stays allowed, as for pi |
| claude-agent-acp | mode `bypassPermissions` | mode `bypassPermissions` plus a wire deny list of the edit and write tools through `_meta.claudeCode.options.disallowedTools` (revised during design: mode `default` would send every shell call as a request without a location, which the policy denies, so reviewers could not run tests) |

Accepted consequence (owner, 2026-12-14): a writing role can write outside its worktree without a permission request or a record. The remaining guard is that agents cannot push (`pushurl` disabled, no forge token). This changes the reach of the specified requirement **Permission policy**: the policy still answers every request, but writing roles on bypassing agents no longer send requests.

**Who approves a permission request.** No person. The pool's ACP adapter answers every `session/request_permission` at once with the existing policy (`no-location`, `outside-worktree`, `role-read-only`) and records each answer as a `permission` activity row on the session timeline; the user reviews these, never approves them. The only way an agent asks the user is `question_ask`. Subagents come in two kinds:

| Kind | Example | Where its permission requests go |
|---|---|---|
| livespec subagent | implementer, reviewer, scout | its own pool session with its own role and worktree; the policy applies as above |
| the agent's own subagent | claude's Task/Agent tool, opencode's `general` | forwarded by the adapter on the parent session (claude: `canUseTool` on the parent; opencode: request tagged `_meta.opencode/child-session`); the policy uses the parent's role and worktree |

In writing roles an agent's own subagent inherits bypass, so it writes freely and unrecorded (part of the accepted risk). In read-only roles claude's deny list is a permission rule of the whole Claude Code process, so its own subagents cannot use the denied tools either; the smoke test covers "a reviewer asks its own subagent to edit a file".

Subagents and plugins the user installs in a runtime (for example a subagent extension for pi, which spawns `pi` processes without the session's exclude list) are the user's own setup and their responsibility (owner, 2026-12-14). livespec does not detect or block them; the docs recommend not installing them for runtimes used by the pool.

**Resource use.** Measured on this machine: `opencode acp` spawns its own private server per process, about 280 MB per session (125 MB ACP process + 155 MB `serve --stdio`). The community Rust port `ocd` (sphinxid/ocd, MIT, tracks opencode 2.4.6) is drop-in with the same `acp` command and reports a 35 MB idle server. The opencode profile therefore matches both `opencode` and `ocd`; `ocd` is the recommended binary. `ocd` writes opencode's data folder and applies its migrations; livespec does not isolate it, because the user's logins live in the same folder (revised 2026-12-14 during design, see design.md), and the choice of binary is the user's (Key Decision 11). A Rust bridge to one shared server is a later change, only if measurement shows `ocd` is not enough.

**Probe findings (2026-12-14, against installed binaries).**

| | opencode 2.2.7 | claude-agent-acp 0.117.1 |
|---|---|---|
| Reattach | resume | resume |
| MCP | stdio, http | stdio, http, sse |
| Effort option (category `thought_level`) | `effort` | `effort` |
| Steering | `_meta.steering.supported` | `_meta.steering.supported` |
| Prompt during a turn | error `-32603` | queued |
| Asks permission by default | no | mode `auto` decides |
| Permission options | `allow_once`, `allow_always`, `reject_once` | (to record in the smoke test) |
| Usage | `usage` with `cachedReadTokens` | `usage` |

For the follow-ups (not built here): pig-acp 0.2.4 per its README (above). Gemini CLI 0.42.0 has no `configOptions` (model only through `session/set_model`, no effort), aborts the running turn when a second prompt arrives, and reports tokens in `_meta.quota.token_count`. agy 1.5.24 advertises resume and load, no `mcpCapabilities.http`, effort id `thought_level`, modes `default`/`accept-edits`/`auto`/`plan`, and needs a login (`Verification Required`).

**Specified requirements this change alters** (living spec `session-pool`):
- *ACP client initialization*: the profile is no longer `pi-acp → pi, else default`; it maps `pi-acp`, `opencode`/`ocd` and `claude-agent-acp`, and the agent's reported name confirms it.
- *Session creation over ACP*: profile metadata adds the claude allowlist, and the profile sets the session mode and environment per role.
- *Session assembly*: read-only enforcement depends on the profile's tool policy; skill delivery follows the profile.
- *Agent session updates over ACP*: usage source per profile.
- *Permission policy*: unchanged rules, narrower reach (writing roles on bypassing agents send no requests).
- *Opening a session / Session decision*: an agent whose profile cannot enforce read-only is not a candidate for a read-only role, and the refusal is shown.

**Goals.** opencode (or ocd) and claude-agent-acp each create a session, run a turn, resume after a restart and report usage in their smoke tests. A reviewer on opencode (no wire allowlist) cannot edit, and the denial is recorded. An agent without read-only enforcement is never offered for a read-only role.

**Non-goals.** ACP v2; the pool settings screen (#58); pi steering; pig, codex-acp, agy, Gemini; custom adapters; shared agent processes.

**Anti-goals.** A user prompt during build caused by a permission question; a read-only role that can edit; a secret in a log; a profile choice that needs a DB migration of `model-pools`.

## Alternatives Considered

### Alternative A: Upstream adapters, one declarative profile each
- **Approach**: Keep the generic ACP client; each agent gets a profile (spawn env and args, session mode per role, tool policy, steering, usage source, skill delivery, role eligibility). Upstream binaries as they ship; `ocd` as a drop-in for opencode.
- **Pros**: Small diff; no adapter to maintain; every agent difference stays in one data structure; meets every acceptance criterion in scope.
- **Cons**: One agent process (and for opencode a private server) per session; memory grows with slots.
- **Why chosen**: lowest risk and cost; `ocd` removes most of the memory cost for opencode at no build cost.

### Alternative B: Own adapters (Rust bridge for opencode, SDK bridge for claude), like pi-acp
- **Approach**: Write ACP adapters in this repo: a Rust bridge from ACP to one shared `opencode serve`, and an adapter on the Claude Agent SDK.
- **Pros**: Full control of usage, steering and allowlists; one opencode server for every session (~170 MB for four sessions).
- **Cons**: Several thousand lines to write and keep in step with upstream (ocd's ACP layer alone is ~3,900 lines); for claude the gain is small, since each session still runs a Claude Code CLI.
- **Why not chosen**: cost far above this change; kept as a later change, triggered by measurement, preferably forking `ocd acp`.

### Alternative C: Shared agent process for multi-session agents
- **Approach**: A + one agent process serving several pool sessions where the agent supports it.
- **Pros**: Saves one process per session.
- **Cons**: Changes the specified "one agent process per session"; one crash fails every session on it; recovery and slot accounting get harder. `opencode acp` cannot attach to a shared server today.
- **Why not chosen**: architectural change with new failure modes, for a saving `ocd` mostly delivers already.

## Agreed Approach

Alternative A, chosen by the owner on 2026-12-14: upstream adapters driven by declarative profiles for pi, opencode/ocd and claude-agent-acp. The opencode profile serves both `opencode` and `ocd` (recommended) with an isolated data directory. Writing roles run with full rights; read-only roles are enforced by a wire allowlist (claude, pi) or by forced permission requests answered by the policy (opencode); an agent with neither is refused for read-only roles. pig runs later through `crates/pi-acp` in its own change.

## Key Decisions

1. Scope is pi, opencode/ocd and claude-agent-acp (owner).
2. pig moves to change `pig-runtime`: extend `crates/pi-acp` to launch `pig --mode rpc`, starting with a compatibility spike (owner).
3. codex-acp, agy and Gemini go to a follow-up issue with the probe results (owner).
4. Writing roles get full rights (bypass or no-ask modes); writing outside the worktree in those roles is accepted, guarded by "agents cannot push" (owner).
5. Read-only roles never write: allowlist where the wire has one, forced permission requests elsewhere, refusal when neither exists (from #158, kept).
6. Permission requests are answered by the pool's policy, never by a person; the agent's own subagents go through the parent session's request (owner, confirming the existing *Permission policy*).
7. Upstream adapters, no custom adapter in this change; `ocd` is a supported and recommended opencode binary (owner).
8. A Rust bridge to a shared opencode server, or a PR upstream for `opencode acp --server`, is a follow-up only if measurement needs it (owner).
9. My call: the profile is chosen per pool agent row from its command's file name (`opencode` and `ocd` → opencode), so `model-pools` needs no schema change; an explicit profile column can come with the pool settings screen (#58).
10. My call: the `default` profile (unknown agents) is conservative: steering only when advertised, `usage` read from the prompt response, delivery `inline` (revised in design D8: the agent row's method), no mode change, and refused for read-only roles because nothing proves it can be limited.
11. Runtime subagents and plugins the user installs are the user's responsibility; livespec only recommends not installing them for pool runtimes (owner).

## Open Questions

- claude-agent-acp is not installed globally here (probed through a local package install); its smoke test is opt-in and skipped when the binary is absent.
- `ocd` memory per ACP session is taken from its README, not measured here; the smoke test notes peak RSS when it runs.
