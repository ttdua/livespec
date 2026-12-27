# Verification Report

**Change**: `ui-request-frame`
**Verified at**: `2026-12-27 13:16`
**Iteration**: `3`
**Verifier**: `superspec.verifier` (requirement, scenario and contract evidence, collected in iteration 1), `superspec.task-reviewer` (Task 11) and the parent session (all runs below; in iteration 2 it checked again that every cited line and test title exists, compared the cited files with iteration 1, and read the code and checks of iteration 2; in iteration 3 it read the diff of Task 11 and did not collect the other evidence again)

Path shorthand, under `apps/web/src/lib/` unless noted: `F/` = `features/requests/`; `R`, `A` = `tests/journeys/request-{read,answer}.journey.ts`; `EA`, `EL`, `ER`, `EM`, `EC` = `tests/e2e/requests-{answer,live,render,remote,request-count}.check.ts`; `LIVE` = `tests/e2e/live.check.ts`; `W/` = `tests/web/`; `CAT` = `packages/contracts/tests/events/catalog.test.ts`; `J` = `tests/repo/journeys.test.ts`.

---

## 1. Structural Validation

- [x] The command passes for this change

```text
$ openspec validate ui-request-frame --strict
Change 'ui-request-frame' is valid        (exit 0)
```

---

## 2. Task Completion

- [x] Every box is ticked: 35 ticked, 0 open. The verifier found the work of a sample of each group in the code.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: every requirement has implementing code
- [x] REMOVED: not applicable, none
- [x] RENAMED: not applicable, none

The parent checked by script that every cited `file:line` exists. Of the cited files, only `use-chip-refresh.svelte.ts`, `reference-of.ts` and the dev fixture changed since iteration 1. `main` was merged at `f36d7e3d`; it left the six requirements modified at that time as they were; the seventh, of `ui-chat`, was taken from the merged spec.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Request dialog | ADDED | Pass | `F/kinds.ts:7`; `routes/dialog-kinds.ts:21`; `features/references/domain/dialog-of.ts:8,29`; `request-views.service.ts:56` (ask as title); `request-notifier.ts:81`; `use-browser-notifications.svelte.ts:35` |
| Request header | ADDED | Pass | `F/domain/view.ts:11-32`; `RequestHeader.svelte:22-38`; `RequestMain.svelte:41-54` |
| Request evidence | ADDED | Pass | `F/domain/shown-reference.ts:3-17`; `ShownItem.svelte:19-30`; `features/references/domain/chip-view.ts:25-32` |
| Agent briefing | ADDED | Pass | `Briefing.svelte:24-40`; `RequestMain.svelte:75` |
| Discussion in the dialog | ADDED | Pass | `Discussion.svelte:23-70`; `schemas/discussion.schema.ts:8-15`; `view.ts:62-70`; `use-request-panel.svelte.ts:30-35` |
| Answer options | ADDED | Pass | `AnswerArea.svelte:23`; `AnswerOptions.svelte:75-108`; `schemas/answer.schema.ts:38-73` |
| Answering in the dialog | ADDED | Pass | `AnswerOptions.svelte:61-72`; `request-views.service.ts:64-74`; `requests.remote.ts:39-50` |
| Refused submit | ADDED | Pass | `F/domain/refusal.ts:45-59`; `use-answer-form.svelte.ts:128-140` |
| Submit shortcut | ADDED | Pass | `use-submit-shortcut.svelte.ts:19-28`; `domain/submit-shortcut.ts:5` |
| Question answers | ADDED | Pass | `domain/answer-choices.ts:30`; `AnswerOptions.svelte:156-171`; `answer-mode.ts:53` |
| Request changes in the dialog | ADDED | Pass | `answer-mode.ts:44-55`; `RequestOutcome.svelte:28-30`; `RequestMain.svelte:83` |
| Changed content blocks the answer | ADDED | Pass | `domain/request-version.ts:13-30`; `AnswerOptions.svelte:177`; `use-answer-form.svelte.ts:89-95` |
| Shown content waits for the reload | ADDED | Pass | `use-request-panel.svelte.ts:24-29`; `LiveChip.svelte` |
| Settled requests ignore their evidence | ADDED | Pass | `request-version.ts:19-21` |
| Submit on changed content | ADDED | Pass | `refusal.ts:49-52`; `domain/submission.ts:46-48` |
| Draft answer | ADDED | Pass | `use-answer-draft.svelte.ts:11-26`; `use-request-reads.svelte.ts:40`; `AnswerOptions.svelte:141-142`; `domain/answer-draft.ts:15-19` |
| Closed requests and earlier rounds | ADDED | Pass | `RequestOutcome.svelte:31-51`; `EarlierRounds.svelte:19-57`; `domain/rounds.ts:7-19` |
| Request related groups | ADDED | Pass | `domain/related.ts:9-95`; `RequestRelated.svelte:19-35` |
| Main view per request kind | ADDED | Pass | `F/request-views.ts:31-43`; `kinds.ts:16`; `RequestMain.svelte:68-74` |
| Request dialog remote functions | ADDED | Pass | `requests.remote.ts:24-65`; `use-answer-form.svelte.ts:71-72`; `use-discussion.svelte.ts:40-42` |
| Request dialog responses | ADDED | Pass | `requests.remote.ts:46-49,63-64` |
| Request dialog budget | ADDED | Pass | `RequestMain.svelte:33`; `RequestRelated.svelte:16`; `use-version-at-open` and `first-load.ts`; `features/references/hooks/use-chip-refresh.svelte.ts`; `domain/once-per-flush.ts` |
| Request dialog wiring | ADDED | Pass | `wire-request-dialog.ts:7-16`; `wire.ts:875-876`; `request-item-source.ts:17-27` |
| Domain event catalog | MODIFIED | Pass | `catalog.ts:184,252`; `reviews/src/server/rounds.ts:311-323`; `units/src/domain/evidence.ts:262`; `decider-system-one/src/server/decision-events.ts:73` |
| Composer prefilled from the dialog below | MODIFIED | Pass | `request-views.service.ts:58` (`itemVersion`); `use-below-dialog.svelte.ts:25`; `reference-of.ts:16` |
| Notification links | MODIFIED | Pass | `features/notifications/domain/link.ts:4`; `request-notifier.ts:81` |
| Discussion does not answer | MODIFIED | Pass | `packages/requests/src/domain/thread.ts:12-44`; `server/run-command.ts:101` |
| Request reference items | MODIFIED | Pass | `packages/requests/src/server/item-source.ts:7-48` |
| Content changed banner | MODIFIED | Pass | `staleness.ts:13-28`; `use-dialog-item.svelte.ts:86-97`; `DialogFrame.svelte:33-64` |
| Seeding outside the agent | MODIFIED | Pass | `tests/repo/journeys-check.ts:14`; `tests/journeys/support/seed.ts:229`; `dev-fixture/server/request-seed.ts` |

---

## 4. Scenario Coverage

- [x] Every scenario of the delta specs maps to a test or, for one, to the typecheck; clauses that no test asserts are listed under Findings
- [x] The project test commands were run fresh: `task check` on `e09536cc`, the other three on `4b1cf90e`, after which only one assertion of a unit test changed

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | unit tests 12767 pass, 4 skip, 0 fail; lint, Rust, Go and web build pass |
| `task test:os` | 0 | 35 pass, 2 skip, 0 fail |
| `task e2e:technical:replay` | 0 | 305 of 305 pass, 373 steps replayed |
| `task e2e:journeys:replay` | 0 | 301 of 301 pass, 394 steps replayed |

All four passed at the first attempt.

"asserted" means that the verifier opened the test and found the THEN clauses asserted.

| Scenario | Test | Clauses |
|---|---|---|
| Request opens from the chat | R: "Request dialog / Request opens from the chat" | asserted |
| Waiting row opens the request | R: "Request dialog / Waiting row opens the request" | asserted |
| Unknown request | ER: "Unknown request" | asserted |
| Question header | R: "Request header / Question header" | asserted |
| Evidence opens on top | R: "Request evidence / Evidence opens on top" | asserted |
| Changed evidence is marked | ER: "Changed evidence is marked" | asserted |
| Change evidence is not marked | `W/requests/view.test.ts`: "Change evidence is not marked, a requirement is, and a session is no chip"; `W/references/chip-view.test.ts`: "a system-built chip never shows the changed mark" | asserted (two units) |
| Unsupported claim is marked | R: "Agent briefing / Unsupported claim is marked" | asserted |
| Message does not answer | A: "Discussion in the dialog / Message does not answer" | asserted |
| Reply arrives live | EL: "Reply arrives live" | asserted |
| Blank message is refused | EA: "Blank message is refused" | asserted |
| Too long message is refused | EA: "Too long message is refused"; `answer-schema.test.ts` | asserted |
| Closed request has no message box | ER: "Closed request has no message box" | asserted |
| Recommended option is not chosen | R: "Answer options / Recommended option is not chosen" | asserted |
| Submit without a choice | A: "Answer options / Submit without a choice" | asserted |
| Option that needs notes | A: "Answer options / Option that needs notes" | asserted |
| Answer a question | A: "Answering in the dialog / Answer a question" | asserted |
| Failed submit keeps the input | EA: "Failed submit keeps the input" | asserted |
| Open findings refuse a gate | `W/requests/request-views.service.test.ts`: "Open findings refuse a gate"; `refusal.test.ts`: "open-findings" row | asserted (two units) |
| Refused Shaping review | same service file: "Refused Shaping review"; `refusal.test.ts`: "shaping-refused" row | asserted (two units) |
| Submit with the keyboard | A: "Submit shortcut / Submit with the keyboard" | asserted |
| Shortcut in the message box | EA: "Shortcut in the message box" | asserted |
| Own answer | A: "Question answers / Own answer" | asserted |
| Answer later | A: "Question answers / Answer later" | asserted |
| Blocking question | ER: "Blocking question" | asserted |
| Request changes on a gate | A: "Request changes in the dialog / Request changes on a gate" | asserted |
| Gate that awaits a revision | R: "Request changes in the dialog / Gate that awaits a revision" | asserted |
| Request changes without notes | EA: "Request changes without notes"; `answer-schema.test.ts` | asserted |
| Where it is offered | `W/requests/answer-mode.test.ts`: "Where it is offered" | asserted (view model) |
| Evidence changes while open | EL: "Evidence changes while open" | asserted |
| Answered in another tab | EL: "Answered in another tab" | asserted |
| New finding of a gate | `W/requests/request-version.test.ts`: "New finding of a gate" | asserted |
| Own answer raises no banner | EL: "Own answer raises no banner" | asserted |
| Revision waits for the reload | EL: "Revision waits for the reload" | asserted |
| Closed request ignores its evidence | `request-version.test.ts`: "Closed request ignores its evidence" | asserted |
| Awaited revision arrives | EL: "Awaited revision arrives" | asserted (round 2 only inferred) |
| Content changed at submit | EA: "Content changed at submit" | asserted |
| Chosen option removed before the submit | EA: "Chosen option removed before the submit"; service test; `refusal.test.ts` | asserted |
| Draft answer survives closing | A: "Draft answer / Draft answer survives closing" | asserted |
| Option removed by a revision | EL: "Option removed by a revision" | asserted |
| Draft cannot be read | EA: "Draft cannot be read" | asserted |
| Notes too large to save | EA: "Notes too large to save" | asserted |
| Submitted draft stays gone | EA: "Submitted draft stays gone" | asserted |
| Answered request | R: "Closed requests and earlier rounds / Answered request" | asserted |
| Withdrawn request | ER: "Withdrawn request" | asserted |
| Earlier rounds are folded | R: "Closed requests and earlier rounds / Earlier rounds are folded" | asserted |
| Groups of a question | R: "Request related groups / Groups of a question" | asserted |
| Item cited twice | `W/requests/related.test.ts`: "Item cited twice" | asserted |
| Kind without a view | A: "Main view per request kind / Kind without a view" | asserted |
| Registering a view | `W/requests/request-views.test.ts`: "a registered view is found by its kind", "another entry for the kind throws and keeps the first" | asserted |
| Unknown request is refused | EM: "Unknown request is refused"; `W/requests/requests-remote.test.ts`: same title | asserted |
| Same request twice in the stack | EA: "Same request twice in the stack" | asserted |
| Answer updates in the same request | EM: "Answer updates in the same request" | asserted |
| Small and large request | EC: "Small and large request", "Request over a page that shows some of its chips", "Chip the page already held shows the current state" | asserted |
| Request dialog resolves | `W/composition/request-dialog.test.ts`: "Request dialog resolves" | asserted |
| Catalog is closed and complete | CAT: same title | asserted |
| Payloads carry their subjects | CAT: "one payload sample per type builds an event of that type" | asserted (typed samples) |
| Session activity event | CAT: "Session activity event" | asserted |
| Handlers switch exhaustively | lint and typecheck over `describeType` in CAT | no test |
| Workflow outcome events | CAT: "workflow outcome events" | asserted |
| Input and routing events | CAT: "Input and routing events" | asserted |
| Change lifecycle events | CAT: "Change lifecycle events" | asserted |
| Request round events | CAT: "Request round events" | asserted |
| Docs live signals | CAT: "Docs live signals" | asserted |
| Shaping lifecycle events | CAT: "Shaping lifecycle events" | asserted |
| Decider event with a tier move | CAT: "decider.decided carries an optional tier" | asserted |
| Project removed event | CAT: generic sample only | no dedicated test |
| Units changed event | CAT: "Units changed event" | asserted |
| Chat message event | CAT: "Chat message event" | asserted |
| Reviews changed event | CAT: "reviews.changed carries changeId and version" | asserted |
| Scouts changed event | CAT: "Scouts changed event" | asserted |
| Session state event | CAT: "Session state event" | asserted |
| Forge item changed event | CAT: "Forge item changed event" | asserted |
| Shipment changed event | CAT: "Shipment changed event" | asserted |
| Request message event | CAT: "Request message event" | asserted |
| Prefilled chip · Draft is kept · Untouched prefill is replaced · Prefilled spec chip is current · Prefilled Shaping chip is current · Prefilled change chip is current | existing journeys `Composer prefilled from the dialog below / …`, unchanged and replayed in this run | not re-read |
| Prefilled request chip is current | `tests/journeys/chat-prefill.journey.ts`: "Composer prefilled from the dialog below / Prefilled request chip is current"; `W/requests/request-item-source.test.ts` | asserted, seen failing before the fix |
| Link of a request | `W/notifications/link.test.ts`: "Link of a request" | asserted |
| Opening a notification link opens the request dialog | `tests/journeys/notifications.journey.ts`: "Notification links / Opening a notification link opens the request dialog" | asserted |
| Discuss keeps the request open | `packages/requests/tests/user/answers.test.ts`: same title | thread order not asserted |
| Refused message publishes nothing | same file: same title | asserted |
| Answered request is indexed closed | `packages/requests/tests/server/item-source.test.ts`: "an opened then answered question is indexed closed with its latest version" | asserted |
| Message leaves the index alone | same file: same title | asserted |
| Banner on change | LIVE: "banner on change" | asserted |
| Item removed while open | LIVE: "item removed while open" | asserted |
| Reload clears the banner | LIVE: "reload clears the banner" | asserted |
| Panel-only change raises no banner | LIVE: "panel-only change raises no banner" | asserted |
| Own command raises no banner | LIVE: "own command raises no banner" | asserted (at two points) |
| Shown banner stays during an own command | LIVE: "shown banner stays during an own command" | asserted |
| Other change during an own command | LIVE: "other change during an own command" | asserted |
| Seed does not operate the UI | J: "journeys name living scenarios once, … seed only via fixtures" | no-input clause not asserted |
| Usage is seeded through the fixture | J: "checker rejects seed helpers calling other fixture functions"; `W/dev-fixture/usage-seed.test.ts`: "builds the D11 scenario" | asserted |
| Settings data is seeded through the fixture | `W/dev-fixture/settings-seed.test.ts`: "seeds packs, holders, folders, servers and the runtime report" | asserted |
| Waiting requests are seeded through the fixture | J: "checker accepts a seed helper calling seedWaitingRequest"; `tests/e2e/notifications.check.ts`: "Granted permission shows the notification" | publish shown indirectly |
| Chat is seeded through the fixture | J: "Chat is seeded through the fixture: …"; `W/dev-fixture/chat-seed.test.ts`: "returns the ids and stores messages with the seeded routing" | asserted |
| Clone progress is held by the fixture | `tests/journeys/connections-projects.journey.ts`: "Clone progress and Cancel / Progress is shown" | asserted |
| Timelines are seeded through the fixture | J: "Timelines are seeded through the fixture: …"; `W/dev-fixture/timeline-seed.test.ts`: "running" | asserted |
| Pools are seeded through the fixture | J: "Pools are seeded through the fixture: …"; `W/dev-fixture/pools-seed.test.ts` | asserted |
| Requests are seeded through the fixture | J: "Requests are seeded through the fixture: …"; `W/dev-fixture/request-seed.test.ts`: `describe("seedRequest")` | asserted |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the deviations in apply.md, match the code

**Drift warnings**: none.

| Decision | Result | Where |
|---|---|---|
| D1 feature over the requests service | matched | `request-views.service.ts:40-95` |
| D2 three reads | matched | `use-request-panel.svelte.ts:24-35`; `request-version.ts:18-30` |
| D3 banner | matched | `staleness.ts:13-28` |
| D4 wake events | matched | `request-version.ts:5-16` |
| D5 one answer form | matched | `use-answer-form.svelte.ts:71-140`; `requests.remote.ts:39-50` |
| D6 draft | matched | `use-answer-draft.svelte.ts`; `use-answer-form.svelte.ts:139` |
| D7 view registry | matched | `request-views.ts:25-43`; `dialog-kinds.ts:25` |
| D8 chips | matched | `shown-reference.ts`; `ShownItem.svelte`; `RequestMain.svelte:33` |
| D9 moved shared code | matched | `features/dialogs/index.ts:25-26`; `server/digest.ts`; `shared/domain/request-kind-label.ts` |
| D10 event | matched | `thread.ts:12-13`; followed by `board-tokens.ts:18`, `chat-version.ts:15`, `timeline-stamps.ts:38`; ignored in `event-routing.ts:120` |
| D11 shortcut | matched | `use-submit-shortcut.svelte.ts:27`; `DialogFrame.svelte` `top` |
| D12 fixtures | matched | `request-seed.ts`; `request-drive.ts`; `fixture-waiting.ts:19-25` |

| Contract | Result | Where |
|---|---|---|
| Event `request.message-posted` | matched | `catalog.ts:184,252` |
| `showsStale` | matched | `staleness.ts:13` |
| `panelVersion` | matched | `features/dialogs/domain/item-version.ts` |
| `MainPanelProps.top` | matched | `features/dialogs/dialog-kind.ts` |
| `FixtureSource` and its commands (`ping` without `.updates`) | matched | `fixture-source.ts:7,114`; `fixture.remote.ts:254-266`; `use-fixture-actions.svelte.ts:36` |
| `REQUEST_KIND_LABELS` | matched | `request-kind-label.ts:3` |
| `ShownReference` | matched | `F/domain/types.ts:5` |
| `OptionView` | matched | `types.ts:14` |
| `AnswerMode` | matched | `types.ts:27` |
| `RequestOutcome` | matched | `types.ts:22` |
| `RoundOutcome` | matched | `types.ts:38` |
| `EarlierRound` (session evidence) | matched | `types.ts:43` |
| `RequestGroup`, `RequestGroupItem` | matched | `types.ts:52-61` |
| `RequestDialogView` (no panel part) | matched | `types.ts:74`; `view.ts:44` |
| `RequestHeader` | matched | `types.ts:63` |
| `DiscussionView` | matched | `types.ts:96`; `view.ts:62` |
| `AnswerDraft` and schema | matched | `types.ts:107`; `answer.schema.ts:14` |
| `Choice` and encoding | matched | `domain/choice.ts` |
| `AnswerFormData`, preflight | matched | `answer.schema.ts:21-73` |
| `DiscussionFormData` | matched | `discussion.schema.ts:8` |
| `answerRefusal` | matched | `refusal.ts:45` |
| `RequestViewsService` (no re-read after commit) | matched | `request-views.service.ts:28-38,106-122` |
| Remote functions | matched | `requests.remote.ts:24-56` |
| `RequestViewProps` | matched | `request-views.ts:11`; `index.ts` |
| `AnswerDraftHook` | matched | `requests.types.ts:4` |
| `RequestKindView`, registry | matched | `request-views.ts:20-43` |
| `requestKind` | matched | `kinds.ts:7-13` |
| `RequestViewsToken` | matched | `server/composition/tokens.ts` |
| `seedRequest`, `driveRequest` | matched | `fixture.remote.ts:222-227` |
| Helpers and hooks added during apply | matched | `F/domain.ts`; `F/hooks/`; `dialogs/domain/{write-queue,local-edit}.ts` |
| Composition seams | matched (S1 leftover) | `compose.ts:126-130`; `wire-notifications.ts:33-61` |

The remaining deviations of `apply.md` match too: the form key, `isAnswerOutdated`, the draft write queue, the joined read in flight, `LiveChip.trackVersion`, the `SHALL` text of `writeSpecDelta`, and the refusal messages of `packages/shapings`, and the read at the mount in `useChipRefresh`.

Scans of iteration 1: no comment that is not a doc comment, no `{@html}`, no new log call, `@livespec/requests/user` only in `server/` folders and the composition, no secret pattern in the 99 changed recordings.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `c3297a7d..e09536cc`, merge of `main` at `f36d7e3d` included. The apply receipt and this report are committed on top and change only `openspec/`.

---

## Findings

### CRITICAL

None.

### WARNING

None. The three warnings of iteration 1 are closed:

- **W1** "Chosen option removed before the submit" now has a browser check that asserts the reason, the kept notes and "Content changed".
- **W2** was a real defect: up to 4 forge batches when a request opened over a page that already showed some of its chips. Now one batch of each kind, with a check, and a second check that such a chip still becomes current.
- **W3** two browser checks assert that a too long message and changes without notes send nothing.

### SUGGESTION

- **S1.** "Discuss keeps the request open" does not read the thread, so the order of the two messages is not asserted.
- **S2.** "Awaited revision arrives" infers round 2 from the `Earlier rounds` button.
- **S3.** Parts of requirements without a scenario have no browser test: the `Needs notes` badge, the text next to `Answer later`, the label `Messages do not answer the request`, and where a registered `Main` view is placed. The first change that registers a view (#53) proves the last one.
- **S4.** The request budget is not measured for a chip whose stored forge copy is old, and only unit tests protect the sharing of a chip read. Recommendation: extend the count check when that hook changes.
- **S5.** The fixture gates that resolve the app scope lazily have no issue. Recommendation: none now; no start step reads them.

The verifier also proposed to remove `AppAdapters.attention`. Not followed: `tests/web/composition/wire.test.ts:641` uses it.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: suggestions S1 to S5 remain, none blocks
- [ ] FAIL

**Next step**: `/opsx-continue` in this worktree to create the finalize artifact.
