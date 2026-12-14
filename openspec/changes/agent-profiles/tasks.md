## 1. Profile domain: shape, selection and the four profiles

Blocked by: none

- [x] 1.1 Test first in `packages/session-pool/src/domain/profiles.test.ts`: selection by command and args (scenario *Profiles by command*: `pi-acp` path, `opencode acp`, `ocd`, `npx -y @agentclientprotocol/claude-agent-acp@0.117.1`, `bunx claude-agent-acp`, `goose`), and the values of each profile (scenarios *pi/opencode/Claude/default profile values*).
- [x] 1.2 Extend `AgentProfile` in `packages/session-pool/src/domain/profiles.ts` with `reportedNames`, `skillDelivery`, `readOnly`, `mode(role)`, `env(role)` and role-aware `sessionMeta`; change `profileFor` to take `{ command, args }` (design D1, D2).
- [x] 1.3 Add the `opencode` and `claude` profiles and the read-only roles constant shared with `server/assemble.ts`; claude metadata maps excluded tools to Claude Code names (*Claude deny list*); opencode env for read-only roles (*opencode permission requests for read-only roles*).
- [x] 1.4 Add `accepts(profile, reportedName)` for the name check (default accepts any) and test it.

## 2. ACP session mode and profile environment in the adapter

Blocked by: 1

- [x] 2.1 Test first in `packages/session-pool/src/acp/v1/connection.test.ts` and `acp/adapter.test.ts`: `modes` decoded from `session/new`, `session/resume` and `session/load`; `session/set_mode` sent before config options (*Claude runs without asking*), again on resume (*Mode is set again on resume*), not sent when equal, warning when not offered or on error (*Mode not offered*).
- [x] 2.2 Add `modes`, a `session/set_mode` handler and an optional permission `meta` to the fake ACP agent (`packages/session-pool/src/testing/fake-acp-agent.ts` scenario schema).
- [x] 2.3 Add `mode` to `OpenedSession` and `setMode` to `AcpSessionProtocol` (`acp/protocol.ts`), implement in `acp/v1/decode.ts` and `acp/v1/connection.ts`, and add the mode step to `LiveSession` (`acp/session-runtime.ts`) between attach and model selection.
- [x] 2.4 Test first, then implement: the adapter takes the profile through an injected `profiles.forAgent` dependency instead of importing `profileFor` (*Pool and adapter agree*); profile env applied over `agentEnv` with a debug log naming only the variable (*Profile variables override the daemon's*); `#checkName` uses `accepts` (*Reported name does not match the profile*).
- [x] 2.5 Adapter tests for metadata per role: *pi reviewer excludes write tools*, *Claude reviewer has no edit tools*, *Claude implementer has every tool*, *opencode reviewer edit is denied and recorded*, *opencode implementer keeps its defaults*, *Agent's own subagent asks on the session*.

## 3. Pool: skill delivery by profile and read-only eligibility

Blocked by: 1, 2

- [ ] 3.0 Point the testbed default agent and `assemble.test.ts` agents at `pi-acp` so existing read-only-role tests stay eligible.
- [ ] 3.1 Test first in `packages/session-pool/src/server/assemble.test.ts`: *Profile delivery wins over the agent row*; adjust *Flag and inline skills* to agents with command `goose`.
- [ ] 3.2 In `server/assemble.ts` use `profile.skillDelivery ?? agent.skillDelivery` for `prepareSession` and the inline preamble; take the read-only roles from the shared constant.
- [ ] 3.3 Test first in `server/launch.test.ts`: *Unknown agent is not offered for a reviewer*, *Only unknown agents keep a reviewer pending* (one warning across retries), *Unknown agent still serves writing roles*.
- [ ] 3.4 In `server/launch-decision.ts` drop candidates whose agent's profile has read-only `none` for read-only roles, using `pools.listAgents()` and `profiles.forAgent`; return the left-out agents; in `server/launch.ts` append the warning once per session (remembered in `LaunchDecisions` next to the kept decision).
- [ ] 3.5 Update `testing/testbed.ts` and `apps/web/src/lib/server/composition/wire-sessions.ts` to wire `profileFor(agent)` with the new signature into both the pool and the ACP adapter.

## 4. Recorded fixtures for opencode and claude

Blocked by: 2

- [ ] 4.1 Add typed fake-agent fixtures `packages/session-pool/src/testing/fixtures/opencode.ts` and `claude.ts` from the 2026-12-14 probes (`initialize`, `session/new` with trimmed model lists, `modes`, one permission request, one prompt answer with usage).
- [ ] 4.2 Fixture tests in `acp/fixtures.test.ts`: *Recorded opencode answers*, *Recorded claude modes*, *Recorded claude usage*.

## 5. Opt-in smoke tests against real agents

Blocked by: 2, 3

- [ ] 5.1 Add `packages/session-pool/src/acp/smoke/support.ts` (pure `smokeAgent(env, name)`, temp worktree helper) with `support.test.ts` (*Smoke test without the agent*), and `agents.smoke.test.ts`: per profile `pi`, `opencode`, `claude`, `test.skipIf` unless `SMOKE_<AGENT>_COMMAND` and `SMOKE_<AGENT>_MODEL` are set and the binary resolves.
- [ ] 5.2 Each smoke test: temp git worktree, create, one turn, dispose the adapter, resume on a new adapter, one turn, usage input > 0, reviewer asked to create a file with its edit tool leaves none (for opencode also a `denied` / `role-read-only` permission update).
- [ ] 5.3 Add the `test:smoke` script to the root `package.json` and run the smoke tests locally for `opencode` (or `ocd`) and `claude` where installed; record results in the apply receipt.

## 6. Docs

Blocked by: 3, 5

- [ ] 6.1 Add a "Supported agents" section to the session-pool package README (create `packages/session-pool/README.md` if absent): the three profiles, `ocd` recommended for opencode and that it migrates opencode's shared data folder, writing roles run unattended and can write outside the worktree, read-only enforcement per agent, running as root disables claude's `bypassPermissions`, and the recommendation not to install runtime subagent plugins for pool runtimes.
- [ ] 6.2 Note in `AGENTS.md` how to run `bun run test:smoke` with the `SMOKE_*` variables.
