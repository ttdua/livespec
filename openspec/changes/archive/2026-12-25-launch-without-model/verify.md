# Verification Report

**Change**: `launch-without-model`
**Verified at**: `2026-12-25 03:18`
**Iteration**: `1`
**Verifier**: parent session (test runs, cross-checks) with `superspec.verifier` (evidence for sections 1 to 5)

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate launch-without-model --strict
Change 'launch-without-model' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 18 of 18

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | | |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: evidence the baseline behavior is gone
- [x] RENAMED: not applicable, none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| decider-rules: Used tier | ADDED | Pass | `packages/decider/src/rules/tier-walk.ts:11, rules/choose-model.ts:57` |
| decider-rules: Model choice in the used tier | ADDED | Pass | `packages/decider/src/rules/choose-model.ts:69,85` |
| decider-rules: Frontier only by the cut | MODIFIED | Pass | `packages/decider/src/rules/tier-walk.ts:18` |
| decider-rules: Reviewer avoids the implementer's model | MODIFIED | Pass | `packages/decider/src/rules/session.ts:60, rules/choose-model.ts:85` |
| decider-rules: Effort adjustments | MODIFIED | Pass | `packages/decider/src/rules/effort.ts:29,53` |
| decider-rules: Rules session decision | MODIFIED | Pass | `packages/decider/src/rules/session.ts:75` |
| decider-rules: Rules run only without a decider answer | MODIFIED | Pass | `packages/decider/src/fallback.ts:6` |
| decider-system-one: Valid answer is final | MODIFIED | Pass | `packages/decider-system-one/src/server/session-decision.ts:84,167-169` |
| decider-system-one: Risk block | MODIFIED | Pass | `packages/decider-system-one/src/domain/risk-floor.ts:30, server/session-record.ts:92` |
| decider-tier-scoring: Used tier on the decider path | ADDED | Pass | `packages/decider-system-one/src/domain/session-choice.ts:154,169-170` |
| decider-tier-scoring: Answer without a tier to use | ADDED | Pass | `packages/decider-system-one/src/server/session-decision.ts:133,167` |
| decider-tier-scoring: Model inside the tier | MODIFIED | Pass | `packages/decider-system-one/src/domain/session-choice.ts:93` |
| decider-tier-scoring: Visible tier change | MODIFIED | Pass | `packages/decider-system-one/src/server/decision-events.ts:18,67` |
| decider-tier-scoring: No candidate result | MODIFIED | Pass | `packages/decider-system-one/src/server/session-record.ts:121, server/session-decision.ts:168` |
| decider-tuning: Tier window | MODIFIED | Pass | `packages/decider-system-one/src/domain/tuning/samples.ts:56, domain/tuning/launch-decisions.ts:8, store/sqlite-store.ts:65` |
| decider-tuning: Effort window per phase segment | MODIFIED | Pass | `packages/decider-system-one/src/domain/tuning/samples.ts:95` |
| project-settings: Project settings defaults | MODIFIED | Pass | `packages/projects/src/domain/values.ts:37, domain/validate-settings.ts:80` |
| project-settings: Persistence and fakes | MODIFIED | Pass | `packages/projects/src/domain/validate-settings.ts:204, store/rows.ts:31` |
| session-pool: Waiting launches follow changes | ADDED | Pass | `packages/session-pool/src/server/launch-triggers.ts:8, scheduler.ts:91` |
| session-pool: Waiting launch asks once | ADDED | Pass | `packages/session-pool/src/server/launch-decision.ts:132, launch-inputs.ts:37` |
| session-pool: Waiting launch checks its model | ADDED | Pass | `packages/session-pool/src/server/launch.ts:78,98` |
| session-pool: Session decision | MODIFIED | Pass | `packages/session-pool/src/server/launch-decision.ts:100` |
| session-pool: Round four candidates | MODIFIED | Pass | `packages/session-pool/src/server/launch-offer.ts:50, round-four.ts:8` |
| session-pool: Launch blocked listeners | MODIFIED | Pass | `packages/session-pool/src/server/launch-decision.ts:110-119, launch.ts:105` |
| decider-rules: Model choice by rules | REMOVED | Pass | `tierWalk` and `walk` are gone from `choose-model.ts`; `allowTierDown` remains only in the reading of older stored settings (`validate-settings.ts:200-208`) and its tests |
| decider-tier-scoring: Empty tier on the decider path | REMOVED | Pass | `usedTier` and `LOWER_FIRST` are gone; `session-choice.ts:154` uses `reachableTier` |

---

## 4. Scenario Coverage

- [ ] Every scenario maps to a test: 136 of 137; see W1
- [x] The project test command was run fresh in this step

**Test command**: `LIVESPEC_TEST_WORKERS=3 task check` (types, lint, format, unit, Rust and Go tests, web build)
**Result**: exit 0 on the third run: 10283 unit tests pass, 0 fail, 4 opt-in smoke tests skipped. The first two runs failed, each on one known intermittent problem (W3).

| Command | Exit | Result |
|---|---|---|
| `task check`, run 1 | 201 | 3 tests of `crates/pi-acp/tests/steering.rs` timed out after 30 s |
| `task test:rust`, alone | 0 | every suite passes, `steering.rs` 21 of 21 |
| `task check`, run 2 | 201 | 10282 pass, 1 fail: "Restart delivers unread Inputs once" |
| that test, alone | 0 | 25 of 25 runs pass |
| `task check`, run 3 | 0 | 10283 pass, 0 fail |
| `task test:os` | 0 | 16 pass, 0 fail |
| `task e2e` (strict replay) | 0 | technical 216 passed, journeys 206 passed |

The load average was between 140 and 185 on this machine during the runs. All ran on `84f3fb4c`.

| Capability | Scenario | Test | Check |
|---|---|---|---|
| decider-rules | Tier moves down, never to frontier | choose-model.test.ts:37 | asserts the THEN |
| decider-rules | Only frontier candidates outside a frontier cut | choose-model.test.ts:46 | asserts the THEN |
| decider-rules | Empty tier moves up | choose-model.test.ts:50 | asserts the THEN |
| decider-rules | Setting picks the direction | choose-model.test.ts:58 | asserts the THEN |
| decider-rules | Other direction as a last resort | choose-model.test.ts:66 | asserts the THEN |
| decider-rules | Weak fit does not leave the tier | choose-model.test.ts:81 | asserts the THEN |
| decider-rules | Busy tier is not empty | choose-model.test.ts:95 | asserts the THEN |
| decider-rules | Busy target of a move is waited for | choose-model.test.ts:105 | asserts the THEN |
| decider-rules | Best fit in the cut tier | choose-model.test.ts:130 | asserts the THEN |
| decider-rules | Cut gives frontier | choose-model.test.ts:154 | asserts the THEN |
| decider-rules | Nothing reaches the threshold | choose-model.test.ts:159 | asserts the THEN |
| decider-rules | Frontier is not a move target | choose-model.test.ts:167 | asserts the THEN |
| decider-rules | Reviewer avoids the implementer's model | choose-model.test.ts:179 | asserts the THEN |
| decider-rules | Verifier avoids the implementer's model even below the threshold | session.test.ts:132 | asserts the THEN |
| decider-rules | Reviewer keeps the only model | choose-model.test.ts:197 | asserts the THEN |
| decider-rules | Reviewer may use the implementer's model when independence is off | session.test.ts:158 | asserts the THEN |
| decider-rules | Verifier may use the implementer's model when independence is off | session.test.ts:164 | asserts the THEN |
| decider-rules | Other roles ignore the setting | session.test.ts:174 | asserts the THEN |
| decider-rules | No candidate | session.test.ts:215 | asserts the THEN |
| decider-rules | Reviewer moves to another tier rather than use the implementer's model | choose-model.test.ts:202 | asserts the THEN |
| decider-rules | Implementer's model is kept when only frontier remains | choose-model.test.ts:211 | asserts the THEN |
| decider-rules | Busy other model is waited for | choose-model.test.ts:220 | asserts the THEN |
| decider-rules | Risk floor | effort.test.ts:68 | asserts the THEN |
| decider-rules | Fallback move raises effort | effort.test.ts:87 "fallback move raises effort: %s" | asserts the THEN |
| decider-rules | Never max | effort.test.ts:125 "never max outside fix round 5" | asserts the THEN |
| decider-rules | Risk floor that changes nothing | effort.test.ts:77 | asserts the THEN |
| decider-rules | Move up keeps the effort | effort.test.ts:97 | asserts the THEN |
| decider-rules | Decision is complete and repeatable | session.test.ts:61 | asserts the THEN |
| decider-rules | Tier move is reported | session.test.ts:180 | asserts the THEN |
| decider-rules | Decider answered | fallback.test.ts:6 "decider answered: returns the answer and never calls rules" | asserts the THEN |
| decider-rules | Decider failed | fallback.test.ts:13 "decider failed: calls rules once and returns its result" | asserts the THEN |
| decider-rules | Empty tier | fallback.test.ts "empty tier: calls rules once" | asserts the THEN |
| decider-system-one | Timeout falls through to the next entry | decisions.test.ts:85 "timeout falls through; rules thunk is not called" | asserts the THEN |
| decider-system-one | All entries fail | decisions.test.ts:113 "all failing calls the thunk once with entry rules" | asserts the THEN |
| decider-system-one | No entry enabled | decisions.test.ts:135 "no enabled entry calls the thunk once with no failures" | asserts the THEN |
| decider-system-one | Unoffered model is rejected | decisions.test.ts:143 | asserts the THEN |
| decider-system-one | Unoffered effort is rejected | decisions.test.ts:153 | asserts the THEN |
| decider-system-one | No rule after a valid answer | decisions.test.ts:99 "a valid answer is returned unchanged" | asserts the THEN |
| decider-system-one | Risk floor is not a rule | session-decision.test.ts:379 | asserts the THEN |
| decider-system-one | Busy tier does not call the rules | session-decision.test.ts:266 "records one decision and calls no rules %s" | asserts the THEN |
| decider-system-one | Floor cause from both | risk-floor.test.ts:34 | asserts the THEN |
| decider-system-one | Block without a floor | risk-floor.test.ts:61 | asserts the THEN |
| decider-system-one | Retired signal name is dropped on read | none | **No test**, see W1 |
| decider-system-one | Rules after an empty tier hold no risk block | session-decision.test.ts:433 | asserts the THEN |
| decider-system-one | Effort decision records its risk answers | `server/effort-decision.test.ts:481` "Risk answer floors an effort re-decision" | asserts the THEN |
| decider-tier-scoring | Down moves to the nearest lower tier | session-choice.test.ts:200 | asserts the THEN |
| decider-tier-scoring | Up moves to the nearest higher tier | session-choice.test.ts:213 | asserts the THEN |
| decider-tier-scoring | Nothing in the preferred direction | session-choice.test.ts:223 "… moves the other way" | asserts the THEN |
| decider-tier-scoring | Round four stays inside the offer | session-choice.test.ts:228 "an offer of higher tiers only moves up with %s"; `session-pool/tests/server/launch.test.ts:767` | asserts the THEN |
| decider-tier-scoring | Busy requested tier is waited for | session-decision.test.ts:266 | asserts the THEN |
| decider-tier-scoring | Busy tier without model probabilities | session-decision.test.ts:266 (case "without model probabilities") | asserts the THEN |
| decider-tier-scoring | Only frontier calls the rules | session-decision.test.ts:152 | asserts the THEN |
| decider-tier-scoring | Highest probability inside the tier | session-choice.test.ts:160 "highest probability inside the tier wins" | asserts the THEN |
| decider-tier-scoring | Tie goes to the first given | session-choice.test.ts:164 "a tie picks the earliest candidate" | asserts the THEN |
| decider-tier-scoring | Answered model outside the tier without probabilities | session-choice.test.ts:172 "answered model without probabilities must be in the tier" | weaker: only `invalid` is asserted, W2 |
| decider-tier-scoring | Answered model in the lower tier after a move | session-choice.test.ts:176 | asserts the THEN |
| decider-tier-scoring | Reviewer has no restriction by default | session-choice.test.ts:293 | asserts the THEN |
| decider-tier-scoring | Tier move is visible | session-decision.test.ts:188 "tier down on moves to the nearest lower tier" | asserts the THEN |
| decider-tier-scoring | Move up by the rules is visible | session-decision.test.ts:239 | asserts the THEN |
| decider-tier-scoring | Rules tier differs from the requested tier | session-decision.test.ts:173 | asserts the THEN |
| decider-tier-scoring | Empty tier with no rules candidate | session-decision.test.ts:290 | asserts the THEN |
| decider-tier-scoring | Every entry failed and no rules candidate | session-decision.test.ts:306 | asserts the THEN |
| decider-tier-scoring | Busy tier records one decision | session-decision.test.ts:266 | asserts the THEN |
| decider-tuning | Reviewer decisions enter | samples.test.ts:5 | asserts the THEN |
| decider-tuning | Rules decisions never enter | samples.test.ts:13 | asserts the THEN |
| decider-tuning | Answer without probabilities never enters | samples.test.ts:19 | asserts the THEN |
| decider-tuning | Tier down keeps Jev's score | samples.test.ts:25 | weaker: the record does not hold the move, W2 |
| decider-tuning | Rules after an empty tier | samples.test.ts:31 | asserts the THEN |
| decider-tuning | Modes are not mixed | samples.test.ts:85 | weaker: two separate lists, W2 |
| decider-tuning | Window keeps the latest samples | samples.test.ts:71 | asserts the THEN |
| decider-tuning | Older rubric never enters | samples.test.ts:51 | asserts the THEN |
| decider-tuning | Refused decision never enters | samples.test.ts:159 | asserts the THEN |
| decider-tuning | Launch decided on two models counts once | samples.test.ts:167 | asserts the THEN |
| decider-tuning | Subagent gives its creation score | samples.test.ts:94 | asserts the THEN |
| decider-tuning | First milestone replaces the creation score | samples.test.ts:101 | asserts the THEN |
| decider-tuning | One sample per phase segment | samples.test.ts:107 | asserts the THEN |
| decider-tuning | Chat decision counts as a trigger decision | samples.test.ts:139 | asserts the THEN |
| decider-tuning | Batch with a phase trigger starts a segment | samples.test.ts:145 | asserts the THEN |
| decider-tuning | Kept level gives no sample | samples.test.ts:120 | asserts the THEN |
| decider-tuning | Session of an older rubric gives no sample | samples.test.ts:59 | asserts the THEN |
| decider-tuning | Session decided again counts once | samples.test.ts:176 | asserts the THEN |
| project-settings | Defaults match the workflow settings table | project-settings.test.ts:39 "new projects default emptyTier to up"; `domain/project.test.ts` "builds project, history and event" | weaker: compared with the constant, not the literals, W2 |
| project-settings | Tier down can be turned on | project-settings.test.ts:42 "emptyTier change is recorded as a changed path" | asserts the THEN |
| project-settings | Non-boolean tier down is refused | validate-settings.test.ts:54 "the replaced allowTierDown is refused by name" | asserts the THEN |
| project-settings | Unknown direction is refused | validate-settings.test.ts:49 "emptyTier is one of its choices" | asserts the THEN |
| project-settings | Settings round-trip through SQLite | repositories.test.ts:183 "a new repository instance on the same db reads equal settings" | asserts the THEN |
| project-settings | Corrupt stored settings fail the read | repositories.test.ts:38 | asserts the THEN |
| project-settings | Settings stored before the setting existed | repositories.test.ts:64 | asserts the THEN |
| project-settings | Fake and SQLite repositories behave alike | `testing/repository-contract.ts:58`, run in `fakes/repositories.test.ts:4` and repositories.test.ts:16 | asserts the THEN |
| project-settings | Replaced setting is read | repositories.test.ts:58, repositories.test.ts:64 | asserts the THEN |
| project-settings | Corrupt replaced setting fails the read | repositories.test.ts:72 | asserts the THEN |
| project-settings | Older history is read | repositories.test.ts:84 | asserts the THEN |
| project-settings | Both settings stored fail the read | repositories.test.ts:78 | asserts the THEN |
| session-pool | Enabled model starts the launch | waiting-launch.test.ts:93 | asserts the THEN |
| session-pool | Ready agent starts the launch | waiting-launch.test.ts:101 | asserts the THEN |
| session-pool | Changed project setting starts the launch | waiting-launch.test.ts:115 | asserts the THEN |
| session-pool | Publisher does not wait | waiting-launch.test.ts:130 | asserts the THEN |
| session-pool | Raised session limit starts the launch | waiting-launch.test.ts:161 | asserts the THEN |
| session-pool | Orchestrator pool changes nothing | waiting-launch.test.ts:176 | asserts the THEN |
| session-pool | Failed pass does not stop later ones | waiting-launch.test.ts:145 | asserts the THEN |
| session-pool | Unchanged candidates ask once | waiting-launch.test.ts:233 | asserts the THEN |
| session-pool | Changed candidates ask again | waiting-launch.test.ts:242 | asserts the THEN |
| session-pool | Changed cut points ask again | waiting-launch.test.ts:250 | asserts the THEN |
| session-pool | Temporary failure is asked again | waiting-launch.test.ts:261 | asserts the THEN |
| session-pool | Decided model disabled while waiting | waiting-launch.test.ts:365 | asserts the THEN |
| session-pool | Decided model still eligible | waiting-launch.test.ts:373 | asserts the THEN |
| session-pool | Decided effort no longer offered | waiting-launch.test.ts:381 | asserts the THEN |
| session-pool | Decider picks the model | launch.test.ts:37 | asserts the THEN |
| session-pool | Decision is linked to the session | launch.test.ts:101; `recovery.test.ts:301` | asserts the THEN |
| session-pool | Every decider fails | launch.test.ts:121 | weaker: one model, the source of the decision is not asserted, W2 |
| session-pool | No candidate keeps the session pending | launch.test.ts:129 | asserts the THEN |
| session-pool | Effort is clamped | launch.test.ts:249 | weaker: `high` to `medium` instead of `max` to `xhigh`, W2 |
| session-pool | Unknown agent is not offered for a reviewer | launch.test.ts:329 | asserts the THEN |
| session-pool | Only unknown agents keep a reviewer pending | launch.test.ts:355 | asserts the THEN |
| session-pool | Unknown agent still serves writing roles | launch.test.ts:366 | asserts the THEN |
| session-pool | Next decision uses the changed independence setting | launch.test.ts:645 | asserts the THEN |
| session-pool | Failed setting read counts as off | launch.test.ts:664 | asserts the THEN |
| session-pool | Rules fallback honours the setting | launch.test.ts:681 | asserts the THEN |
| session-pool | Launch request carries the brief and facts | launch.test.ts:51 | asserts the THEN |
| session-pool | Each candidate carries its own efforts | launch.test.ts:262 | asserts the THEN |
| session-pool | Launch without a brief | launch.test.ts:94 | asserts the THEN |
| session-pool | Launch sends the derived signal | launch.test.ts:554 | asserts the THEN |
| session-pool | Rules fallback sees the risk | launch.test.ts:606 | asserts the THEN |
| session-pool | Host without a sandbox keeps a reviewer pending | launch.test.ts:392 | asserts the THEN |
| session-pool | Host without a sandbox still runs writing roles | launch.test.ts:407 | asserts the THEN |
| session-pool | Attempt history is sent | launch.test.ts:76 | asserts the THEN |
| session-pool | Missing tier does not stop a launch | launch.test.ts:964 | asserts the THEN |
| session-pool | Busy tier holds the launch | launch.test.ts:1005 | asserts the THEN |
| session-pool | Decider sees higher tiers only | launch.test.ts:723 | asserts the THEN |
| session-pool | Already at the highest tier | launch.test.ts:750 | asserts the THEN |
| session-pool | Unusable tier answer stays inside the offer | launch.test.ts:767 "… with %s" | asserts the THEN |
| session-pool | Busy higher tier is waited for | launch.test.ts:1031 | asserts the THEN |
| session-pool | No model for the role | pool-listeners.test.ts:135 | asserts the THEN |
| session-pool | No model while the pool is busy | pool-listeners.test.ts:230 | asserts the THEN |
| session-pool | Eligible models that cannot be used | pool-listeners.test.ts:158 | asserts the THEN |
| session-pool | Unusable while another model is busy | pool-listeners.test.ts:171 | asserts the THEN |
| session-pool | Full slots are not a block | pool-listeners.test.ts:216 | asserts the THEN |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D12 in design.md match the code
- [x] Contracts in plan.md, with the deviation recorded in apply.md, match the code

| Contract | Compared with | Result |
|---|---|---|
| `EMPTY_TIERS`, `EmptyTier` | `contracts/src/kernel/values.ts` | matched |
| `ProjectSettings`, stored settings JSON | `projects/src/domain/values.ts`, `validate-settings.ts` | matched |
| `reachableTier`, `moveRule` | `decider/src/rules/tier-walk.ts` | matched |
| `ModelRule`, `ChooseModelInput`, `SessionRulesInput` | `decider/src/rules/` | matched |
| `SessionTierRule`, `SessionChoiceInput`, `SessionChoice`, `DecisionContext` | `decider-system-one/src/domain/`, `src/server/types.ts` | matched |
| `SessionPoolDeps.projects.settings`, `LaunchDecisions`, `launchInputsOf`, `offerFor`, `subscribeLaunchTriggers` | `session-pool/src/server/` | matched |
| `DeciderStore.listTuningDecisions` | `decider-system-one/src/server/ports.ts`, `src/store/sqlite-store.ts` | matched with the recorded deviation |

**Drift warnings** (non-blocking): None.

---

## 6. Clean Tree and Commit Range

- [x] Working tree was clean at `84f3fb4c` before and after the runs

**Commit range**: `ef1612e9..84f3fb4c` (this report and the issue numbers in apply.md are committed after it)

---

## Issues

**CRITICAL**: none.

**WARNING**

- **W1. "Retired signal name is dropped on read" has no test.** The code has the behaviour (`decider-system-one/src/store/parse-stored.ts:53`) and this change does not touch it; the scenario is here because its requirement "Risk block" was modified. Recommendation: the test is already planned in `complete-scenario-assertions` (#322).
- **W2. Six older scenarios are tested more weakly than they are written**, as marked in section 4. Their text is in the main specs since before this change. Recommendation: add them to #322.
- **W3. Two intermittent failures of the full test run under load.**
  - `steering.rs` times out waiting for an adapter frame: tracked in #314. This change edits no Rust file.
  - "Restart delivers unread Inputs once" (`tests/web/session-pool-acceptance.test.ts`) misses the first Input: the same assertion and message as in #330, seen before this change and now part of #327. This change does not edit the test, `recovery.ts` or `delivery.ts`. The cause is not established there, so a product fault is not excluded. Recommendation: add this sighting to #327.

**SUGGESTION**

- The Purpose of the living spec `decider-tier-scoring` already names `emptyTier` while its requirements still say `allowTierDown`, until the deltas are synced. Check it after the sync.
- Limits left open are tracked in #394, #398 and #399. The extra reads of a pinned launch have no issue; open one when scheduling is measured to be slow.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting W1 to W3
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
