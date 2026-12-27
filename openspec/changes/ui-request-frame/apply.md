# Apply Receipt

**Change**: `ui-request-frame`
**Iteration**: `3`
**Applied at**: `2026-12-27 18:26`
**Executor**: `subagent-driven-development` (`superspec.implementer`, `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-request-frame`
- **Worktree branch**: `ui-request-frame`
- **Feature branch**: `change/ui-request-frame`
- **Base branch**: `main` (merged up to `eea190bb`)

---

## Commits

- **Range**: `c3297a7d..aa41cd54` (iteration 1 ended at `0adb2b3e`, iteration 2 at `c74629a4`; this receipt is committed on top)
- **Count**: `63`, the commits of `main` that came with two merges included

---

## Tasks

- **Completed**: `35 of 35` checkboxes in tasks.md
- **Remaining**: none

---

## Gates

Run by the parent session on `aa41cd54`, the last commit that changes code.

| Command | Result |
|---|---|
| `task check` | exit 0; unit tests 12798 pass, 4 skip, 0 fail |
| `task test:os` | exit 0; 35 pass, 2 skip |
| `task e2e:technical:replay` | 337 of 337 pass |
| `task e2e:journeys:replay` | 306 of 306 pass |

---

## Iteration 2

Verify of iteration 1 passed with three warnings; the user chose to fix them before finalize.

- **W2, a real defect.** Opening a request over a chat that already showed some of its chips sent 2 `resolveRef` and 4 `resolveForgeItem` requests when the chips resolved before the first live version; the spec allows one batch of each. Now 1 and 1. Two causes: data the page already held was read again only when the live version arrived, and SvelteKit sends an extra empty request for each repeated refresh of one query.
- **W1, W3.** Technical checks added: the removed option leads to "Content changed", and refused texts send nothing.
- **Merge of `main`.** Two conflicts in test support: `holdRoute`, moved here and extended on `main`; both kept in `tests/e2e/support/hold-route.ts`.

---

## Iteration 3

Found during finalize, before anything was pushed: a comment on #249, written after the plan was made, asks that the chat opened from a request dialog prefills a chip with the request's version. Reproduced: the chip just sent read `answered changed`. Added as Task 11 with a delta for `ui-chat`; the owner's code review had covered `c74629a4`, so the gate is opened again for this addition, and the owner approved it.

`main` moved to `eea190bb` (`chat-paging`) before the push and was merged as `aa41cd54`. Two conflicts, both in browser test support: `holdRoute` had been extended on `main` again. `tests/e2e/support/hold-route.ts` now holds the version of `main` with `holdRequest`, and `chat-paging.check.ts` imports from there. No production file conflicted.

---

## Contract deviations

No public contract changed its shape. All entries are internal and are recorded in `plan.md`.

- `pingFixture`: changes nothing and runs without `.updates()`, so the open stream still delivers while the command is held.
- `EarlierRound.evidence`: also takes a session, which has no chip.
- `RequestViewsService.answer` / `discuss`: do not read the request again. A failed read after the commit would report a stored answer as not sent.
- Answer form key: `<id>@<instance>@<view version>`, so a refusal goes with the Reload.
- `isAnswerOutdated` replaces `isAnswerBlocked`: the submit lock covers sending.
- `useDialogDraft`: drops its local copy once saved, and writes one at a time, so two dialogs of one request follow one draft and a cleared draft stays gone.
- `useVersionAtOpen` / `useFirstLoad`: a chip that joins a read in flight does not read again. Without this the dialog sent two reference batches.
- `useChipRefresh`: reads data the page already held at the mount, also for timeline chips; `createOncePerFlush` shares a read among the chips of one query.
- `LiveChip`: gains `trackVersion` and also follows issues and pull requests.
- Composition: `decorateWaitingRequests` and `decorateAttention` added, `UiAdapters.attention` removed. The first version of the fixture hung the dev server on a data directory that already held a project.
- `writeSpecDelta` (dev fixture): its text holds `SHALL`, as the docs service requires.
- Added helpers and hooks: listed in the Contracts table of `plan.md`.

Outside the planned files: refusal messages of `packages/shapings` name the change instead of its id, because the dialog shows them. Codes and details are unchanged.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `ui-request-frame--task-1` | `c3297a7d..ff0b4cc5` | approved | `782674d6` |
| 2 | `ui-request-frame--task-2` | `c3297a7d..9b0b3c62` | approved after 1 fix round | `fbb1d423` |
| 3 | sequential | `3cf7638a..bfcd602f` | approved | — |
| 4 | sequential | `6b166b0b..5e0fc435` | approved after 1 fix round | — |
| 5 | sequential | `64a936f0..5bd384a5` | approved | — |
| 6 | `ui-request-frame--task-6` | `2cb0d1b6..77058a96` | approved, 1 follow-up fix | `7de8b41c` |
| 7 | `ui-request-frame--task-7` | `07603f22..cf3840a2` | approved after 2 fix rounds | `8c32708c` |
| 8 | `ui-request-frame--task-8` | `2cb0d1b6..7cfd328c` | approved after 1 fix round | `66606217` |
| 9 | sequential | `35c07439..0fb01181` | approved after 1 fix round | — |
| 10 | sequential | `f156c2dc..9f6fbf92` | fixed in the final wave | — |
| Final fix wave | sequential | `9f6fbf92..82dacf4d` | ready to merge | — |
| Iteration 2 | sequential | `41837f2b..17e1d804` | approved after 1 fix round | — |
| Merge of `main` | sequential | `17e1d804..34262167` | approved | `34262167` |
| 11 | sequential | `6eeb8609..e09536cc` | approved, one test assertion tightened afterwards | — |

---

## Scenario ↔ journey

R = `tests/journeys/request-read.journey.ts`, A = `tests/journeys/request-answer.journey.ts`, N = `tests/journeys/notifications.journey.ts`. The journey title is the scenario.

| Scenario = title | File |
|---|---|
| Request dialog / Request opens from the chat | R |
| Request dialog / Waiting row opens the request | R |
| Request header / Question header | R |
| Request evidence / Evidence opens on top | R |
| Agent briefing / Unsupported claim is marked | R |
| Answer options / Recommended option is not chosen | R |
| Request changes in the dialog / Gate that awaits a revision | R |
| Closed requests and earlier rounds / Answered request | R |
| Closed requests and earlier rounds / Earlier rounds are folded | R |
| Request related groups / Groups of a question | R |
| Discussion in the dialog / Message does not answer | A |
| Answer options / Submit without a choice | A |
| Answer options / Option that needs notes | A |
| Answering in the dialog / Answer a question | A |
| Submit shortcut / Submit with the keyboard | A |
| Question answers / Own answer | A |
| Question answers / Answer later | A |
| Draft answer / Draft answer survives closing | A |
| Request changes in the dialog / Request changes on a gate | A |
| Main view per request kind / Kind without a view | A |
| Notification links / Opening a notification link opens the request dialog | N |
| Composer prefilled from the dialog below / Prefilled request chip is current | `tests/journeys/chat-prefill.journey.ts` |

- The notification journey changed its expectation: the link now opens a stored request and shows its ask. Before, it opened a placeholder id and showed "Not found".
- `ui-shell-dialogs` "Reload clears the banner" is an existing scenario, still covered by `tests/e2e/live.check.ts`.

---

## Not done, with reason

| Finding | When |
|---|---|
| A unit reference changes whenever any unit of its change records something, so the banner shows too often | #433, before #54 |
| Comments given with an answer do not reach the agent; a view cannot show stored comments; the public view props do not tell that an answer is being sent | #53, the first change that writes comments |
| A finding chip opens no dialog | #429 |
| The write queue is per dialog: a save started by another dialog of the same request, a hung save, or a tab closed while a save waits can still lose or bring back a draft | #409 |
| The `Session` button is proven only by a unit test of its target; no seed has a request that cites a real session | #54, whose requests cite sessions |
| The request budget is not measured for a chip whose stored forge copy is old, where one `refreshForgeItems` is added | when a request count exceeds the budget |
| Only unit tests protect the sharing of a chip read; `requests-request-count.check.ts` stays green without it | when that hook changes |
| Fixture gates still resolve the app scope lazily | when an app-start step reads gates |

---

## Next step

Run `/opsx-verify`.
