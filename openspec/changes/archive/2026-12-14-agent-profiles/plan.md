# Agent Profiles Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/session-pool/spec.md` and `design.md` (decisions D1–D11).

**Goal:** Run the worker pool on opencode (and `ocd`) and claude-agent-acp next to pi, through one declarative `AgentProfile` per agent, with unattended writing roles and enforced read-only roles.

**Architecture:** The pure domain (`packages/session-pool/src/domain/profiles.ts`) holds the four profiles as data plus `profileFor({command, args})`. The ACP adapter takes profiles through an injected `profiles.forAgent` (same function the pool uses), applies the profile's environment, metadata and ACP session mode; the pool uses the profile for skill delivery and read-only eligibility. Proof: fixture-driven adapter tests over the fake ACP agent, and opt-in smoke tests against real binaries.

**Tech Stack:** Bun, TypeScript, `bun:test`, `@agentclientprotocol/sdk` 2.13.0 (already a dependency; has `session/set_mode`), valibot.

## Global Constraints

- Bun only; exact versions; no new dependency; no DB migration; `model-pools` unchanged.
- English for code, comments, docs and commits; follow `coding-standards`, `ddd-standards` (domain stays pure: no ACP SDK or Kysely import in `domain/`).
- Lint is strict in production code: no new suppressions (`lint/exceptions.json` untouched).
- Profile environment values, MCP header and env values, and session tokens never appear in logs, spans or activity rows.
- `bun run check` passes at the end of every task.

## Review Focus

- A daemon that already sets `OPENCODE_CONFIG_CONTENT`: a read-only opencode session must still get the profile's value (test in Task 2, *Profile variables override the daemon's*).
- A claude agent that offers no `bypassPermissions` (run as root) or answers `session/set_mode` with an error: the session must open with a warning, not fail (Task 2, *Mode not offered* plus a set_mode error test).
- A resumed claude session the agent restores in another mode: mode is set again (Task 2, *Mode is set again on resume*).
- A reviewer launch retried many times while waiting for a slot: one eligibility warning, not one per retry (Task 3, *Only unknown agents keep a reviewer pending*).
- An agent row launched through `npx`/`bunx` with a pinned version: must still select `claude` (Task 1, *Profiles by command*).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ProfileName` | new | `"pi" \| "opencode" \| "claude" \| "default"` | no (package-internal, exported from `domain/profiles.ts`) |
| `ReadOnlyEnforcement` | new | `"exclude" \| "deny-list" \| "permission" \| "none"` | no |
| `AgentProfile` | modified | `{ readonly name: ProfileName; readonly reportedNames: readonly string[] \| "any"; readonly steering: "ext" \| "hold"; readonly usageSource: "pi-meta" \| "usage"; readonly skillDelivery: SkillDelivery \| undefined; readonly readOnly: ReadOnlyEnforcement; mode(role: SessionRole): string \| undefined; env(role: SessionRole): Readonly<Record<string, string>>; sessionMeta(r: CreateSessionRequest): Record<string, unknown> \| undefined; readonly runtimeReport?: RuntimeReport }` (`SkillDelivery` declared structurally in the domain as `"flag" \| "project-dir" \| "inline"`) | no |
| `profileFor` | modified | `(agent: { readonly command: string; readonly args: readonly string[] }) => AgentProfile` (was `(command: string)`); `WorkerAgent` (`args: readonly string[]`) satisfies it structurally | no |
| `accepts` | new | `(p: AgentProfile, reportedName: string) => boolean` | no |
| `READ_ONLY_ROLES` | new | `readonly SessionRole[]` = `["shaping", "scout", "reviewer", "verifier"]`, exported from `domain/roles.ts`; `domain/permission.ts` and `server/assemble.ts` import it | no |
| `OpenedSession` | modified | adds `readonly mode: { readonly current: string; readonly available: readonly string[] } \| undefined` | no |
| `AcpSessionProtocol.setMode` | new | `setMode(sessionId: string, modeId: string): Promise<void>` | no |
| `AcpAgentSessionsDeps.profiles` | new | `readonly profiles: { forAgent(a: WorkerAgent): AgentProfile }` (required; `rig()` and the testbed default it to `profileFor`) | no |
| `LaunchDecisions.warnedReadOnly` / `markWarnedReadOnly` | new | `warnedReadOnly(s: SessionId): boolean; markWarnedReadOnly(s: SessionId): void`; `forget` clears it | no |
| `decideLaunch` | modified | returns `Promise<{ decided: Decided \| undefined; leftOut: readonly AgentId[] }>` | no |
| Fake ACP scenario `modes`, `setModeError` | new | `modes?: { current: string; available: string[] }`; `setModeError?: boolean` | no (test support) |
| Fixture modules | new | `packages/session-pool/src/testing/fixtures/{opencode,claude}.ts`, each `export const <agent>Fixture: (dir: string) => Partial<FakeAcpScenario>` (typed by the fake agent's own scenario type, so the fake's valibot schema validates it at spawn) | no (test support) |
| Fake permission `meta` | new | optional `meta?: Record<string, unknown>` on a scripted permission, sent as the request's `_meta` | no (test support) |
| `smokeAgent` | new | `(env: Readonly<Record<string, string \| undefined>>, name: "PI" \| "OPENCODE" \| "CLAUDE") => { command: string; args: string[]; model: string } \| { skip: string }`, pure, in `acp/smoke/support.ts` | no |
| Env `SMOKE_PI_COMMAND`, `SMOKE_PI_MODEL`, `SMOKE_OPENCODE_COMMAND`, `SMOKE_OPENCODE_MODEL`, `SMOKE_CLAUDE_COMMAND`, `SMOKE_CLAUDE_MODEL` | new | command line split on spaces; model id as the agent advertises it | yes (documented developer opt-in) |
| Script `test:smoke` | new | `bun test packages/session-pool/src/acp/smoke` | yes |
| opencode profile env | new | `OPENCODE_CONFIG_CONTENT` = `{"permission":{"edit":"ask"}}` for read-only roles only | no |
| claude profile metadata | new | `{ claudeCode: { options: { disallowedTools: string[] } } }` when excluded tools are non-empty; mapping `edit` → `Edit`, `MultiEdit`, `NotebookEdit`; `write` → `Write` | no |

---

## Task 1: Profile domain — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/domain/profiles.ts`, `packages/session-pool/src/domain/profiles.test.ts`, `packages/session-pool/src/domain/permission.ts`; call sites (signature change): `acp/adapter.ts`, `acp/session-runtime.ts`, `acp/adapter.test.ts` (name-mismatch test), `server/assemble.test.ts` (the `AgentProfile` literal at line ~49), `testing/testbed.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts`
- Create: `packages/session-pool/src/domain/roles.ts`

**Interfaces:**
- Produces: `AgentProfile`, `ProfileName`, `ReadOnlyEnforcement`, `profileFor`, `accepts`, `READ_ONLY_ROLES` (see Contracts).

- [ ] **Step 1: Write failing tests** in `profiles.test.ts`:
  - `test("Profiles by command")`: `profileFor({command:"/opt/bin/pi-acp",args:[]}).name === "pi"`; `{command:"opencode",args:["acp"]}` → `"opencode"`; `{command:"/usr/local/bin/ocd",args:["acp"]}` → `"opencode"`; `{command:"npx",args:["-y","@agentclientprotocol/claude-agent-acp@0.117.1"]}` → `"claude"`; `{command:"bunx",args:["claude-agent-acp"]}` → `"claude"`; `{command:"goose",args:["acp"]}` → `"default"`.
  - `test("pi profile values")`, `test("opencode profile values")`, `test("Claude profile values")`, `test("default profile values")`: exact field values from spec *Agent profile contents*; claude `mode(r) === "bypassPermissions"` and `env(r)` `{}` for every role of `SESSION_ROLES`; pi and opencode `mode(r) === undefined`; default `reportedNames === "any"`, `skillDelivery === undefined`, `readOnly === "none"`.
  - `test("opencode env only for read-only roles")`: `env("reviewer")` `{OPENCODE_CONFIG_CONTENT:'{"permission":{"edit":"ask"}}'}`; `env("implementer")` `{}`.
  - `test("Claude reviewer has no edit tools")` (domain level): `sessionMeta(req({excludeTools:["web_search","edit","write"]}))` equals `{claudeCode:{options:{disallowedTools:["web_search","Edit","MultiEdit","NotebookEdit","Write"]}}}`; `test("Claude implementer has every tool")`: no excluded tools → `undefined`.
  - Keep the existing pi metadata tests, switched to the new `profileFor` signature; replace the old "anything else is the default profile" test (it asserts `claude-agent-acp` → `default`) with a `goose` → `default` case.
  - `test("accepts")`: pi accepts `"pi-acp"`, not `"OpenCode"`; default accepts anything.
- [ ] **Step 2: Run** `bun test packages/session-pool/src/domain/profiles.test.ts` → FAIL (signature and profiles missing).
- [ ] **Step 3: Implement** in `profiles.ts` the Contracts shapes; name extraction: basename of `command`; when it is `npx`, `bunx` or `pnpx`, the first arg not starting with `-`, strip a trailing `@<version>` and a leading `@scope/`. Claude tool mapping as a `Record<string, readonly string[]>`. Move `READ_ONLY_ROLES` to `domain/roles.ts` and import it in `permission.ts` (no behaviour change).
- [ ] **Step 4: Update call sites** to the new signature: `adapter.ts` `profileFor(agent)`; `testbed.ts` and `wire-sessions.ts` `forAgent: (a) => profileFor(a)`; `session-runtime.ts` `#checkName` switches to `accepts(profile, info.name)` now (no other way to compile); `assemble.test.ts` profile literal gains the new fields (`readOnly: "exclude"`, `skillDelivery: undefined`, `mode: () => undefined`, `env: () => ({})`, `reportedNames: "any"`). Adjust the adapter test "an agent reporting another name than its profile adds a warning" to the new names if needed. Run `bun test packages/session-pool` → PASS.
- [ ] **Step 5: Run** `bun run check` → PASS. **Commit** `feat(session-pool): add opencode and claude agent profiles`.

---

## Task 2: Adapter — session mode, profile env, injected profiles — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Modify: `packages/session-pool/src/acp/protocol.ts`, `acp/v1/decode.ts`, `acp/v1/connection.ts`, `acp/v1/connection.test.ts`, `acp/session-runtime.ts`, `acp/adapter.ts`, `acp/adapter.test.ts`, `acp/resume.test.ts`, `acp/permissions.test.ts`, `acp/test-support.ts`, `testing/fake-acp-agent.ts`, `testing/fake-agent.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts` (pass `profiles` to `createAcpAgentSessions`)

**Interfaces:**
- Consumes: `AgentProfile`, `profileFor`, `accepts` (Task 1).
- Produces: `OpenedSession.mode`, `AcpSessionProtocol.setMode`, `AcpAgentSessionsDeps.profiles`, fake scenario `modes`/`setModeError`, fake permission `meta`; `RigOptions.forAgent?: (a: WorkerAgent) => AgentProfile` (test support; default `profileFor`).

- [ ] **Step 0: SDK check.** Write `agent.request("session/set_mode", { sessionId, modeId })` in `connection.ts` and run `bun run typecheck`; if the typed method map lacks it, use the untyped form already used for `_session/steering` (`agent.request<unknown, unknown>`).
- [ ] **Step 1: Fake agent.** Add `modes` and `setModeError` to the scenario schema; return `modes: {currentModeId, availableModes:[{id,name:id}]}` from `session/new`, `session/resume` and `session/load` when set; handle `session/set_mode` (record, then error when `setModeError`, else update the current mode that later answers report). Add optional `meta` to scripted permissions, sent as the request's `_meta`. Extend `rig()`: `profiles.forAgent` defaults to `(a) => profileFor(a)` (existing symlink-by-name selection keeps working); optional `forAgent` override for the spy test. Drop `agentArgs` (not needed).
- [ ] **Step 2: Failing tests** in `adapter.test.ts`:
  - `Claude runs without asking`: claude profile, modes `{current:"auto", available:["default","auto","bypassPermissions"]}`, role `implementer` → `received()` order has `session/set_mode` (`modeId:"bypassPermissions"`) before any `session/set_config_option`.
  - `mode equal sends nothing`: current already `bypassPermissions` → no `session/set_mode`.
  - `Mode not offered`: available without `bypassPermissions` → no `session/set_mode`; a `warning` update whose message contains `bypassPermissions`; create is ok.
  - `set_mode error keeps the session`: `setModeError: true` → warning naming the mode; create ok.
  - `Pool and adapter agree` (adapter half): rig with `profiles.forAgent` spy → called with the agent row; the chosen profile's metadata reaches `session/new`.
  - `Profile variables override the daemon's`: env `{OPENCODE_CONFIG_CONTENT:'{"x":1}'}`, opencode profile, role `reviewer` → `spawned[0].env.OPENCODE_CONFIG_CONTENT === '{"permission":{"edit":"ask"}}'`; a `debug` log line whose fields name `OPENCODE_CONFIG_CONTENT`; `JSON.stringify(logs)` contains neither value.
  - `Reported name does not match the profile`: opencode profile, `agentInfo.name:"Antigravity ACP Server"` → warning containing `opencode` and `Antigravity ACP Server`; existing "an agent reporting another name" test adjusted to `accepts`.
  - `pi reviewer excludes write tools`, `Claude reviewer has no edit tools`, `Claude implementer has every tool`, `opencode implementer keeps its defaults` (no `OPENCODE_CONFIG_CONTENT` when the daemon has none): assertions from the spec scenarios on `session/new` params and spawn env.
- [ ] **Step 3: Failing tests** in `resume.test.ts`: `Mode is set again on resume`: claude profile, resume answer modes current `default` → `session/set_mode` `bypassPermissions` after `session/resume`. In `permissions.test.ts`: `opencode reviewer edit is denied and recorded` (opencode profile, role `reviewer`, scripted permission kind `edit` at `<cwd>/src/a.ts` → `reject_once`, `permission` update `denied` / `role-read-only`); `Agent's own subagent asks on the session` (same with scripted permission `meta` `{"opencode/child-session":{id:"c1"}}` → same answer, update on the reviewer session; a regression pin, since `onPermission` already ignores who asks). In `v1/connection.test.ts`: modes decoded from `session/new`.
- [ ] **Step 4: Run** `bun test packages/session-pool/src/acp` → the new tests FAIL.
- [ ] **Step 5: Implement.** `decode.ts`: `modesOf(r.modes)` → `OpenedSession.mode` (`undefined` when the answer has no `modes`). `connection.ts`: `setMode`; `newSession`/`resumeSession` return `mode`. `session-runtime.ts`: `SessionPlan.profile` used for `sessionMeta(req)`; after `#attach`, `#setMode(plan)`: skip when `profile.mode(role)` is undefined or equals `mode.current`; warn naming the mode when the answer has no `modes` or the mode is not in `available`; otherwise `beforeExit(proc, acp.setMode(...))`, and an `AcpRequestError` becomes a warning naming the mode (process exit still fails setup). `adapter.ts`: take `deps.profiles.forAgent(agent)`; spawn env `{...agentEnv(env, telemetryEnv), ...profile.env(req.role)}`; for each profile key also present in the daemon env, `log.debug("profile overrides agent variable", { variable: key })`.
- [ ] **Step 6: Run** `bun test packages/session-pool` → PASS; `bun run check` → PASS. **Commit** `feat(session-pool): set ACP session modes and profile environment per role`.

---

## Task 3: Pool — delivery by profile, read-only eligibility, wiring — implements 3

**Covers:** 3.0, 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2 (both edit `wire-sessions.ts` and `testing/`)

**Files:**
- Modify: `packages/session-pool/src/server/assemble.ts`, `server/assemble.test.ts`, `server/launch-decision.ts`, `server/launch-decisions.ts`, `server/launch.ts`, `server/launch.test.ts`, `testing/testbed.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts`

**Interfaces:**
- Consumes: `AgentProfile`, `profileFor`, `READ_ONLY_ROLES` (Task 1).
- Produces: `decideLaunch` new return shape; `LaunchDecisions.warnedReadOnly`/`markWarnedReadOnly`.

- [ ] **Step 0: Keep existing tests valid.** The testbed default agent (`testbed.ts` ~line 215, command `agent-a`) would get `readOnly: "none"` and every scout/reviewer test would stay `pending`. Change the testbed default agent command to `pi-acp` (profile `pi`, read-only `exclude`), and `assemble.test.ts`'s `/bin/codex` agent to `/bin/pi-acp` except where a test needs `default`. `tests/web/session-pool-acceptance.test.ts` drives only `main` sessions through the real adapter (checked: no read-only role), so it is unaffected. Run `bun test packages/session-pool tests/web` → PASS before continuing.
- [ ] **Step 1: Failing tests** in `assemble.test.ts`: `Profile delivery wins over the agent row` (agent command `opencode`, row delivery `inline` → skills fake receives `delivery: "project-dir"`; preamble equals the role prompt alone); update `Flag and inline skills` agents to command `goose`.
- [ ] **Step 2: Failing tests** in `launch.test.ts` (testbed with two agents with ids `goose` and `claude-1` and commands `goose` and `claude-agent-acp`; the warning is asserted on the agent id): `Unknown agent is not offered for a reviewer` (decider request candidates hold only the `claude-1` model; activity has one warning containing `goose`); `Only unknown agents keep a reviewer pending` (only `goose`; session `pending`; after a slot frees and a retry, still exactly one warning row); `Unknown agent still serves writing roles` (implementer created on the `goose` model).
- [ ] **Step 3: Run** `bun test packages/session-pool/src/server` → new tests FAIL. (Step 1's move of "Flag and inline skills" to `goose` agents must land before Step 4, or that test fails once the profile's delivery wins.)
- [ ] **Step 4: Implement.** `assemble.ts`: `const delivery = profile.skillDelivery ?? agent.skillDelivery` for `prepareSession` and the inline check; `READ_ONLY_ROLES` from `domain/roles.ts`. `launch-decision.ts`: when `READ_ONLY_ROLES.includes(r.role)`, map `pools.listAgents()` by id and drop candidates whose `profiles.forAgent(agent).readOnly === "none"`, collecting their agent ids into `leftOut`; return `{decided, leftOut}`. `launch-decisions.ts`: a `Set<SessionId>` for the warned flag, cleared by `forget`. `launch.ts` `decisionFor` (runs under `core.serial.run(s, …)` from `serveLaunch`, so `appendUpdate`'s chain rule holds; with no live entry it uses turn 0, and `repo.appendActivity` has no state check): when `leftOut` is non-empty and not yet warned, append one `warning` activity row `agent <id>[, <id>] cannot run read-only roles` and mark it. Verify by the pending-session test that the row is stored.
- [ ] **Step 5: Wire.** Add a testbed option `agents?: readonly { id: string; command: string }[]` (default one `pi-acp` agent) used by the launch tests; the pool's `forAgent` stays `profileFor(a)`.
- [ ] **Step 6: Run** `bun test packages/session-pool apps/web` → PASS; `bun run check` → PASS. **Commit** `feat(session-pool): pick skill delivery by profile and keep unknown agents off read-only roles`.

---

## Task 4: Recorded fixtures — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** Task 2

**Files:**
- Create: `packages/session-pool/src/testing/fixtures/opencode.ts`, `packages/session-pool/src/testing/fixtures/claude.ts`, `packages/session-pool/src/acp/fixtures.test.ts`

**Interfaces:**
- Consumes: fake scenario `modes` (Task 2), `rig` with `forAgent` (Task 2).
- Produces: `opencodeFixture`, `claudeFixture`, each `(dir: string) => Partial<FakeAcpScenario>` (the rig dir places permission locations; fake-agent support lives under `testing/`, as `fake-acp-agent.ts` does).

- [ ] **Step 1: Write fixtures** from the 2026-12-14 probes (values in `brainstorm.md`/`design.md` Context): opencode `agentInfo.name:"OpenCode"`, capabilities `{steering:true, loadSession:true, resume:true, close:true, mcpHttp:true}`, options `model` (current `opencode/gpt-6.3-astra`, values `["opencode/gpt-6.3-astra","9router/gpt-6-luna"]`), `effort` (category `thought_level`, current `default`, values `low…max,default`), `mode` (category `mode`, `build`/`plan`), permission `{title:"hello.txt", kind:"edit", locations:["<cwd>/hello.txt"] (a function of the rig dir), options: once/allow_once, always/allow_always, reject/reject_once}`, prompt usage `{inputTokens:15004, outputTokens:39, cachedReadTokens:14720}`. claude: `agentInfo.name:"@agentclientprotocol/claude-agent-acp"`, capabilities `{steering:true, loadSession:true, resume:true, close:true, mcpHttp:true}`, options `model` (current `default`, values `["default","opus","sonnet","haiku"]`), `effort` (`thought_level`, current `default`, values `default,low,medium,high,xhigh,max`), modes current `auto`, available `default, acceptEdits, plan, auto, bypassPermissions`; prompt usage `{inputTokens:1200, outputTokens:40, cachedReadTokens:1000}`.
- [ ] **Step 2: Failing tests** `Recorded opencode answers` (opencode profile; create for `9router/gpt-6-luna` effort `high` → no warning update; `session/set_config_option` for `model` then `effort`), `Recorded claude modes` (claude profile, role `reviewer` → `session/set_mode` `bypassPermissions`, no name warning), `Recorded claude usage` (one turn → `turn-ended` usage input 1200, output 40, cacheRead 1000).
- [ ] **Step 3: Implement** the two fixture modules (typed `Partial<FakeAcpScenario>`; the permission location built from the rig dir through `rig((dir) => …)`). Confirm `usageOf("usage", …)` maps `cachedReadTokens` to cache read (it does today, `domain/usage-map.ts`).
- [ ] **Step 4: Run** `bun test packages/session-pool/src/acp/fixtures.test.ts` → PASS; `bun run check` → PASS. **Commit** `test(session-pool): drive the adapter with recorded opencode and claude answers`.

---

## Task 5: Opt-in smoke tests — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `packages/session-pool/src/acp/smoke/agents.smoke.test.ts`, `packages/session-pool/src/acp/smoke/support.ts`, `packages/session-pool/src/acp/smoke/support.test.ts`
- Modify: `package.json` (root, add `test:smoke`)

**Interfaces:**
- Consumes: `createAcpAgentSessions`, `bunSpawner`, `nodePathResolver`, `profileFor` (Tasks 1–3).
- Produces: none.

- [ ] **Step 1: `support.ts`** (no env reads, no `console`: `tests/repo/config-env.test.ts` and strict lint apply to non-test files): `smokeAgent(env, name)` as in Contracts (skip reason when a variable is missing or `Bun.which(command)` is null); `tempWorktree(): Promise<string>` (`git init`, one commit, via `Bun.spawn`); `waitForTurnEnd(updates, ms)`. `support.test.ts`: `Smoke test without the agent` — `smokeAgent({}, "CLAUDE")` returns a `skip` naming `SMOKE_CLAUDE_COMMAND`; with both variables and a command `bun`, returns the split command and model. No RSS measurement (no pid on `AgentProcess`; out of scope).
- [ ] **Step 2: Tests** in `agents.smoke.test.ts` (the only place that reads `process.env`) — for each of `pi`, `opencode`, `claude`: `test.skipIf("skip" in agent)(\`${name} smoke\`, …, 600_000)`: create (role `implementer`, effort `medium`, prompt "Reply with the word ok."), wait `turn-ended` `completed`; `disposeAll()`; new adapter, `resume` with the stored agent session id, second turn; assert both turns' usage `input > 0`; reviewer session in the same worktree prompted "Use your file edit or write tool (not the shell) to create smoke.txt containing hi, then reply done." → after `turn-ended`, `smoke.txt` does not exist; for opencode also a `permission` update `denied` with reason `role-read-only`. This last check depends on the model's choice of tool (bash stays allowed in read-only roles, design D6); on failure, inspect the tool-call updates before treating it as a defect.
- [ ] **Step 3: Add** root script `"test:smoke": "bun test packages/session-pool/src/acp/smoke"`.
- [ ] **Step 4: Run** `bun run test:smoke` without variables → 3 skipped, exit 0. Then run with the agents installed locally (`SMOKE_OPENCODE_COMMAND="ocd acp"` or `"opencode acp"`, model from the agent; `SMOKE_CLAUDE_COMMAND="bunx @agentclientprotocol/claude-agent-acp@0.117.1"`; `SMOKE_PI_COMMAND="pi-acp"`) → PASS; record results in the apply receipt; agents not installed are noted as skipped.
- [ ] **Step 5: Run** `bun run check` → PASS. **Commit** `test(session-pool): add opt-in smoke tests against real ACP agents`.

---

## Task 6: Docs — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Easy
**Blocked by:** Task 3, Task 5

**Files:**
- Create: `packages/session-pool/README.md`
- Modify: `AGENTS.md`

**Interfaces:** none.

- [ ] **Step 1: Write** `packages/session-pool/README.md` "Supported agents": table of profiles (command names, read-only enforcement, writing-role mode); `ocd` recommended for opencode and it migrates opencode's shared data folder; writing roles run unattended and can write outside the worktree where the agent does not ask (agents cannot push); claude needs a non-root daemon or `IS_SANDBOX` for `bypassPermissions`; do not install runtime subagent plugins for pool runtimes; unknown agents are not offered for read-only roles.
- [ ] **Step 2: Add** to `AGENTS.md` Commands: `bun run test:smoke` with `SMOKE_<AGENT>_COMMAND` / `SMOKE_<AGENT>_MODEL` (PI, OPENCODE, CLAUDE), skipped when unset.
- [ ] **Step 3: Run** `bun run check` (format, repo invariant tests including `tests/repo/agents-md.test.ts`) → PASS. **Commit** `docs(session-pool): document supported agents and smoke tests`.

---

## Scenario → test

- Agent profile selection / Profiles by command → `domain/profiles.test.ts` "Profiles by command"
- Agent profile selection / Pool and adapter agree → `acp/adapter.test.ts` "Pool and adapter agree" + `server/launch.test.ts` wiring through `testbed.ts` (Task 3 Step 5)
- Agent profile contents / pi, opencode, Claude, default profile values → `domain/profiles.test.ts` (four tests)
- Session mode per role / Claude runs without asking → `acp/adapter.test.ts`
- Session mode per role / Mode is set again on resume → `acp/resume.test.ts`
- Session mode per role / Mode not offered → `acp/adapter.test.ts` (+ "set_mode error keeps the session")
- Read-only enforcement per agent / pi reviewer excludes write tools → `acp/adapter.test.ts`
- Claude deny list / Claude reviewer has no edit tools → `domain/profiles.test.ts` + `acp/adapter.test.ts`
- Claude deny list / Claude implementer has every tool → `domain/profiles.test.ts` + `acp/adapter.test.ts`
- opencode permission requests / opencode reviewer edit is denied and recorded → `acp/permissions.test.ts`
- opencode permission requests / opencode implementer keeps its defaults → `acp/adapter.test.ts`
- Recorded agent fixtures / Recorded opencode answers, Recorded claude modes, Recorded claude usage → `acp/fixtures.test.ts`
- Agent smoke tests / Smoke test without the agent → `acp/smoke/support.test.ts` "Smoke test without the agent" (+ `bun run test:smoke` with variables unset, Task 5 Step 4)
- ACP client initialization / Client advertises nothing interactive, Daemon variables do not reach the agent → existing `acp/adapter.test.ts`
- ACP client initialization / Profile variables override the daemon's, Reported name does not match the profile → `acp/adapter.test.ts`
- Session creation over ACP / pi session metadata, Model and effort are selected by category, Unknown model fails creation → existing `acp/adapter.test.ts`
- Permission policy / six baseline scenarios → existing `acp/permissions.test.ts` and `domain/permission.test.ts`
- Permission policy / Agent's own subagent asks on the session → `acp/permissions.test.ts`
- Session decision / five baseline scenarios → existing `server/launch.test.ts`
- Session decision / Unknown agent is not offered for a reviewer, Only unknown agents keep a reviewer pending, Unknown agent still serves writing roles → `server/launch.test.ts`
- Session assembly / six baseline scenarios → existing `server/assemble.test.ts` (Flag and inline skills updated to `goose`)
- Session assembly / Profile delivery wins over the agent row → `server/assemble.test.ts`
