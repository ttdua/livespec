# Verification Report

**Change**: `ui-settings-pools`
**Verified at**: `2026-12-25 13:15`
**Iteration**: `2`
**Verifier**: parent agent (test runs, spot checks, decision) with `superspec.verifier` (read-only code evidence for checks 3 to 5)

Paths: `S` = `apps/web/src/lib/features/settings`, `F` = `apps/web/src/lib/features/dev-fixture`, `MP` = `packages/model-pools/src`.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
$ openspec validate ui-settings-pools --strict
Change 'ui-settings-pools' is valid   (exit 0)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 28 ticked, 0 open.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence
- [x] REMOVED: not applicable, none
- [x] RENAMED: not applicable, none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Pools page | ADDED | Pass | `S/components/PoolsPage.svelte:10` |
| Runtime list | ADDED | Pass | `S/server/worker-pool.service.ts:143`, `S/components/RuntimeAddForm.svelte:25` |
| Runtime check | ADDED | Pass | `S/server/worker-pool.service.ts:130`, `S/components/RuntimeRow.svelte:36` |
| Runtime settings | ADDED | Pass | `S/server/worker-pool.service.ts:181`, `S/schemas/worker-pool.schema.ts:69` |
| Runtime switch | ADDED | Pass | `S/server/worker-pool.service.ts:190` |
| Worker model list | ADDED | Pass | `S/server/worker-pool.service.ts:83`, `S/components/WorkerModelRow.svelte:16` |
| Worker model edits | ADDED | Pass | `S/domain/worker-pool.ts:56`, `S/components/WorkerModelForm.svelte:19` |
| Worker model validation | ADDED | Pass | `S/schemas/worker-pool.schema.ts:90`, `S/components/ScoreFields.svelte:18` |
| Orchestrator providers | ADDED | Pass | `S/server/orchestrator-providers.service.ts:104`, `S/components/ProviderForm.svelte` |
| Provider keys in the settings | ADDED | Pass; the known gap is #408 | `S/hooks/origin-guard.ts:45`, `S/components/ProviderForm.svelte:104` |
| Hidden provider keys | ADDED | Pass | `S/server/orchestrator-providers.service.ts:145` |
| Orchestrator pool models | ADDED | Pass | `S/domain/providers.ts:30`, `S/components/DiscoveredModels.svelte` |
| Decider entries | ADDED | Pass | `S/server/deciders.service.ts:14`, `S/components/DecidersSection.svelte:22` |
| Decider strategy | ADDED | Pass | `S/server/deciders.service.ts:58`, `S/components/StrategyForm.svelte:19` |
| Reviewer independence | ADDED | Pass | `S/remote/app-settings.remote.ts:44` |
| Project models | ADDED | Pass | `S/components/ProjectModelsSection.svelte:19`, `S/remote/project-settings.remote.ts:72` |
| Pools stay current | ADDED | Pass | `S/server/pools-stamps.ts:18`, `S/hooks/use-pools-live.svelte.ts:10` |
| Own edits cost one request | ADDED | Pass | `S/hooks/pool-mutations.ts:13`, `S/hooks/use-app-settings-follow.svelte.ts:17` |
| Pools remote functions | ADDED | Pass | `S/remote/worker-pool.remote.ts:39`, `S/remote/deciders.remote.ts:24` |
| Pools dev fixture | ADDED | Pass | `F/server/fixture-probe.ts`, `F/server/pools-reset.ts:44` |
| Worker agents | MODIFIED | Pass | `validateAgentPatch` in `MP/domain/validate-agent.ts` |
| Check outcome | MODIFIED | Pass | `check` in `MP/server/pools/agent-pool.ts` |
| Orchestrator provider remote functions | MODIFIED | Pass | `S/remote/orchestrator-providers.remote.ts:37` |
| Settings areas | MODIFIED | Pass | `S/components/SettingsLayout.svelte:18`, `S/domain/settings-pages.ts:2` |
| Seeding outside the agent | MODIFIED | Pass | `tests/repo/journeys-check.ts:24` |

The five MODIFIED requirements were compared with `openspec/specs/` as it is after both merges of `main`. No clause or scenario is lost by accident; *Settings areas* keeps the section `Writable folders` that `main` added.

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test commands were run fresh in this step, at `6f9da887`, which holds `main` up to `4e23d4d4`

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | unit 11050 pass, 4 skip (opt-in agent smoke tests), 0 fail; lint, Rust, Go and web build pass |
| `task e2e` (strict replay) | 0 | 254 technical checks and 268 journeys pass, 0 fail |
| `task test:os` | 0 | 35 pass, 2 skip, 0 fail |

The 105 scenarios of the five delta specs each have a test. The table "Scenario → test" in `plan.md` names them for `ui-settings-pools`; for the MODIFIED requirements:

| Scenarios | Test |
|---|---|
| Worker agents (4) | "worker agents" in `packages/model-pools/tests/server/model-pools.test.ts` |
| Check outcome (5) | `packages/model-pools/tests/server/model-pools.test.ts`; four older ones in `acp-probe.test.ts`, on the probe result |
| Orchestrator provider remote functions (4) | `tests/e2e/settings-pools.check.ts` ("Key form never echoes the key", "Discovery changes nothing and a refusal answers 400"), `tests/journeys/settings-providers.journey.ts`, `tests/web/settings/orchestrator-providers.service.test.ts` |
| Settings areas (4) | `tests/journeys/settings-areas.journey.ts`, `tests/e2e/settings.check.ts` |
| Seeding outside the agent (8) | `tests/repo/journeys.test.ts`, `tests/journeys/connections-projects.journey.ts` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D17 match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Contracts | Result | Compared with |
|---|---|---|
| `validateAgentPatch`, `sameCommandLine` | Matched | `MP/domain/validate-agent.ts` |
| `isStale` | Matched | `apps/web/src/lib/shared/domain/stamp.ts` |
| `UnusedReason`, `notUsedReason`, `ModelValues`, `modelPatchOf`, `SCORED_TAGS` | Matched | `S/domain/worker-pool.ts` |
| `originChanged` | Matched with its recorded deviation | `S/domain/provider-origin.ts:8` |
| `runtimeIssues`, `modelIssues`, `deciderIssues`, `FormIssue`, `refuseUnlessGone` | Matched | `S/domain/messages.ts`, `S/remote/invalid-issues.ts` |
| Form schemas: `fields.ts`, runtime, model, decider, project models, reviewer independence | Matched | `S/schemas/` |
| `saveProvider`, `OrchestratorProvidersView` | Matched with the recorded deviation | `S/server/orchestrator-providers.service.ts` |
| `PoolsStamps`, `PoolsStampsToken` | Matched | `S/server/pools-stamps.ts`, `tokens.ts`, `wire.ts` |
| `WorkerPoolView`, `WorkerRuntimeView`, `ModelView`, `WorkerPoolDeps`, worker pool service | Matched | `S/server/worker-pool.service.ts` |
| Deciders service | Matched | `S/server/deciders.service.ts` |
| `ProjectSettingsView.project` | Matched | `S/server/project-settings.service.ts` |
| `worker-pool.remote.ts`, `deciders.remote.ts`, `saveProjectModels`, `saveReviewerIndependence` | Matched | `S/remote/` |
| Settings routes, `SETTINGS_PAGES` | Matched | `apps/web/src/routes/settings/`, `S/domain/settings-pages.ts` |
| `UiAdapters`, `SettingsDecorators` | Matched | `apps/web/src/lib/server/composition/` |
| `seedPools`, `scorePoolModel`, `resetStoredFixture` | Matched | `F/schemas/`, `F/remote/`, `F/server/` |

Every entry under "Contract deviations" in `apply.md` was found in the code.

**Drift warnings** (non-blocking): None.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `4e23d4d4..6f9da887`, 63 commits, before the commit of this report. The branch is level with `origin/main`.

---

## Issues

### CRITICAL

None.

### WARNING

None.

### SUGGESTION

- **S1.** The purpose of `openspec/specs/ui-settings-library/spec.md` still describes one settings page with three tabs. A delta cannot change it. Update it when the specs are synced at archive.
- **S2.** Commit `6f9da887` (three checks, one shared schema) was written after the last review. Read it in the review of the pull request.

### Closed since iteration 1

| Item | Evidence |
|---|---|
| W1 stale project models | "Stale project models are refused" in `tests/e2e/settings.check.ts` |
| W2 key form for a removed provider | "Key form never echoes the key" in `tests/e2e/settings-pools.check.ts` |
| W3 actor of two scenarios | `specs/ui-settings-pools/spec.md`: "the user saves …"; `plan.md` names both journeys |
| W4 disabled agent | "Agent is edited" in `model-pools.test.ts` checks the agent again before it disables it |
| W5 merge with `main` | merges `cff6946b` and `054bf46a`, tested by the runs above |
| S1 to S4 | "A new scheme asks about the key, a new path does not", "Add runtime says Checking while the answer is out", the delta for `orchestrator-providers`, the table in `plan.md` |
| S5 purpose of a living spec | open, S1 above |

### Tracked elsewhere

#408 to #412, listed under "Left open" in `apply.md`. The owner approved them and the two native actions on 2026-12-25.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: no critical issue and no warning; two suggestions remain
- [ ] FAIL

**Next step**: `/opsx-continue` in this worktree for the finalize artifact.
