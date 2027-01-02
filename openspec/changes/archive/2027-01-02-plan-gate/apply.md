# Apply Receipt

**Change**: `plan-gate`
**Iteration**: `2`
**Applied at**: `2027-01-02 16:56`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.plan-gate`
- **Worktree branch**: `plan-gate`
- **Feature branch**: `change/plan-gate`, created at step 0 on the artifact commit `d14d6c28`, because the session already ran in a worktree on branch `plan-gate`
- **Base branch**: `main` (`5ef461fe`)

---

## Commits

- **Range**: `d14d6c28..a93d9640` (the commit of this receipt follows it); iteration 2 is `1eed4dfd..a93d9640`
- **Count**: `75`, lane merges included
- Nothing is pushed.

---

## Tasks

- **Completed**: `28 of 28` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Checks

| Check | Tree | Result |
|---|---|---|
| `task check` | `88e76b3c` (iteration 2) | exit 0; 14419 pass, 4 skip, 0 fail |
| `task test:os` | `88e76b3c` | exit 0 |
| `task e2e:technical:replay` | `88e76b3c` | exit 0; 359 of 359 |
| `task e2e:journeys:replay` | `88e76b3c` | exit 0; 327 of 327 |
| `task check` | `b3074d4a` | first run exit 201, second run exit 0; 14417 pass, 4 skip, 0 fail |
| `task test:os` | `b3074d4a` | exit 0 |
| `task e2e:technical:replay` | same tree as `b3074d4a` | exit 0; 359 of 359 |
| `task e2e:journeys:replay` | same tree as `b3074d4a` | exit 0; 327 of 327 |
| `task check && task test:os && task e2e` | `0bafce12`, before the fixes of the final review | each exit 0 |

- The failed run: six tests of `crates/pi-acp/tests/config_options` reported that `pi --version` took over 5 s. The load average was 85 while another project compiled. This change does not touch `crates/`. The second run on the same commit passed.
- In the lanes, "Merged on the forge during a push" reached its 5 s limit several times under load, also on the base of Task 7. It passed alone and in the full runs above. No limit was changed.

### Iteration 2

The first verify passed with warnings (`1eed4dfd`); the owner chose to fix them before finalize. The parent wrote the fixes, without a lane.

- **W1:** a withdrawn Plan gate says that its plan changed after the question. Two tests failed first for that reason.
- **W2:** the requirement "Plan lock" and its scenario name the code that `writePlan` gives, `wrong-phase`. No code changed.
- **W3:** moved to #458, which brings the amendment tool.
- **W4:** the table "Who acts next" below.
- **W5:** "Too many units" asserts that the limit is exceeded; "Stop during a base run" asserts that the report is closed and that a later resume adds no message. The other nine are accepted.
- **W6:** the Contracts table of `plan.md` is complete.
- `1eed4dfd..88e76b3c` was reviewed by `superspec.task-reviewer`: approved, two minors and a nit. They are fixed in `a93d9640` (one test, two documents), which came after the review and after the checks above.

### Run with a real agent

On the tree of `fe13aeca`, before the fixes of the final review: `pi-acp` with `claude-code/claude-haiku-5-5`, the app's container, MCP over HTTP, a small repository. A script outside the repository played the user through the view services.

- Define gate approved → `next_phase` → `write_plan` with two units → message about the base runs (both red) → `request_gate` → changes requested with a note → `write_plan` → round 2 → paused and resumed → approved with an edited build mode → `next_phase` → `build`.
- The Resume message woke the idle agent. The approval named the edited field and the note. The stored plan has the user's build mode.
- It stopped in `build` with the progress `ready`: the build tools do not exist yet (#458).
- Earlier starts failed in the scripts, before an agent ran a turn: a clone in another folder than the app's, and an environment that was not passed on, so the model was unknown.
- **Not covered:** the browser with a real agent, a restart in between, the orchestrator (its model had no key).

---

## Cases of #457

| Case | Evidence |
|---|---|
| The agent writes a plan, the user approves or requests changes in the web app | run above; `tests/web/composition/change-agent/plan-acceptance.test.ts` "From define to build"; journeys below |
| #40 tools refused outside their phase kinds | `packages/mcp/tests/domain/change-tools.test.ts` |
| #40 no tool takes an answer or outcome | the schemas in `packages/mcp/src/tools/change-plan.ts` and `change-moves.ts` |
| #40 review tools, `submit_verdicts`, findings in `get_status` | not part of this change: #460 |
| #54 coverage gaps are highlighted | journey "Coverage gap is marked" |
| #54 edits are part of the answer | journeys "Edit and approve", "Edits with Request changes"; `packages/requests/tests/user/answers.test.ts` "Edits roll back with the answer" |
| #54 a unit chip opens the unit dialog | not part of this change: #458 |
| #433 a receipt of another unit changes nothing | `tests/web/composition/units.test.ts` and `packages/units/tests/server/item-source.test.ts` "Receipt of another unit" |
| #433 an amendment makes the answer `stale` | `tests/web/composition/units.test.ts` "Amendment of the cited unit" |
| #433 one query | `packages/units/tests/server/item-source.test.ts` "Many units, one query" |

### Who acts next

One line per row of the table in `brainstorm.md`. The run with a real agent also went through the base runs, both answers, the approval and Resume.

| Wait or refusal | Trigger; who acts | Test |
|---|---|---|
| Base runs are going | the message after the last run; the agent | `packages/units/tests/server/base-reports.test.ts` "One message for all units"; `tests/web/composition/main-agent-messages.test.ts` "Stop during a base run" |
| The gate is refused | the tool's answer; the agent | `tests/web/composition/change-agent/plan-gate.test.ts` "Plan is not ready" |
| The gate is open, or closed with Later | the board; the user | `tests/journeys/board-changes.journey.ts` "Row shows every reason"; `tests/journeys/request-answer.journey.ts` "Question answers / Answer later" |
| The content changed while the user reads | the dialog; the user | `tests/e2e/review-plan-gate.check.ts` "Base run ends while the gate is open" |
| The plan can no longer be approved | the dialog; the user | `tests/e2e/review-plan-gate.check.ts` "Plan changed for the worse" |
| Approved | the answer; the agent | `tests/web/composition/change-agent/plan-acceptance.test.ts` "From define to build" |
| Changes requested | the answer; the agent | `tests/web/composition/change-agent/plan-gate.test.ts` "Next round of the Plan gate" |
| `next_phase` is refused for a missing gate | the tool's answer; the agent | `tests/web/composition/change-agent/moves.test.ts` "Every failing condition is returned" |
| `next_phase` is refused for an unmerged dependency | a message after the last merge; the agent | `tests/web/composition/change-messages.test.ts` "Last dependency is merged" |
| The iterations cap is reached | the Stuck request; the user, then the agent | `tests/web/composition/change-agent/moves.test.ts` "Return held by the cap"; `packages/requests/tests/user/answers.test.ts` "moves the request, queues one answer input" |
| The change is paused | the message of Resume; the agent | `tests/web/composition/change-messages.test.ts` "Resume wakes an idle main session through the outbox" |
| The user interrupted the agent | none, on purpose; the user | `tests/web/composition/change-messages.test.ts` "Interrupted agent is not woken by a merge" |

### Scenario ↔ journey

All in `tests/journeys/review-plan-gate.journey.ts`.

| Requirement | Scenario |
|---|---|
| Plan gate view | Plan is read in the gate |
| Order of the units | Order follows the dependencies |
| Coverage of the plan | Coverage gap is marked |
| What needs attention on a plan | Size limit can be accepted |
| Editing the classification | Edit and approve |
| Editing the classification | Edits survive closing |
| Editing the classification | Edits with Request changes |

**Scenarios of the view without a journey.** `plan.md` assigned them to other tests; `AGENTS.md` and the proposal ask for a journey per user scenario. The owner decided on 2027-01-02 to keep the seven journeys of the plan.

| Scenarios | Test |
|---|---|
| Plan changed for the worse · Plan written after the question · Edited unit is gone · Approved with edits · Base run ends while the gate is open · Change without a delta | technical checks, `tests/e2e/review-plan-gate.check.ts` |
| Run that did not end red · Independent units · Reasons of an escalation · Amended after the approval | `tests/web/plan-gate/` |
| Approval while a run is going · Approval of a plan with a gap | `tests/web/requests/refusal.test.ts` |

---

## Contract deviations

**Public**, all in the Contracts table of `plan.md`
- `PlanGuard.state` also answers `closed` and `paused`; `preparePlanGate` also answers `runs`; `UnitRepository` has three methods for the base report; `RequestRepository.byChangeKey` is new; supporting type exports. Needed by the spec but missing from the table. Approved by the owner on 2027-01-01.
- `PlanApprovalReads.runs` answers `VerifyRunListing[]`; neither `baseRunsOf` nor `BaseRunFact` is exported. Decided by the owner on 2027-01-02.
- `ChangePlans`, `ChangeMoves` (`@livespec/mcp`), `createRunRepository`, `RunRepository` (`@livespec/repo-git`): additive, used only here, under the owner's decision of 2027-01-02.
- `UnitRequestOpener` takes `unitVersion` in place of `planVersion`. Task 1 step 3 of the approved plan says so; the row was missing (iteration 2).

**Internal**
- `verify.started` in `REQUEST_DIALOG_EVENTS`; the fixture's `base-run` step and `markup` edit (rows completed in iteration 2).
- `PlanGateView.blocked`; `run-progress.ts` in `features/requests`; `REFUSAL_COPY.unmetPlan` and `runsGoing`; `AnswerDecision` answers `{ decision, after? }`.
- The draft of a Plan gate holds only what the user changed; the form sends complete edits.

---

## Rulings

- An edit that removes every tag reads `Tags: none`.
- The prompt set version stays 8: it exists only on this branch.
- With an iterations cap of 0, each `continue` allows one return. Several Resumes before the message is sent give one message.
- A scenario name, a file and a `Verify` command have at most 50 000 characters; an empty scenario name is accepted.

---

## Known limits

- **A finished unit after a return to `plan`** is green on the new base, so the plan cannot be approved and nobody can move the change on. It cannot happen yet: nothing in the app dispatches a unit. Added to #458, which brings the build tools.
- **An amendment that edits a unit adds no inferred tags.** Older than this change; no tool requests an amendment yet. Added to #458.
- **Waits left to other issues:** the last dependency removed by `setDependencies` (#458, no caller today); `dependencyBlock` changed from `start` to `build` while a change waits in `define` (#459).
- **A base run whose result cannot be stored** stays `running` until the app restarts or the plan is written again; a report that cannot be resumed at the start waits for the next start or tool call. Both need a failing database.
- **Two plan writes at once** can give one extra message about the base runs, never a lost one.
- `write_plan` refuses more than 200 scenarios in one unit and names the path.
- The dev fixture numbers the versions of a seeded plan itself.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `plan-gate--task-1` | `d14d6c28..c946484d` | clean | `e647d1e2` |
| 2 | `plan-gate--task-2` | `d14d6c28..80281759` | clean | `ca1f209e` |
| 3 | `plan-gate--task-3` | `d14d6c28..ace1106b` | clean | `016d8e3a` |
| 4 | `plan-gate--task-4` | `050ff9ea..2bb4172b` | clean after 1 fix round | `53ab63a9` |
| 5 | `plan-gate--task-5` | `050ff9ea..49b185e8` | clean after 1 fix round | `b39a3259` |
| 6 | `plan-gate--task-6` | `c16928d0..517fd98d` | clean after 2 fix rounds | `bd4f6afa` |
| 7 | `plan-gate--task-7` | `6276f3c6..d0aa3cdc` | clean after 3 fix rounds | `67f2e8b8` |
| 8 | `plan-gate--task-8` | `ebb728f1..d68e3e53` | clean after 1 fix round | `701ada1e` |
| 9 | `plan-gate--task-9` | `ad21c491..4987d13f` | clean after 2 fix rounds | `3d6b32af` |
| 10 | `plan-gate--task-10` | `9440a33a..690eb144` | clean | `6ea3b1cb` |
| 11 | `plan-gate--task-11` | `fe13aeca..a8c214b3` | approved, minors fixed | `df71bd93` |
| Final review | `plan-gate--final` | `0bafce12..86310f3d` | `a897bf7f` approved; its two minors are fixed in `86310f3d`, which was not reviewed again | `b3074d4a` |

The final review read `d14d6c28..0bafce12` in two parts: packages and composition root (one Important, the first known limit above; minors fixed or accepted), web app and documents (approved; minors fixed or accepted).

---

## Next step

Run `/opsx-verify`.
