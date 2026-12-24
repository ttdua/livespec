# Apply Receipt

**Change**: `ui-timelines`
**Iteration**: `2`
**Applied at**: `2026-12-24 10:56`
**Executor**: `subagent-driven-development`

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-timelines`
- **Worktree branch**: `ui-timelines`
- **Feature branch**: `change/ui-timelines`
- **Base branch**: `main`

---

## Commits

- **Range**: `10f249ac..478d8168`, followed by the commit of this receipt
- **Count**: `121`
- `main` at `7eec0e3a` is merged in (`0d7fae38`, adaptations `5a813455`), so the range also holds `main`'s commits.
- After the receipt, two `shortcut:` comments were removed (their limits are in #348 and #350), and 23 unpushed commits were rewritten to drop unrelated model text from one recorded cache entry. The code at the head did not change; the hashes here are the new ones.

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
- Migration name: `202701030001_sessions_detail_and_hold`, after `main`'s `202701030000_sessions_turns`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `ui-timelines--task-1` | `10f249a..071957d` | clean | `239eff8e` |
| 2 | `ui-timelines--task-2` | `10f249a..f246238` | clean after 1 fix round | `929ee3e2` |
| 3 | `ui-timelines--task-3` | `df8c70c..5eda108` | clean after 1 fix round | `af6e3cca` |
| 4 | `ui-timelines--task-4` | `2e3527e..d16a705` | clean after 2 fix rounds | `4e291d11` |
| 5 | `ui-timelines--task-5` | `bdabb9f..16a63cc` | clean after 1 fix round | `43f450d0` |
| 6 | `ui-timelines--task-6` | `10f249a..0d6355a` | clean after 1 fix round | `5e03c98c` |
| 7 | `ui-timelines--task-7` | `acd95df..71eca9a` | clean after 1 fix round | `20d7f463` |
| 8 | `ui-timelines--task-8` | `7f5e1b1..11d6008` | clean after 1 fix round | `1a4a1ff3` |
| 9 | `ui-timelines--task-9` | `e9ed662..139263f` | clean after 1 fix round | `6a425018` |
| 10 | `ui-timelines--task-10` | `da146cd..26b5204` | clean after 1 fix round | `4d8aa988` |
| 11 | `ui-timelines--task-11` | `948bc9e..6010de4` | clean after 1 fix round | `715cccc7` |
| 12 | `ui-timelines--task-12` | `e9ed662..932188f` | clean, no fix round | `b23f2672` |
| 13 | `ui-timelines--task-13` | `948e41c..0842185` | clean after 1 fix round | `3596dab7` |
| 14 | `ui-timelines--task-14` | `948e41c..7556fe1` | clean after 1 fix round | `6d4fe19b` |

Work after the lanes, on `ui-timelines` itself: merge of `main` (`0d7fae38`, `5a813455`) and the fix wave of the final whole-branch review (`34338c99..50be16d5`). The scoped re-review approved both, with two minors left open.

Iteration 2 closed the findings of `verify.md` (iteration 1) on `ui-timelines` itself, `b6427a94..478d8168`: one implementer, review after 1 fix round approved.

- C1: every spec item shows its kind, a source that is a living spec item its title. The delta says what stands for a state.
- C2: the delta describes the seed rule the repository checks.
- W1 to W3: tests for the status 409, the last step of `ensure`, and rows without a dialog. W4: the deviations above.

---

## Validation (iteration 1)

| Command | Commit | Result |
|---|---|---|
| `task check` | `a217ed94` | exit 0; unit 9310 pass, 4 skip, 0 fail |
| `task e2e:playwright` | `50be16d5` | 209 passed; later commits change only `openspec/`, `.e2e/cache` and two removed code comments |
| `task e2e:journeys:replay` | `1e822dd7` | 206 of 206, two runs in a row, no model call |

- Before the merge of `main`, journeys timed out under heavy machine load. In alternating runs, the base commit failed too (one of its two usable runs) at a load of 72 to 192; below 60 at the start, both sides passed 3 of 3.
- One `task check` before the merge failed on `dialog_outside_turn_is_cancelled_and_warned` (`pi-acp`). This change edits no Rust file; the test passed 10 of 10 alone. Its cause is not diagnosed.
- Not run: `task test:os`, the real-agent smoke tests.

---

## Scenario and journey matrix

| Scenario | Journey file | Title | Cache entry |
|---|---|---|---|
| Row opens the change dialog | `tests/journeys/board-changes.journey.ts` | Board rows open dialogs / Row opens the change dialog | `a2e839da` |
| Row opens the Shaping dialog | `tests/journeys/board-shapings.journey.ts` | Board rows open dialogs / Row opens the Shaping dialog | `91e84c7b` |
| Change dialog opens | `tests/journeys/timeline-change.journey.ts` | Change dialog / Change dialog opens | none (no `act`: deep link or route) |
| Cost of the change | `tests/journeys/timeline-change.journey.ts` | Change dialog / Cost of the change | none (no `act`: deep link or route) |
| Related items are grouped | `tests/journeys/timeline-change.journey.ts` | Change related items / Related items are grouped | none (no `act`: deep link or route) |
| Gate answer on its phase | `tests/journeys/timeline-change.journey.ts` | Requests and change reviews on their phase / Gate answer on its phase | none (no `act`: deep link or route) |
| Open question marks its row | `tests/journeys/timeline-change.journey.ts` | Waiting requests on rows / Open question marks its row | none (no `act`: deep link or route) |
| Loop shows as new rows | `tests/journeys/timeline-change.journey.ts` | Change timeline rows / Loop shows as new rows | none (no `act`: deep link or route) |
| Earlier define row | `tests/journeys/timeline-change.journey.ts` | Replaced documents / Earlier define row | `31fd7fcf`, `3363df87` |
| Unit line expands to its steps | `tests/journeys/timeline-change.journey.ts` | Unit steps / Unit line expands to its steps | `124bb601` |
| Step opens its session | `tests/journeys/timeline-change.journey.ts` | Unit step names / Step opens its session | `5c6e2bd5`, `94c8136d` |
| Remaining phases are muted | `tests/journeys/timeline-change.journey.ts` | Expected steps / Remaining phases are muted | none (no `act`: deep link or route) |
| Red unit step shows its output | `tests/journeys/timeline-change.journey.ts` | Row detail content / Red unit step shows its output | `19beddef`, `dcff7951` |
| Row without data | `tests/journeys/timeline-change.journey.ts` | Row details / Row without data | `9b4e1623` |
| Expanded rows stay expanded | `tests/journeys/timeline-change.journey.ts` | Row details / Expanded rows stay expanded | `794fe77d`, `f4933c81` |
| Unknown change | `tests/journeys/timeline-change.journey.ts` | Change dialog / Unknown change | none (no `act`: deep link or route) |
| Shaping dialog opens | `tests/journeys/timeline-shaping.journey.ts` | Shaping dialog / Shaping dialog opens | none (no `act`: deep link or route) |
| Thread is read in the dialog | `tests/journeys/timeline-shaping.journey.ts` | Shaping thread / Thread is read in the dialog | none (no `act`: deep link or route) |
| Outcome links the changes | `tests/journeys/timeline-shaping.journey.ts` | Shaping dialog / Outcome links the changes | `15bd12a2` |
| Request-changes round is a new row | `tests/journeys/timeline-shaping.journey.ts` | Shaping timeline / Request-changes round is a new row | none (no `act`: deep link or route) |
| Shaping session after repeated failures | `tests/journeys/timeline-shaping.journey.ts` | New session of a Shaping / Shaping session after repeated failures | `b5f6d612` |
| Session opens from the change | `tests/journeys/timeline-session.journey.ts` | Session dialog / Session opens from the change | `09390e15` |
| Diff of an edited file | `tests/journeys/timeline-session.journey.ts` | Session activity / Diff of an edited file | `d23357fb` |
| Older activity loads on request | `tests/journeys/timeline-session.journey.ts` | Activity pages / Older activity loads on request | `9a0651f2` |
| Input states | `tests/journeys/timeline-session.journey.ts` | Session Inputs / Input states | none (no `act`: deep link or route) |
| Pause from the dialog | `tests/journeys/timeline-actions.journey.ts` | Pause and resume a change / Pause from the dialog | `8793c66e` |
| Main session is replaced | `tests/journeys/timeline-actions.journey.ts` | New session of a change / Main session is replaced | `06b2e91b` |
| Resume from the dialog | `tests/journeys/timeline-actions.journey.ts` | Pause and resume a change / Resume from the dialog | `c8c2f4a2` |
| Interrupt stops the turn | `tests/journeys/timeline-actions.journey.ts` | Interrupt a change / Interrupt stops the turn | `4e52ad77` |
| Stop closes the subagent | `tests/journeys/timeline-actions.journey.ts` | Stop a subagent / Stop closes the subagent | `371408e6` |
| Old change link opens the dialog | `tests/journeys/timeline-actions.journey.ts` | Timeline page links / Old change link opens the dialog | none (no `act`: deep link or route) |
| Clone progress is held by the fixture | `tests/journeys/connections-projects.journey.ts` (existing) | unchanged | unchanged |

---

## Follow-up issues

- `session-pool`: #305, #347, #348, #349, #352
- `orchestrator`: #350
- `web-ui`: #351, #353, #355, #356
- `workflow-core`: #354, #357
- Tests and dev fixture: #358, #359, #360, #361

---

## Next step

Run `/opsx-verify`.
