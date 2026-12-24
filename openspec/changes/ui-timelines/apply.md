# Apply Receipt

**Change**: `ui-timelines`
**Iteration**: `4`
**Applied at**: `2026-12-24 21:38`
**Executor**: `subagent-driven-development`

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-timelines`
- **Worktree branch**: `ui-timelines`
- **Feature branch**: `change/ui-timelines`
- **Base branch**: `main`

---

## Commits

- **Range**: `9c0ff98b..d79248c5`, followed by the commit of this receipt
- **Count**: `135`
- The branch was rebased three times onto `origin/main`, last at `b16474c6`. It is linear: the lane merges and the earlier merge of `main` no longer exist, and every hash here is the new one.
- Intermediate commits were not tested one by one after the rebases; the head was.

---

## Tasks

- **Completed**: `51 of 51` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

Public:

- `StatePatch` (`@livespec/session-pool`): no `holdAfter`; only `setHold` and `restoreHold` write it, so a state write cannot overwrite a fresh interrupt. Approved by the owner on 2026-12-23.
- `SessionsTables`: a `type` instead of an `interface`, because Kysely's `$extendTables` needs the implicit index signature. Approved by the owner on 2026-12-23.
- `session.state-changed`: same payload, also published with an unchanged state when a wait after an interrupt ends and when the effort changes, because the dialog shows both. Approved by the owner on 2026-12-24.
- `phaseEntryKey` (`@livespec/changes`): new export, because the timeline held a second copy of the key format. Additive. Approved by the owner on 2026-12-24.
- `session.state-changed`: `state` also takes `resting`, the state `fix-loop` added on `main`. Approved by the owner on 2026-12-24.
- `SessionPoolDeps`: new required field `paths`, because an agent names files under the resolved working directory, so diff paths stayed absolute behind a symlink. The composition root is the only production caller. Approved by the owner on 2026-12-24.
- `lineDiff`: same signature, now the fewest removed and added lines; past about 700 changed lines the old, coarser result.

Internal:

- `reloadRetryDelay`, now `retryDelay` in `lib/shared/domain`: a failed live reload is retried after 1, 2 and 4 s.
- `UnitLine.status` optional and `UnitStep.outcome` `stopped`: an earlier phase row keeps its content.
- `changeRows`, `rowDetail`, `shapingRowDetail`: own signatures, because their facts differ. `timelineStepId` and `parseTimelineStepId` are new.
- `RelatedGroup` reference: `ref` optional, absent for a spec item the delta adds.
- `useActivity`, `useThread`, `useSessionInputs`: take `{ version, latest }`.
- `mergeActivity`: returns the rows only. `createMutationCover`: takes an optional timer and covers for at most 10 s.
- `ShapingSessions.ensure`: answers `none` in two more cases of `main`'s replacement limits.
- `TimelineStamps`: gains `activity(id)`, the counter only the newest activity page follows.
- `LabelledReference`, also in a detail block and a Shaping outcome: `ref` optional, new `itemKind`, the kind of a spec item in words.
- Findings of a Shaping body: carry `seq`, their stable key.
- `UiAdapters`: also gains `agentSandbox` and `sessionScratch`, so the dev fixture can replace `main`'s read-only locks.
- Fixture `driveSession`: also takes `acknowledge`.
- `redactSecrets`: replaces overlapping matches as one instead of longest first, which could leave the end of a secret.
- `ChangeFacts`: gains `attempts` and `sessions`; `SessionFacts` gains `taskId`; `TimelineFactsDeps` gains `fixLoop`. A unit the fix loop is building has no receipt that names its session.
- `UnitStep.outcome`: also `cancelled`.
- `sessionLabel` and `sessionItems`: take one object with units, rounds, surveys, attempts and sessions; `reviewRow` also takes the sessions. The session dialog of a change makes one more fixed read.
- `redactPath`: new, takes every form of the working directory; `secretForms` is new.
- `TimelineSeedPorts` (dev fixture): gains `approveReview` and `answers.requestChanges`.
- Migration name: `202701040002_sessions_detail_and_hold`, after `main`'s `202701040001_fixloop_create_tables`. A local database that ran an earlier name of it must be recreated.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `ui-timelines--task-1` | `9c0ff98b..296b992f` | clean | — |
| 2 | `ui-timelines--task-2` | `9c0ff98b..3f91b0f0` | clean after 1 fix round | — |
| 3 | `ui-timelines--task-3` | `fe5fe237..80c39eea` | clean after 1 fix round | — |
| 4 | `ui-timelines--task-4` | `61be020e..5f383da3` | clean after 2 fix rounds | — |
| 5 | `ui-timelines--task-5` | `630c6063..be022ec7` | clean after 1 fix round | — |
| 6 | `ui-timelines--task-6` | `9c0ff98b..f9f8b9db` | clean after 1 fix round | — |
| 7 | `ui-timelines--task-7` | `113c4fd9..e02f88d6` | clean after 1 fix round | — |
| 8 | `ui-timelines--task-8` | `6105412d..1c502d2d` | clean after 1 fix round | — |
| 9 | `ui-timelines--task-9` | `29af5dbb..e2654bed` | clean after 1 fix round | — |
| 10 | `ui-timelines--task-10` | `b8acc074..bacc4c4d` | clean after 1 fix round | — |
| 11 | `ui-timelines--task-11` | `e580849d..dd934dd7` | clean after 1 fix round | — |
| 12 | `ui-timelines--task-12` | `29af5dbb..9db7ff9d` | clean, no fix round | — |
| 13 | `ui-timelines--task-13` | `9595d1d5..55cc3e6d` | clean after 1 fix round | — |
| 14 | `ui-timelines--task-14` | `9595d1d5..3571da03` | clean after 1 fix round | — |

Work after the lanes, on `ui-timelines` itself: adaptation to `main` (`145a5665`) and the fix wave of the final whole-branch review (`bed72768..8c4b5447`). The scoped re-review approved both, with two minors left open.

Iteration 2 closed the findings of `verify.md` (iteration 1) on `ui-timelines` itself, `29a4fd7a..c664a2a8`: one implementer, review after 1 fix round approved.

- C1: every spec item shows its kind, a source that is a living spec item its title. The delta says what stands for a state.
- C2: the delta describes the seed rule the repository checks.
- W1 to W3: tests for the status 409, the last step of `ensure`, and rows without a dialog. W4: the deviations above.

---

## Iteration 4

`79f299fc..d79248c5`. Closed the findings of `verify.md` (iteration 3): one implementer, review approved without a fix round.

- **C1:** a scout that replaces another one after a restart keeps its task in the label. Reviewers had the same mistake in their label and their links; both are fixed.
- **W1, W6:** three browser checks and four stronger tests. **W2 to W4, W7, S1 to S3:** corrected in the texts.
- **Open, for the owner:** when a restart replaces a main session that was still starting, the change keeps the old session's id. `Interrupt` is then not offered, and the changes service answers ok without stopping the new session. The cause is in `packages/changes` on `main`, which this change does not touch there. Decided by the owner on 2026-12-24: tracked in #388, not fixed here.

Two later texts, a scenario's example values and one sentence of `design.md`, are in the commit of this receipt.

---

## Iteration 3

`c664a2a8..3a9f2863`. Requested by the owner: rebase onto `main`, which had dropped Playwright, and close the warnings of `verify.md` (iteration 2).

- **`main`:** the Shaping review as a request (#362), e2e Army as the only browser runner (#374), `fix-loop` (#373), #384 and #387.
- **Browser checks:** the Playwright files are gone. Their tests are technical checks with `agent.act`; the review found each as strong as before or stronger.
- **W2 to W5 of iteration 2:** diff paths behind a symlink, a source without a living spec item, line counts of an edit with several hunks, the dialog opened from `Sources`.
- **Reviews:** product and checks after the rebase, then the merge with `fix-loop`; one fix round each, approved. The last fix (`redact.ts`, a short form of a secret path) was made by the parent after the final review and has not been reviewed separately.
- **For the owner:** four entries in `tests/repo/native-actions.json` (one action, `scrollActivityTo`; three that only read or wait) and a new rule in the `test-determinism` delta. Approved by the owner on 2026-12-24.

Validation of this iteration before the last fix and rebase: `task check` exit 0, 10,145 pass, 4 skip; strict replay of the `timelines-*` checks (37) and `timeline-*` journeys (29). The whole suites on the final head are run by `/opsx-verify`.

---

## Validation (iteration 1)

The hashes are those of the rebased commits; the runs were made before the rebases.

| Command | Commit | Result |
|---|---|---|
| `task check` | `5831144f` | exit 0; unit 9310 pass, 4 skip, 0 fail |
| `task e2e:playwright` | `8c4b5447` | 209 passed; later commits change only `openspec/`, `.e2e/cache` and two removed code comments |
| `task e2e:journeys:replay` | `ae1c0b30` | 206 of 206, two runs in a row, no model call |

- Before the merge of `main`, journeys timed out under heavy machine load. In alternating runs, the base commit failed too (one of its two usable runs) at a load of 72 to 192; below 60 at the start, both sides passed 3 of 3.
- One `task check` before the merge failed on `dialog_outside_turn_is_cancelled_and_warned` (`pi-acp`). This change edits no Rust file; the test passed 10 of 10 alone. Its cause is not diagnosed.
- Not run: `task test:os`, the real-agent smoke tests.

---

## Scenario and journey matrix

| Scenario | Journey file | Title | Cache entry |
|---|---|---|---|
| Row opens the change dialog | `tests/journeys/board-changes.journey.ts` | Board rows open dialogs / Row opens the change dialog | `b88783a5` |
| Row opens the Shaping dialog | `tests/journeys/board-shapings.journey.ts` | Board rows open dialogs / Row opens the Shaping dialog | `33ffdc23` |
| Change dialog opens | `tests/journeys/timeline-change.journey.ts` | Change dialog / Change dialog opens | none (no `act`: deep link or route) |
| Cost of the change | `tests/journeys/timeline-change.journey.ts` | Change dialog / Cost of the change | none (no `act`: deep link or route) |
| Related items are grouped | `tests/journeys/timeline-change.journey.ts` | Change related items / Related items are grouped | none (no `act`: deep link or route) |
| Gate answer on its phase | `tests/journeys/timeline-change.journey.ts` | Requests and change reviews on their phase / Gate answer on its phase | none (no `act`: deep link or route) |
| Open question marks its row | `tests/journeys/timeline-change.journey.ts` | Waiting requests on rows / Open question marks its row | none (no `act`: deep link or route) |
| Loop shows as new rows | `tests/journeys/timeline-change.journey.ts` | Change timeline rows / Loop shows as new rows | none (no `act`: deep link or route) |
| Earlier define row | `tests/journeys/timeline-change.journey.ts` | Replaced documents / Earlier define row | `4ec5f072`, `e6cb3920` |
| Unit line expands to its steps | `tests/journeys/timeline-change.journey.ts` | Unit steps / Unit line expands to its steps | `29eef03e` |
| Step opens its session | `tests/journeys/timeline-change.journey.ts` | Unit step names / Step opens its session | `5ad34819`, `f8d60ef9` |
| Remaining phases are muted | `tests/journeys/timeline-change.journey.ts` | Expected steps / Remaining phases are muted | none (no `act`: deep link or route) |
| Red unit step shows its output | `tests/journeys/timeline-change.journey.ts` | Row detail content / Red unit step shows its output | `1eb6f306`, `cc35f5aa` |
| Row without data | `tests/journeys/timeline-change.journey.ts` | Row details / Row without data | `1e6ba5cb` |
| Expanded rows stay expanded | `tests/journeys/timeline-change.journey.ts` | Row details / Expanded rows stay expanded | `96a3123a`, `ef52b53f` |
| Unknown change | `tests/journeys/timeline-change.journey.ts` | Change dialog / Unknown change | none (no `act`: deep link or route) |
| Shaping dialog opens | `tests/journeys/timeline-shaping.journey.ts` | Shaping dialog / Shaping dialog opens | none (no `act`: deep link or route) |
| Thread is read in the dialog | `tests/journeys/timeline-shaping.journey.ts` | Shaping thread / Thread is read in the dialog | none (no `act`: deep link or route) |
| Outcome links the changes | `tests/journeys/timeline-shaping.journey.ts` | Shaping dialog / Outcome links the changes | `b3e67c34` |
| Request-changes round is a new row | `tests/journeys/timeline-shaping.journey.ts` | Shaping timeline / Request-changes round is a new row | none (no `act`: deep link or route) |
| Shaping session after repeated failures | `tests/journeys/timeline-shaping.journey.ts` | New session of a Shaping / Shaping session after repeated failures | `f6a73985` |
| Session opens from the change | `tests/journeys/timeline-session.journey.ts` | Session dialog / Session opens from the change | `f4fb1206` |
| Diff of an edited file | `tests/journeys/timeline-session.journey.ts` | Session activity / Diff of an edited file | `d38b2f14` |
| Older activity loads on request | `tests/journeys/timeline-session.journey.ts` | Activity pages / Older activity loads on request | `c713ea02` |
| Input states | `tests/journeys/timeline-session.journey.ts` | Session Inputs / Input states | none (no `act`: deep link or route) |
| Pause from the dialog | `tests/journeys/timeline-actions.journey.ts` | Pause and resume a change / Pause from the dialog | `365b0721` |
| Main session is replaced | `tests/journeys/timeline-actions.journey.ts` | New session of a change / Main session is replaced | `39549a16` |
| Resume from the dialog | `tests/journeys/timeline-actions.journey.ts` | Pause and resume a change / Resume from the dialog | `67722cf1` |
| Interrupt stops the turn | `tests/journeys/timeline-actions.journey.ts` | Interrupt a change / Interrupt stops the turn | `f9f4159f` |
| Stop closes the subagent | `tests/journeys/timeline-actions.journey.ts` | Stop a subagent / Stop closes the subagent | `221dccb0` |
| Old change link opens the dialog | `tests/journeys/timeline-actions.journey.ts` | Timeline page links / Old change link opens the dialog | none (no `act`: deep link or route) |
| Clone progress is held by the fixture | `tests/journeys/connections-projects.journey.ts` (existing) | unchanged | unchanged |

---

## Follow-up issues

Several of the first issues were merged into others since; these are the open ones.

- `session-pool`: #305, #347, #352
- `workflow-core`: #354, #388
- `web-ui`: #351, #353, #360, #389
- `foundation`: #267, #272; `agents`: #314

---

## Next step

Run `/opsx-verify`.
