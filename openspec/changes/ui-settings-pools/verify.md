# Verification Report

**Change**: `ui-settings-pools`
**Verified at**: `2026-12-25 11:09`
**Iteration**: `1`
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

- [x] Every box is ticked: 28 ticked, 0 open. Each group was sampled and its files exist.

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
| Project models | ADDED | Pass | `S/components/ProjectModelsSection.svelte:19`, `saveProjectModels` in `S/remote/project-settings.remote.ts` |
| Pools stay current | ADDED | Pass | `S/server/pools-stamps.ts:18`, `S/hooks/use-pools-live.svelte.ts:10` |
| Own edits cost one request | ADDED | Pass | `S/hooks/pool-mutations.ts:13`, `S/hooks/use-app-settings-follow.svelte.ts:17` |
| Pools remote functions | ADDED | Pass | `S/remote/worker-pool.remote.ts:39`, `S/remote/deciders.remote.ts:24` |
| Pools dev fixture | ADDED | Pass | `F/server/fixture-probe.ts`, `F/server/pools-reset.ts:44` |
| Worker agents | MODIFIED | Pass | `validateAgentPatch` in `MP/domain/validate-agent.ts` |
| Check outcome | MODIFIED | Pass for the new clause; the unchanged clauses were not read again | `check` in `MP/server/pools/agent-pool.ts` |
| Orchestrator provider remote functions | MODIFIED | Pass, except one wording (S3) | `S/remote/orchestrator-providers.remote.ts:37` |
| Settings areas | MODIFIED | Pass | `S/components/SettingsLayout.svelte:18`, `S/domain/settings-pages.ts:2` |
| Seeding outside the agent | MODIFIED | Pass | `tests/repo/journeys-check.ts:24` |

No clause or scenario of a living spec was lost by accident.

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test; the weaker ones are named below
- [x] The project test commands were run fresh in this step, at `43dedccf`

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | unit 10397 pass, 4 skip (opt-in agent smoke tests), 0 fail; lint, Rust, Go and web build pass |
| `task e2e` (strict replay) | 0 | 236 technical checks and 258 journeys pass, 0 fail |
| `task test:os` | 0 | 16 pass, 1 skip, 0 fail |

The table "Scenario → test" in `plan.md` holds for the 80 scenarios of `ui-settings-pools`; each named test exists. Tests of the 25 scenarios of MODIFIED requirements:

| Scenarios | Test |
|---|---|
| Worker agents (4) | `packages/model-pools/tests/server/model-pools.test.ts:241`, `:269` (W4), `:278`, `:291` |
| Check outcome (5) | `packages/model-pools/tests/server/model-pools.test.ts:331`; four older ones in `acp-probe.test.ts:138` to `:177`, on the probe result |
| Orchestrator provider remote functions (4) | `tests/web/settings/orchestrator-providers.service.test.ts:74`, `:138` (W2), `:156`, `:191` |
| Settings areas (4) | `tests/journeys/settings-areas.journey.ts:14`, `:30`, `:44`; `tests/e2e/settings.check.ts:24` |
| Seeding outside the agent (8) | `tests/repo/journeys.test.ts:274` to `:347`; `tests/journeys/connections-projects.journey.ts:407` |

Tests weaker than their scenario: "Stale project models are refused" (W1), "Key form never echoes the key" (W2), "Agent is edited" (W4), "Weaker scheme asks too" and "Same origin asks nothing" (pure function only), "Invalid model row is named", "Discovery through the command", "Stale reviewer independence" (its message is not asserted).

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

**Drift warnings** (non-blocking): `plan.md` names other tests than the ones that cover three scenarios (S4).

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `7f27f3f9..43dedccf`, 54 commits, before the commit of this report

---

## Issues

### CRITICAL

None.

### WARNING

- **W1. The refusal of stale project models is not tested through this change's code.** `tests/web/settings/project-models.test.ts:54` calls `changeSettings` of the `projects` package. Nothing sends an old version through `saveProjectModels` or asserts its message. Recommendation: add a technical check that saves with an old version, then asserts the message and the unchanged mode.
- **W2. The `gone` answer of the key form is tested only below the form.** `tests/web/settings/orchestrator-providers.service.test.ts:138` uses a stub of the service. Recommendation: add a technical check that sets a key for a provider removed in another tab, and asserts the message, the current list and that no response holds the key.
- **W3. Two journeys cover scenarios that do not name the user as actor.** `tests/journeys/settings-providers.journey.ts:280` and `:302`; `user-journeys` allows journeys only for `WHEN the user …`. Recommendation: reword both scenarios to "the user saves …", because a user does these steps, and name the journeys in the table of `plan.md`.
- **W4. The older test "Agent is edited" no longer proves that disabling works.** `packages/model-pools/tests/server/model-pools.test.ts:269` changes the arguments and disables in one edit. The changed arguments alone now clear the check, so the last assertion passes even if disabling were broken. Recommendation: check the agent again after the change of arguments, then disable it.
- **W5. The merge with `origin/main` was not tested.** `main` is 4 commits ahead (`82a4279d`) and 8 files changed on both sides. A trial merge has no conflict. Recommendation: take in `main`, then run `task check` and `task e2e` before the pull request.

### SUGGESTION

- **S1.** Assert the form behaviour for "Weaker scheme asks too" and "Same origin asks nothing" in a technical check.
- **S2.** No test covers the label "Checking…" while a runtime is added (`S/components/RuntimeAddForm.svelte:54`). Hold the response of `addRuntime` in a check and assert it.
- **S3.** The requirement "Orchestrator provider remote functions" calls a refused discovery a form-level issue, but a `command` answers with status 400 (`S/remote/orchestrator-providers.remote.ts:72`). The wording is older than this change. Correct it in the delta.
- **S4.** Correct the tests named in `plan.md` for "Stale project models are refused", "Journeys need no agent installed" and the four scenarios of the provider remote functions.
- **S5.** The purpose of `openspec/specs/ui-settings-library/spec.md` still describes one page with three tabs. Update it when the specs are synced.

### Tracked elsewhere

The items under "Left open" in `apply.md` now have issues, approved by the owner on 2026-12-25: #408 (keys bound to their origin, including the separate clear and edit), #409 (older forms), #410 (saved messages, the native action for moving a decider), #411 (moves and runtime edits in one step), #412 (stalled model requests while recording). The owner also approved the two native actions in `tests/repo/native-actions.json`.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: no missing requirement and all fresh tests pass; four tests or scenarios need work (W1 to W4), and the merge with `main` is untested (W5)
- [ ] FAIL

**Next step**: fix W1 to W4 if wanted, then `/opsx-continue` in this worktree for the finalize artifact.
