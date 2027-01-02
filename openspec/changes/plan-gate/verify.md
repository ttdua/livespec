# Verification Report

**Change**: `plan-gate`
**Verified at**: `2027-01-02 16:25`
**Iteration**: `1`
**Verifier**: two `superspec.verifier` agents collected the evidence by reading; the parent ran the test suites, opened the code of W1 to W3, and checked by script that every cited test file and line exists

**Outcome**: `PASS_WITH_WARNINGS`

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
Change 'plan-gate' is valid
```

It also warns that the text of 12 requirements is longer than 500 characters.

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 28 of 28

- 11.1: the owner decided on 2027-01-02 to keep the seven journeys of the plan.
- 11.3 (run with a real agent): not repeated in this verify. It ran on `fe13aeca`, before the fixes of the final review.
- 11.4: the full gate was run again, see section 4. `apply.md` lacks a part that `plan.md` asks for, see W4.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: all 59 are implemented; in three, one sentence of the spec and the code disagree (W1 to W3)
- REMOVED: not applicable, none
- RENAMED: not applicable, none

Paths: `U`, `R`, `C` = `src` of `packages/units`, `requests`, `changes`; `mcp/` = `packages/mcp/src/`; `W/` and `comp/` = `apps/web/src/lib/server/composition/`; `ca/` = `comp/change-agent/`; `features/` and `pg/` = `apps/web/src/lib/features/` and its `plan-gate/`; others are relative to `packages/` or `apps/web/src/`.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| **change-lifecycle** | | | |
| Messages that wake the main agent | ADDED | Pass | `C/server/messages.ts:68,98`; `C/server/run-command.ts:114` |
| Merged dependency wakes the waiting change | ADDED | Pass | `C/server/dependents.ts:12`; `C/server/phases.ts:88` |
| Next phase | MODIFIED | Pass | `C/domain/phase-moves.ts:63`; `C/server/phases.ts:46,60`; `C/domain/exit-issues.ts:41` |
| Return to an earlier phase | MODIFIED | Pass | `C/domain/return.ts:143`; `C/server/phases.ts:178` |
| Pause and Resume | MODIFIED | Pass | `C/domain/lifecycle.ts:88`; `C/server/commands.ts:106`; `C/domain/messages.ts:22` |
| Change iterations cap | MODIFIED | Pass | `C/domain/return.ts:71,143`; `C/server/phases.ts:178`; `W/changes-adapters.ts:25` |
| Dependency block before build | MODIFIED | Pass | `C/domain/exit-issues.ts:53`; `C/domain/phase-moves.ts:39` |
| **composition-root** | | | |
| Plan gate wiring | ADDED | Pass | `comp/plan-approvals.ts:25-59`, `unit-requests.ts:163`, `change-units.ts:140`, `requests-adapters.ts:160` |
| Main agent message wiring | ADDED | Pass | `comp/wire-changes-effects.ts:13`, `main-agent-messages.ts:19`, `wire-effects.ts:102`, `compose.ts:399-400` |
| Answer checks wiring | MODIFIED | Pass | `comp/answer-checks.ts:35-63` |
| **durable-docs** | | | |
| Docs reads inside a caller's transaction | ADDED | Pass | `packages/durable-docs/src/services/in-unit.ts:94,99` |
| **mcp-server** | | | |
| Call results | MODIFIED | Pass | `mcp/services/execute.ts:56-64` |
| MCP call results | MODIFIED | Pass | `mcp/services/failure-text.ts:7`, `server/call-result.ts:32`, `orchestrator/src/runtime/tool-bridge.ts:44` |
| **mcp-tools-change** | | | |
| Plan tool | ADDED | Pass | `mcp/tools/change-plan.ts:12-42`, `ca/plan.ts:23-52` |
| Plan gate request | ADDED | Pass | `ca/plan-gate.ts:20-90`, `gate-evidence.ts:56-103`, `define-gate.ts:73-74` |
| Phase move tools | ADDED | Pass | `mcp/tools/change-moves.ts:12-53`, `ca/moves.ts:14-39` |
| From an approved spec to build in the app | ADDED | Pass | `ca/index.ts:13-22`; the scenarios below |
| Main agent tool set | MODIFIED | Pass | `mcp/tools/main-agent.ts:12-21` |
| Change state check | MODIFIED | Pass | `mcp/tools/change-state.ts:14-25`, `domain/change-tools.ts:71-83`, `comp/change-agent/states.ts:73-81` |
| States that allow a main agent tool | MODIFIED | Pass | `mcp/domain/change-tools.ts:41-68` |
| Drafts as references | MODIFIED | Pass | `ca/draft-references.ts:89-199`, `comp/answer-checks.ts:42-46` |
| Gate request tool | MODIFIED | Pass | `mcp/tools/change-requests.ts:20-73`, `ca/gate.ts:11-16`, `define-gate.ts:42-63` |
| Status of a change | MODIFIED | Pass | `ca/change-status.ts:86-147` |
| **requests** | | | |
| Withdrawing the gates of a change | ADDED | Pass | `R/server/in-unit.ts:97` |
| Plan approval port | ADDED | Pass | `R/user/answers.ts:50,70`; `R/user/answer-unit.ts:31`; `R/domain/answer.ts:71,93` |
| Opening a request | MODIFIED | Pass | `R/server/commands.ts:36`; `R/server/insert.ts:21,39,54` |
| Answering a request | MODIFIED | Pass | `R/domain/answer.ts:43,110`; `R/server/review-answers.ts` |
| An answer is checked where it is stored | MODIFIED | Pass | `R/user/answers.ts:70`; `W/answer-checks.ts` (`checksIn`) |
| Answer units port | MODIFIED | Pass | `R/server/ports.ts:188,196`; `W/answer-checks.ts` (`answerUnitsOf`) |
| Gate and Stuck queries for changes | MODIFIED | Pass | `R/server/queries.ts:24,51,62,74,89,112`; `R/server/in-unit.ts:120,158` |
| **role-prompts** | | | |
| Core livespec skills | MODIFIED | Pass | `packages/prompts/src/core-skills/working.ts:11-91` |
| Prompt set version | MODIFIED | Pass | `prompts/src/version.ts:4`, `tests/fingerprint.test.ts:127` |
| **ui-request-frame** | | | |
| Plan gate that cannot be approved | ADDED | Pass | `features/requests/domain/refusal.ts:28-31,85-87`; the input is kept: `features/requests/hooks/use-answer-form.svelte.ts` clears the draft only when the answer is accepted |
| Main view per request kind | MODIFIED | Pass | `features/plan-gate/components/PlanGateMain.svelte`, `use-review-content.svelte.ts`, `routes/dialog-kinds.ts:28-33` |
| Request evidence | MODIFIED | Pass | `requests/components/ShownItem.svelte`, `references/domain/chip-view.ts:18-34` |
| **ui-review-plan** | | | |
| Plan gate view | ADDED | Pass | `pg/components/PlanUnitCard.svelte:26-84`, `domain/unit-views.ts` |
| Order of the units | ADDED | Pass | `pg/domain/unit-order.ts:30`, `UnitOrder.svelte` |
| Coverage of the plan | ADDED | Pass | `pg/domain/coverage-view.ts`, `Coverage.svelte:15-41` |
| What needs attention on a plan | ADDED | Pass | `pg/domain/attention.ts:39-58` |
| Editing the classification | ADDED | Pass | `pg/components/ClassificationEditor.svelte:25-77`, `domain/classification-edits.ts`, hook `:54-58` |
| Plan gate that moved on | ADDED | Warning W1 | `pg/domain/gate-view.ts:27-39` |
| Plan gate remote function | ADDED | Pass | `pg/remote/plan-gate.remote.ts:10`, `server/plan-gate.service.ts:42-76`, `request-version.ts:31-56` |
| **units-and-evidence** | | | |
| Versions of a unit and of the plan | ADDED | Pass | `U/domain/versions.ts:12,43`; `U/store/migrations.ts:63` |
| Conditions of the Plan gate | ADDED | Pass | `U/server/plan-gate.ts:38,59,98`; `U/domain/plan-gate.ts:21` |
| Approval of a plan | ADDED | Pass | `U/server/plan-approval.ts:104,85`; `U/domain/plan-gate.ts:41,77` |
| Plan closed by its approval | ADDED | Pass | `U/domain/plan.ts:109`; `U/server/write-plan-facts.ts:85`; `W/unit-requests.ts:163` |
| Reasons to ask for the Plan gate | ADDED | Pass | `U/domain/review.ts:37`; `U/server/reads.ts:96` |
| Message after the base runs | ADDED | Pass | `U/server/base-reports.ts:125,163,233`; `W/main-agent-messages.ts` |
| Base runs cut by a stop | ADDED | Pass | `U/server/base-reports.ts:225`; `W/compose.ts:399-400` |
| Units package | MODIFIED | Pass | `packages/units/package.json`; `tests/repo/units-guard.test.ts:37` |
| Unit classification | MODIFIED | Warning W3 | `U/domain/classification.ts:31,77`; `U/domain/amend.ts:123` |
| Writing the plan | MODIFIED | Pass | `U/server/plan-commands.ts:63`; `U/domain/plan.ts:50,92,122` |
| Plan checks | MODIFIED | Pass | `U/domain/checks.ts:141`; `U/server/reads.ts:78` |
| Verify red on base | MODIFIED | Pass | `U/domain/checks.ts:73,86` |
| Failed request answers are retried | MODIFIED | Pass | `U/server/resume-answers.ts:109,143,152` |
| Plan lock | MODIFIED | Warning W2 | `U/domain/plan.ts:162,179`; `U/server/lifecycle.ts:22`; `U/server/plan-commands.ts:41` |
| Units changed event | MODIFIED | Pass | `U/server/run-command.ts:140,200` |
| Unit reference items | MODIFIED | Pass | `U/server/item-source.ts:8,24` |
| **verify-runner** | | | |
| Runs read inside a caller's transaction | ADDED | Pass | `packages/repo-git/src/verify/in-unit.ts:7` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test (232)
- [x] The project tests were run fresh for this verify, on `a4a88977`, 2027-01-02 15:55 to 16:20

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | 14417 pass, 0 fail, 4 skip |
| `task test:os` | 0 | 37 tests |
| `task e2e:technical:replay` | 0 | 359 passed (359), 472 steps replayed |
| `task e2e:journeys:replay` | 0 | 327 passed (327), 452 steps replayed |

`P/` = `packages/`, `C/` = `tests/web/composition/`. The last column names the warning about a test that asserts less than the scenario, or something else.

| Scenario | Test | Note |
|---|---|---|
| **change-lifecycle** | | |
| Message survives a stop | `P/changes/tests/server/messages.test.ts:117` |  |
| Interrupted agent is not woken by a merge | `C/change-messages.test.ts:102` |  |
| Session replaced meanwhile | `P/changes/tests/server/messages.test.ts:131` |  |
| Last dependency is merged | `P/changes/tests/server/messages.test.ts:248`, `C/change-messages.test.ts:92` |  |
| Change that did not try to move | `P/changes/tests/server/messages.test.ts:269` |  |
| Merged while the move is refused | `P/changes/tests/server/messages.test.ts:359`, `P/changes/tests/server/phases.test.ts:163` |  |
| Moves exactly one phase | `P/changes/tests/server/phases.test.ts:81` |  |
| Every missing condition is listed | `P/changes/tests/server/phases.test.ts:93` |  |
| Paused change cannot move | `P/changes/tests/server/phases.test.ts:119` |  |
| Last phase | `P/changes/tests/server/phases.test.ts:126` |  |
| Plan written during the move | `P/changes/tests/server/phases.test.ts:144` |  |
| Gate not needed any more | `P/changes/tests/server/phases.test.ts:207` |  |
| Back to any earlier phase | `P/changes/tests/server/phases.test.ts:400` |  |
| Forward or same phase is refused | `P/changes/tests/server/phases.test.ts:423` |  |
| Return during a merge | `P/changes/tests/server/phases.test.ts:434`, `C/change-units.test.ts:461` |  |
| Open gate of the phase that is left | `C/requests.test.ts:283`, `P/changes/tests/server/phases.test.ts:224` |  |
| Return that does not move | `P/changes/tests/server/phases.test.ts:236` |  |
| Pause and resume | `P/changes/tests/server/commands.test.ts:188` |  |
| Pausing twice records once | `P/changes/tests/server/commands.test.ts:197` |  |
| Resume wakes the main agent | `P/changes/tests/server/messages.test.ts:58` |  |
| Paused again before the message | `P/changes/tests/server/messages.test.ts:77` |  |
| Resuming a running change | `P/changes/tests/server/messages.test.ts:101` |  |
| The cap raises Stuck | `P/changes/tests/server/phases.test.ts:469` |  |
| An allowing answer moves past the cap | `P/changes/tests/server/phases.test.ts:584` |  |
| An unanswered Stuck request does not move | `P/changes/tests/server/phases.test.ts:628` |  |
| Failed row leaves no Stuck request | `P/changes/tests/server/phases.test.ts:516` |  |
| Failed Stuck request leaves no row | `P/changes/tests/server/phases.test.ts:546` |  |
| Row without a request gets its request | `P/changes/tests/server/phases.test.ts:572` |  |
| Allowed return without the id | `P/changes/tests/server/phases.test.ts:665` |  |
| Used answer allows one return | `P/changes/tests/server/phases.test.ts:674` |  |
| Return after stop with the id | `P/changes/tests/server/phases.test.ts:701` |  |
| Return after stop with a new reason | `P/changes/tests/server/phases.test.ts:711` |  |
| Stuck request of another cause | `P/changes/tests/server/phases.test.ts:729` |  |
| Plan runs in parallel, build waits | `P/changes/tests/server/phases.test.ts:379` |  |
| **composition-root** | | |
| Plan written during an approval in the app | `C/plan-gate.test.ts:121` |  |
| Approval during a plan write in the app | `C/plan-gate.test.ts:138` |  |
| Escalated by a unit | `C/plan-gate.test.ts:156` |  |
| Not escalated | `C/plan-gate.test.ts:170` |  |
| Idle agent is woken | `C/main-agent-messages.test.ts:123` |  |
| Stop during a base run | `C/main-agent-messages.test.ts:199` | W5 |
| Spec edited during an approval | `C/answer-checks.test.ts:68` |  |
| Cited requirement edited during an answer | `C/answer-checks.test.ts:111` |  |
| **durable-docs** | | |
| Unit sees its own delta | `P/durable-docs/tests/services/in-unit.test.ts:386` |  |
| Same docs as the service | `P/durable-docs/tests/services/in-unit.test.ts:402` |  |
| **mcp-server** | | |
| Handler error result | `P/mcp/tests/services/tool-calls.test.ts:232` |  |
| Handler throws | `P/mcp/tests/services/tool-calls.test.ts:251` |  |
| Details of a failure | `P/mcp/tests/services/tool-calls.test.ts:241` |  |
| Call over MCP | `tests/web/mcp-route.test.ts:186`, `P/mcp/tests/server/mcp-handler.test.ts:201` |  |
| Refused call over MCP | `P/mcp/tests/server/mcp-handler.test.ts:239` |  |
| Failed call with details over MCP | `P/mcp/tests/server/mcp-handler.test.ts:222`, `P/orchestrator/tests/runtime/tool-bridge.test.ts:18` |  |
| Failed call without details | `P/mcp/tests/server/mcp-handler.test.ts:232` |  |
| **mcp-tools-change** | | |
| Plan written | `C/change-agent/plan.test.ts:20`, `P/mcp/tests/tools/change-plan.test.ts:20` |  |
| Invalid plan names every issue | `C/change-agent/plan.test.ts:81`, `P/mcp/tests/tools/change-plan.test.ts:42` |  |
| Requirement found by search | `C/change-agent/plan.test.ts:51` |  |
| Plan gate cites the plan | `C/change-agent/plan-gate.test.ts:42` |  |
| Unit added after the request | `C/change-agent/plan-gate.test.ts:65` |  |
| Plan is not ready | `C/change-agent/plan-gate.test.ts:80` |  |
| Phase left during the request | `C/change-agent/plan-gate.test.ts:108`, `C/change-agent/gate.test.ts:191` |  |
| Too many units | `C/change-agent/plan-gate.test.ts:149` | W5 |
| Next round of the Plan gate | `C/change-agent/plan-gate.test.ts:161` |  |
| Move forward | `C/change-agent/moves.test.ts:24` |  |
| Every failing condition is returned | `C/change-agent/moves.test.ts:36` |  |
| Return with a reason | `C/change-agent/moves.test.ts:63` |  |
| Return held by the cap | `C/change-agent/moves.test.ts:74` |  |
| From define to build | `C/change-agent/plan-acceptance.test.ts:120` |  |
| Restart while the runs are going | `C/change-agent/plan-acceptance.test.ts:148` |  |
| Plan written after the approval | `C/change-agent/plan-acceptance.test.ts:184` |  |
| Main sessions list their tools | `P/mcp/tests/tools/main-agent.test.ts:12`, `P/mcp/tests/domain/change-tools.test.ts:70` |  |
| Each role calls its own tool of a shared name | `P/mcp/tests/tools/main-agent.test.ts:20` |  |
| No main agent tool takes a decision | `P/mcp/tests/tools/main-agent.test.ts:28` |  |
| Every main agent tool refused on a closed change | `P/mcp/tests/tools/change-state.test.ts:19` |  |
| Main session bound to a Shaping | `P/mcp/tests/tools/change-state.test.ts:30` |  |
| Pinned pack is missing | `C/change-agent/tools.test.ts:29` |  |
| Change closed after the check | `P/mcp/tests/tools/change-state.test.ts:52` |  |
| Every phase kind | `P/mcp/tests/tools/change-state.test.ts:127`, `P/mcp/tests/domain/change-tools.test.ts:86` |  |
| Approved gate freezes the drafts | `P/mcp/tests/tools/change-state.test.ts:101` |  |
| Phase without a gate | `P/mcp/tests/tools/change-state.test.ts:93`, `P/mcp/tests/domain/change-tools.test.ts:109` |  |
| Paused change | `P/mcp/tests/tools/change-state.test.ts:75` |  |
| Rules agree with the changes module | `tests/repo/change-authoring-parity.test.ts:68` |  |
| Approved Plan gate closes the plan | `P/mcp/tests/tools/change-state.test.ts:114` |  |
| Reading the spec delta | `C/change-agent/draft-references.test.ts:135` |  |
| An edit makes the gate stale | `C/change-agent/draft-references.test.ts:176` |  |
| Draft of another project | `C/change-agent/draft-references.test.ts:189` |  |
| Drafts are not searched | `C/change-agent/draft-references.test.ts:206` |  |
| Reading the plan | `C/change-agent/draft-references.test.ts:56` |  |
| Gate cites the drafts | `C/change-agent/gate.test.ts:51` |  |
| Next round after Request changes | `C/change-agent/gate.test.ts:89` |  |
| Approved while the gate is requested | `C/change-agent/gate.test.ts:99` |  |
| Spec broken after the request | `C/change-agent/gate.test.ts:167` |  |
| Gate revised before an answer | `C/change-agent/gate.test.ts:255` |  |
| Successor revises the gate | `C/change-agent/gate.test.ts:269` |  |
| Open review findings | `C/change-agent/gate.test.ts:282` |  |
| Invalid spec | `C/change-agent/gate.test.ts:314` |  |
| Status at the start of define | `C/change-agent/status.test.ts:204` |  |
| Status after the approval | `C/change-agent/status.test.ts:253` |  |
| Plan that needs the user | `C/change-agent/status.test.ts:222` |  |
| **requests** | | |
| Open gate and question | `P/requests/tests/server/in-unit.test.ts:275` |  |
| Rolled back with the caller | `P/requests/tests/server/in-unit.test.ts:292` |  |
| Approval with edits | `P/requests/tests/user/answers.test.ts:399` |  |
| Plan that cannot be built | `P/requests/tests/user/answers.test.ts:414` |  |
| Edits roll back with the answer | `P/requests/tests/user/answers.test.ts:450` |  |
| Request changes does not ask | `P/requests/tests/user/answers.test.ts:439` |  |
| One gate per phase iteration | `P/requests/tests/server/commands.test.ts:156` |  |
| Open publishes the event | `P/requests/tests/server/commands.test.ts:55` |  |
| Same key returns the same request | `P/requests/tests/server/commands.test.ts:73` |  |
| Define gate after its approval | `P/requests/tests/server/commands.test.ts:166` |  |
| Second Ship gate | `P/requests/tests/server/commands.test.ts:184` |  |
| Shaping review is not opened by the service | `P/requests/tests/server/commands.test.ts:558` |  |
| Plan gate after its approval | `P/requests/tests/server/commands.test.ts:175` |  |
| Answer moves the request | `P/requests/tests/user/answers.test.ts:35`, `P/requests/tests/domain/answer.test.ts:51` | W5 |
| Recommended option is never preselected | `P/requests/tests/domain/answer.test.ts:74` | W5 |
| A closed request cannot be answered again | `P/requests/tests/user/answers.test.ts:67` |  |
| Refused answer keeps the draft | `P/requests/tests/user/answers.test.ts:159` |  |
| Own answer only for questions | `P/requests/tests/domain/answer.test.ts:84,104` |  |
| Option requiring notes needs notes | `P/requests/tests/domain/answer.test.ts:266,277` | W5 |
| Define gate whose spec became invalid | `P/requests/tests/user/answers.test.ts:481` |  |
| Conditions of other requests | `P/requests/tests/user/answers.test.ts:502` |  |
| Comments of an approval reach the asker | `P/requests/tests/user/answers.test.ts:142` |  |
| Proposal on another kind | `P/requests/tests/user/answers.test.ts:586`, `P/requests/tests/domain/answer.test.ts:336` |  |
| Draft edited while an approval is submitted | `P/requests/tests/user/answers.test.ts:532` |  |
| Draft edited while Request changes is submitted | `P/requests/tests/user/answers.test.ts:540` |  |
| Finding opened while an approval is submitted | `P/requests/tests/user/answers.test.ts:549` |  |
| Plan written while an approval is submitted | `P/requests/tests/user/answers.test.ts:577`, `C/plan-gate.test.ts:121` |  |
| Checks run in the transaction | `P/requests/tests/user/answers.test.ts:561` |  |
| Approval counts only for its iteration | `P/requests/tests/server/queries.test.ts:25` |  |
| Stuck raised once | `P/requests/tests/server/queries.test.ts:132` |  |
| Open blocking request is a status reason | `P/requests/tests/server/queries.test.ts:175` | W5 |
| Stuck raised again after stop | `P/requests/tests/server/queries.test.ts:143` |  |
| Stuck request of a unit | `P/requests/tests/server/queries.test.ts:153` | W5 |
| **role-prompts** | | |
| Verifier skill does not refute what it could not check | `P/prompts/tests/core-skills/core-skills.test.ts:141` |  |
| Core skills pass the skill format | `P/prompts/tests/core-skills/core-skills.test.ts:13` |  |
| Every role has a core skill | `P/prompts/tests/core-skills/core-skills.test.ts:24` |  |
| Working and routing skills cover the phase moves and decisions | `P/prompts/tests/core-skills/core-skills.test.ts:70`, `P/prompts/tests/core-skills/core-skills.test.ts:84` |  |
| Routing skill routes issues by content | `P/prompts/tests/core-skills/core-skills.test.ts:113` |  |
| Working skill treats issue text as unverified | `P/prompts/tests/core-skills/core-skills.test.ts:213` |  |
| Routing skill covers unclear messages | `P/prompts/tests/core-skills/core-skills.test.ts:98` |  |
| Working skill covers the Define gate | `P/prompts/tests/core-skills/core-skills.test.ts:160` |  |
| Shaping skill covers the review | `P/prompts/tests/core-skills/core-skills.test.ts:226` |  |
| Working skill covers the plan | `P/prompts/tests/core-skills/core-skills.test.ts:177` |  |
| Rendered texts carry the version | `P/prompts/tests/task/render-task-packet.test.ts:41`, `P/prompts/tests/role/render-role-prompt.test.ts:57`, `P/prompts/tests/phase/render-phase-entry.test.ts:43` |  |
| A text change without a version bump fails | `P/prompts/tests/fingerprint.test.ts:127` |  |
| **ui-request-frame** | | |
| Approval while a run is going | `tests/web/requests/refusal.test.ts:37` |  |
| Approval of a plan with a gap | `tests/web/requests/refusal.test.ts:44` |  |
| Kind without a view | `tests/journeys/request-answer.journey.ts:169` |  |
| Registering a view | `tests/web/requests/request-views.test.ts:9-28` |  |
| Shortcut in a view's editor | `tests/e2e/review-define-gate.check.ts:197` |  |
| Locked while sending | `tests/e2e/review-define-gate.check.ts:178` |  |
| Evidence opens on top | `tests/journeys/request-read.journey.ts:66` |  |
| Changed evidence is marked | `tests/e2e/requests-render.check.ts:40` |  |
| Change evidence is not marked | `tests/web/requests/view.test.ts:59` | W5 |
| Cited session opens its dialog | `tests/e2e/requests-render.check.ts:88` |  |
| **ui-review-plan** | | |
| Plan is read in the gate | `tests/journeys/review-plan-gate.journey.ts:23` |  |
| Run that did not end red | `tests/web/plan-gate/unit-views.test.ts:12`, `tests/web/plan-gate/words.test.ts:5` | W5 |
| Order follows the dependencies | `tests/journeys/review-plan-gate.journey.ts:42` |  |
| Independent units | `tests/web/plan-gate/unit-order.test.ts:26` |  |
| Coverage gap is marked | `tests/journeys/review-plan-gate.journey.ts:49` |  |
| Change without a delta | `tests/e2e/review-plan-gate.check.ts:160`, `tests/web/plan-gate/coverage-view.test.ts:31` |  |
| Size limit can be accepted | `tests/journeys/review-plan-gate.journey.ts:56` |  |
| Plan changed for the worse | `tests/e2e/review-plan-gate.check.ts:39` |  |
| Reasons of an escalation | `tests/web/plan-gate/attention.test.ts:42`, `C/review-views.test.ts:255` |  |
| Edit and approve | `tests/journeys/review-plan-gate.journey.ts:66` |  |
| Edits survive closing | `tests/journeys/review-plan-gate.journey.ts:80` |  |
| Edits with Request changes | `tests/journeys/review-plan-gate.journey.ts:89` |  |
| Inferred tag stays | `tests/journeys/review-plan-gate.journey.ts:31-34` |  |
| Edited unit is gone | `tests/e2e/review-plan-gate.check.ts:72` |  |
| Plan written after the question | `tests/e2e/review-plan-gate.check.ts:63` |  |
| Approved with edits | `tests/e2e/review-plan-gate.check.ts:86` |  |
| Amended after the approval | `tests/web/plan-gate/gate-view.test.ts:78`, `tests/e2e/review-plan-gate.check.ts:101-103` |  |
| Plan written during the read | `tests/web/plan-gate/plan-gate.service.test.ts:47` |  |
| Request of another kind | `tests/web/plan-gate/plan-gate-remote.test.ts:11`, `tests/web/plan-gate/plan-gate.service.test.ts:75` |  |
| Base run ends while the gate is open | `tests/e2e/review-plan-gate.check.ts:107` |  |
| Small and large plan | `tests/e2e/requests-request-count.check.ts:219` |  |
| **units-and-evidence** | | |
| Receipt of another unit | `P/units/tests/server/item-source.test.ts:102`, `C/units.test.ts:244` |  |
| Amendment of the cited unit | `C/units.test.ts:258` |  |
| Same plan written again | `P/units/tests/server/plan-commands.test.ts:213` |  |
| Stored before the versions | `P/units/tests/store/repositories.test.ts:66`, `C/units.test.ts:297` | W5 |
| Failing and waivable issues | `P/units/tests/server/plan-gate.test.ts:64`, `P/units/tests/domain/plan-gate.test.ts:31` |  |
| Runs are started again | `P/units/tests/server/plan-gate.test.ts:78` |  |
| Check the phase does not name | `P/units/tests/server/plan-gate.test.ts:237` |  |
| Edits are stored with the approval | `P/units/tests/server/plan-approval.test.ts:82` |  |
| Gap that came later | `P/units/tests/server/plan-approval.test.ts:123` |  |
| Inferred tag left out | `P/units/tests/server/plan-approval.test.ts:149` |  |
| Change left the phase | `P/units/tests/server/plan-approval.test.ts:173` |  |
| Size limit is waived | `P/units/tests/server/plan-approval.test.ts:182` |  |
| Plan written after the approval | `P/units/tests/server/plan-commands.test.ts:148` |  |
| Approved during the write | `P/units/tests/server/plan-commands.test.ts:170`, `C/plan-gate.test.ts:138` |  |
| Left during the write | `P/units/tests/server/plan-commands.test.ts:177` |  |
| New iteration | `P/units/tests/server/plan-commands.test.ts:194` |  |
| Security and migration units | `P/units/tests/domain/review.test.ts:34` | W5 |
| Plain plan | `P/units/tests/domain/review.test.ts:42` |  |
| Nine units without a delta | `P/units/tests/domain/review.test.ts:46` |  |
| Dropped unit | `P/units/tests/domain/review.test.ts:50` |  |
| One message for all units | `P/units/tests/server/base-reports.test.ts:32` |  |
| Known results send no message | `P/units/tests/server/base-reports.test.ts:64` |  |
| Run that cannot start | `P/units/tests/server/base-reports.test.ts:80` |  |
| Runs end before the answer | `P/units/tests/server/base-reports.test.ts:94` |  |
| Plan replaced while it runs | `P/units/tests/server/base-reports.test.ts:122` |  |
| Check fails once | `P/units/tests/server/base-reports.test.ts:178` |  |
| Send fails once | `P/units/tests/server/base-reports.test.ts:364` |  |
| Stop while a run is going | `P/units/tests/server/base-reports.test.ts:386` |  |
| Stop before the runs started | `P/units/tests/server/base-reports.test.ts:394`, `C/main-agent-messages.test.ts:226` |  |
| Entries resolve | `tests/repo/units-entries.test.ts:15` |  |
| Domain stays pure | `tests/repo/units-guard.test.ts:74` |  |
| Proposer recorded | `P/units/tests/domain/plan.test.ts:111` |  |
| Tags inferred from files | `P/units/tests/domain/plan.test.ts:127` |  |
| User edits the build mode | `P/units/tests/server/plan-approval.test.ts:105` |  |
| Plan written in plan | `P/units/tests/server/plan-commands.test.ts:23`, `P/units/tests/domain/plan.test.ts:45` |  |
| Plan outside a plan phase is refused | `P/units/tests/domain/plan.test.ts:64`, `P/units/tests/server/plan-commands.test.ts:96` |  |
| Rewrite keeps ids | `P/units/tests/domain/plan.test.ts:80` |  |
| Rewrite restores a dropped unit | `P/units/tests/domain/plan.test.ts:105` |  |
| Coverage gap | `P/units/tests/domain/checks.test.ts:38` |  |
| Only named checks run | `P/units/tests/domain/checks.test.ts:50` |  |
| Approved plan is not checked again | `P/units/tests/server/reads.test.ts:318`, `C/units.test.ts:62` |  |
| Green on base fails the plan check | `C/units.test.ts:46` |  |
| Missing tool is not red | `P/units/tests/domain/checks.test.ts:77` |  |
| Red on base passes | `P/units/tests/domain/checks.test.ts:82` |  |
| Failed handler is applied without a restart | `P/units/tests/server/resume-answers.test.ts:257` |  |
| One failing answer does not stop the others | `P/units/tests/server/resume-answers.test.ts:274` |  |
| Unreadable outcomes do not stop the start | `P/units/tests/server/resume-answers.test.ts:200` |  |
| One unreadable request does not stop the others | `P/units/tests/server/resume-answers.test.ts:301` |  |
| Repeated starts add no effect | `P/units/tests/server/resume-answers.test.ts:318` |  |
| Failure while the effect runs | `P/units/tests/server/resume-answers.test.ts:332` |  |
| Leaving plan locks it | `P/units/tests/server/lifecycle.test.ts:52` | W2 |
| Missed event still locks | `P/units/tests/server/evidence-commands.test.ts:164` |  |
| Return unlocks | `P/units/tests/server/lifecycle.test.ts:111` |  |
| Write publishes the version | `P/units/tests/server/run-command.test.ts:276` |  |
| Missing Stuck request publishes once | `P/units/tests/server/evidence-commands.test.ts:571` |  |
| End of an episode publishes once | `P/units/tests/server/stuck-episodes.test.ts:233` |  |
| Dropped unit is indexed closed | `P/units/tests/server/item-source.test.ts:64` |  |
| Many units, one query | `P/units/tests/server/item-source.test.ts:112` |  |
| Only the changed unit gets a new version | `P/units/tests/server/item-source.test.ts:93` |  |
| **verify-runner** | | |
| Same runs as the runner | `P/repo-git/tests/verify/in-unit.test.ts:17` |  |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D14 match the code
- [x] Contracts in plan.md, with the deviations in apply.md, match the code, except the additions in W6

The verifiers compared each row of the Contracts table with the exported signatures. `classify` and `checkBase` are gone; `baseRunsOf`, `BaseRunFact` and `RunResult` are not exported. No row was left not verified.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean, before and after the test runs

**Commit range**: `d14d6c28..a4a88977` (the commit of this report follows it)

---

## Issues

### CRITICAL

None.

### WARNING

- **W1. A withdrawn gate does not say that its plan changed.** `apps/web/src/lib/features/plan-gate/domain/gate-view.ts:27-34`. The plan is written again after the gate was withdrawn; the closed gate shows the newest plan without a notice. "Plan gate that moved on" asks for one after the request, while design D14 speaks only of an answer. `tests/web/plan-gate/gate-view.test.ts` asserts the missing notice. Nobody waits on a withdrawn gate. Recommendation: answer `asked` for it, and turn that test round.
- **W2. Wrong code in "Leaving plan locks it".** The scenario says `plan-locked`; outside a plan phase `writePlan` answers `wrong-phase` first (`packages/units/src/domain/plan.ts:92-101`), and the test asserts that. The plan is refused either way. The sentence is in the living spec already. Recommendation: correct the scenario in the delta.
- **W3. An amendment that edits a unit does not add inferred tags.** `packages/units/src/domain/amend.ts:123-132`. A unit that gets a migration file this way has no tag `data`. The requirement says both that tags include the inferred ones and that only an amendment which adds a unit sets a classification. Older than this change; nothing in the app requests an amendment yet. Recommendation: settle it in #458, which brings the amendment tool.
- **W4. `apply.md` has no line per row of "Who acts next"**, which `plan.md` Task 11 asks for. Recommendation: add the table.
- **W5. Eleven tests assert less than their scenario**, mostly part of a THEN that another test or the code covers. Most are older than this change. Recommendation: add the missing assertion for "Too many units" (nine units exceed the limit) and "Stop during a base run" (no second message later); accept the others.
- **W6. Additions missing from "Contract deviations":** `UnitRequestOpener` takes `unitVersion` in place of `planVersion` (planned in Task 1, step 3, but not in the Contracts table); `verify.started` in `REQUEST_DIALOG_EVENTS`; the fixture's `base-run` step and `markup` edit. Recommendation: record them.

### SUGGESTION

- **S1.** The message about base runs is still sent when the change left `plan` and came back before the last run ended (`packages/units/src/server/base-reports.ts:233-244`). It is an extra message, not a lost one. Say in the spec whether that is meant.
- **S2.** D7 does not describe that a command takes over a waiting report with a new number (`base-reports.ts:107-145`). Add a sentence.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 to W6
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

The owner decides: fix the warnings in iteration 2 with `/opsx-apply`, or go on with `/opsx-continue` to finalize.
