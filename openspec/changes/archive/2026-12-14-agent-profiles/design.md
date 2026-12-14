## Context

`session-pool` (#42) runs every worker session through one ACP v1 client (`packages/session-pool/src/acp/`). What ACP does not say comes from an `AgentProfile` (`domain/profiles.ts`): today `name` (`pi` | `default`), `steering`, `sessionMeta(req)`, `usageSource` and an optional `runtimeReport`, chosen by `profileFor(command)` from the command's file name. The pool reaches profiles through `deps.profiles.forAgent(agent)` (`server/deps.ts`), wired in `apps/web/src/lib/server/composition/wire-sessions.ts`; the adapter calls `profileFor(agent.command)` itself (`acp/adapter.ts`) and `LiveSession.#checkName` compares the reported agent name through the same function.

The brainstorm fixed the scope (pi, opencode/ocd, claude-agent-acp), unattended writing roles and the read-only rules. Probe data (2026-12-14): opencode 2.2.7 reports `agentInfo.name` `OpenCode`, options `model`/`effort`(`thought_level`)/`mode`, no permission requests by default, requests with `kind` `edit` and a location when `OPENCODE_CONFIG_CONTENT` sets `permission.edit` to `ask`, and `usage` with `inputTokens`/`outputTokens`/`cachedReadTokens`; ocd reports the same name. claude-agent-acp 0.117.1 reports `@agentclientprotocol/claude-agent-acp`, modes `default`/`acceptEdits`/`plan`/`auto`/`bypassPermissions` (current `auto`), options `model`/`effort`, steering, and reads `_meta.claudeCode.options` (`disallowedTools` is merged with its own list; `env`, `extraArgs`, hooks pass through to the Claude Code SDK).

## Goals / Non-Goals

**Goals:**
- Profiles for `pi`, `opencode`, `claude` and a conservative `default`, all declarative data in the pure domain.
- Writing roles never ask; read-only roles cannot use edit tools on any agent offered for them.
- Proof by fixture tests (recorded answers) and opt-in smoke tests against the real binaries.

**Non-Goals:**
- pig, codex-acp, agy, Gemini; ACP v2; the pool settings screen (#58); custom adapters; shared agent processes; isolating opencode's data folder.

## Decisions

**D1. Profile shape.** `AgentProfile` becomes:

| Field | pi | opencode | claude | default |
|---|---|---|---|---|
| `name` | `pi` | `opencode` | `claude` | `default` |
| `reportedNames` (confirms the choice) | `pi-acp` | `OpenCode` | `@agentclientprotocol/claude-agent-acp` | none |
| `steering` | `hold` | `ext` | `ext` | `ext` |
| `usageSource` | `pi-meta` | `usage` | `usage` | `usage` |
| `skillDelivery` | `flag` | `project-dir` | `project-dir` | the agent row's setting |
| `readOnly` (how read-only roles are enforced) | `exclude` | `permission` | `deny-list` | `none` |
| `mode(role)` (ACP session mode) | none | none | `bypassPermissions` | none |
| `env(role)` | none | read-only roles: `OPENCODE_CONFIG_CONTENT` = `{"permission":{"edit":"ask"}}` | none | none |
| `sessionMeta(req)` | `_meta.piAcp` as today | none | `_meta.claudeCode.options.disallowedTools` = mapped excluded tools, when any | none |

`runtimeReport` stays (none of the four reports one yet). Fields are plain data or pure functions of the role and request, so profile tests need no process. Alternative: a class hierarchy per agent; rejected, a record keeps every agent difference visible in one table and matches #42 D4.

**D2. Profile selection.** `profileFor(agent: { command, args })` replaces `profileFor(command)`. It takes the command's file name; when that is a package runner (`npx`, `bunx`, `pnpx`), it takes the first argument not starting with `-`, without version suffix or scope (runner flags taking a value, like `npx --package x`, are not supported; such agents fall to `default`). Then `pi-acp` → pi, `opencode` or `ocd` → opencode, `claude-agent-acp` → claude, else default. The legacy `claude-code-acp` is not mapped: it reports another name and predates the options this profile sends. `#checkName` warns when `initialize` reports a name outside the chosen profile's `reportedNames` (the default profile never warns). The adapter and the pool both call `profiles.forAgent(agent)`, so one function decides; the adapter gets it as a dependency instead of importing `profileFor`. No `model-pools` schema change (an explicit profile column can come with #58).

**D3. Claude tool names.** The pool's excluded tools are generic (`edit`, `write`) plus names the MCP library denies. The claude profile maps `edit` → `Edit`, `MultiEdit`, `NotebookEdit`, `write` → `Write`, and passes every other name unchanged (MCP library names are already the runtime's own). The list goes to `disallowedTools`, a Claude Code permission rule of the whole process, so claude's own subagents are bound too. Alternative: `tools` (an allowlist); rejected for the reason of #42 D9 (an allowlist disables runtime tools never reported).

**D4. Session mode.** `session/new`, `session/resume` and `session/load` answers carry `modes` (`currentModeId`, `availableModes`); the v1 decoder reads them into `OpenedSession.mode`. After attaching, and before model and effort, the runtime sends `session/set_mode` when the profile names a mode for the role and it differs from the current one; on resume it is sent again (an agent may restore another mode). A mode the agent does not offer (claude offers no `bypassPermissions` when run as root without `IS_SANDBOX`) keeps the current mode and emits a `warning` naming the mode; the session still opens, and the permission policy answers whatever the agent then asks. Alternative: `_meta.claudeCode.options.permissionMode`; rejected, the adapter resolves its own initial mode after reading options, and `session/set_mode` is plain ACP.

**D5. Claude read-only uses bypass too.** Read-only claude sessions run in `bypassPermissions` with the deny list, not in mode `default`. In `default` every shell call becomes a permission request, and shell requests carry no location, so the policy denies them (`no-location`) and a reviewer could not run tests. The deny list is the guard; the brainstorm's table was revised accordingly.

**D6. opencode read-only.** The profile's environment for read-only roles sets `OPENCODE_CONFIG_CONTENT` so edits ask; opencode reports `patch`, `edit` and `write` as kind `edit` with the file as location, so the existing policy denies them with `role-read-only` and records the answer. Shell stays as opencode's default (pi keeps `bash` for read-only roles too). Writing roles get no override: opencode does not ask inside the worktree, and its `external_directory` rule asks for paths outside it, which the policy denies. A daemon `OPENCODE_CONFIG_CONTENT` is replaced for read-only sessions, not merged; the replacement is logged at debug with the variable name only, never a value. The profile environment is applied after `agentEnv` (`acp/env.ts`), so it wins over the daemon's.

**D7. Read-only eligibility.** `decideLaunch` (`server/launch-decision.ts`) drops candidates whose agent's profile has `readOnly: "none"` when the role is `shaping`, `scout`, `reviewer` or `verifier`. The pool already holds `pools.listAgents()` and `profiles.forAgent`. When the drop removes candidates, the first launch attempt adds one `warning` activity row naming the agents left out (`agent <id> cannot run read-only roles`), remembered on the live launch state so retries while waiting do not repeat it; when nothing is left the session stays `pending` as today. Alternative: filter in `model-pools` `candidates()`; rejected, profiles belong to `session-pool` and `model-pools` must not depend on it.

**D8. Skill delivery.** `assemble` passes `profile.skillDelivery ?? agent.skillDelivery` (`default` has none, so unknown agents keep the row's method, which revises the brainstorm's "delivery `inline`" for `default`) to `skills.prepareSession` and uses the same value for the inline preamble. A known agent's method is a fact about the agent, not a user choice; the row's value still serves unknown agents. opencode reads `.agents/skills` and `.claude/skills`, both in `skill-library`'s `LINK_DIRS`.

**D9. opencode data folder is not isolated.** The brainstorm proposed a livespec data directory for opencode/ocd. Rejected in design: opencode keeps provider logins (`auth.json`) in the same data folder, so an isolated folder would sign every session out; ocd's README states it uses opencode's folder by design. The user's choice of binary is the user's setup (Key Decision 11). The docs note that ocd migrates the shared folder.

**D10. Fixtures and the fake agent.** Recorded answers live in typed fake-agent builders `packages/session-pool/src/testing/fixtures/{opencode,claude}.ts` (`(dir) => Partial<FakeAcpScenario>`: `initialize`, `session/new`, one permission request, one prompt answer), trimmed to the fields the client reads (model list cut to a few values); revised from JSON files during plan review so the fake's own schema types them. The fake ACP agent (`testing/fake-acp-agent.ts`) gains `modes` in its scenario and a `session/set_mode` handler, and a scenario can be built from a fixture, so profile tests run the real adapter against recorded data.

**D11. Smoke tests.** `packages/session-pool/src/acp/smoke/agents.smoke.test.ts` runs per agent only when `SMOKE_<AGENT>_COMMAND` (full command line) and `SMOKE_<AGENT>_MODEL` are set and the binary resolves; otherwise each test is skipped with the reason. It drives `createAcpAgentSessions` with `bunSpawner` in a temp git worktree: create, one turn, dispose the adapter, resume on a new adapter, one more turn, usage input > 0, and a reviewer session asked to write a file (no file; for opencode a `permission` update `denied` / `role-read-only`). It stays in `bun run test` and skips there (CI sets no opt-in), following the repo's `test.skipIf` pattern; a `test:smoke` script runs just that file. Real turns cost tokens and need logins, which CI does not have. The change has no user-facing UI scenario, so no user journey is added.

## Risks / Trade-offs

- [Writing roles can write outside the worktree unrecorded] → accepted by the owner; agents cannot push; docs say so.
- [Read-only roles keep shell on every agent (pi, claude, opencode), so files can change through shell] → per the workbench design's built-in tools per role; role prompts limit shell to reading and tests; documented in `packages/session-pool/README.md` (final-review ruling). A later change may add `Bash` to claude's deny list for read-only roles.
- [Upstream changes names, modes or option ids] → `#checkName` warns, a missing mode warns, fixture tests pin today's shapes; smoke tests catch drift when run.
- [`bypassPermissions` unavailable as root, or `session/set_mode` failing] → warning, session runs in the agent's mode with the policy answering. In claude's `auto` mode shell requests carry no location, so the policy denies them and implementers cannot run commands; expected, documented (run the daemon as a normal user or set `IS_SANDBOX`).
- [A user's opencode config overrides `permission.edit` more specifically (per-path rules)] → `OPENCODE_CONFIG_CONTENT` has the highest precedence; the smoke test's reviewer case checks it against the user's real config.
- [ocd lags upstream] → profile matches both binaries; the user picks.
- [claude-agent-acp is heavy per session (Node + Claude Code CLI)] → known; own adapter only if measured need.

## Migration Plan

No data migration. Existing `pi-acp` agents keep the `pi` profile and behave as before. Agents previously on `default` that are opencode or claude get their profile on the next session; running sessions keep their process until closed. Rollback: revert the change; stored sessions resume with the old default profile.

## Open Questions

- claude's permission option kinds are not recorded yet (it never asked in `bypassPermissions`); the smoke test records them if a request arrives.
