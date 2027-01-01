# Apply Receipt

**Change**: `define-gate-review`
**Iteration**: `3`
**Applied at**: `2027-01-01 07:09`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.define-gate-review`
- **Worktree branch**: `define-gate-review`
- **Feature branch**: `change/define-gate-review`, created at step 0 on the artifact commit `d5251323`, because the session already ran in a worktree on branch `define-gate-review`
- **Base branch**: `main` (`b50b6641`)

---

## Commits

- **Range**: `d5251323..5b722a33` (the commit of this receipt follows it); iteration 2 is `efb2a521..23877c10`, iteration 3 `c3582724..5b722a33`
- **Count**: `69`, lane merges included
- Nothing is pushed.

---

## Tasks

- **Completed**: `25 of 25` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Checks

All on `23877c10` (iteration 2), one after the other under `caffeinate`. The full run after iteration 3 is recorded in verify.md.

| Check | Result |
|---|---|
| `task check` | exit 201; 14068 pass, 4 skip, 1 fail, see below |
| `task test:os` | exit 0 |
| `task e2e:technical:replay` | exit 0; 349 of 349 |
| `task e2e:journeys:replay` | exit 0; 320 of 320 |

- The one failure is `tests/repo/lint-skip.test.ts` "a killed lint runs again: lint:ts". It does not come from this change: the test, its stubs and `Taskfile.yml` are the same as on `main` (#474). Alone it passed 6 of 6 times; with every core busy it failed 1 of 25. The cause was not found.
- On a loaded machine "Merged on the forge during a push" (squash, rebase) reached its 5 s limit several times in the lanes, also on the unchanged base. It passed in the run above.

### Iteration 2

The first verify failed (`91ebdba1`): the raw text of a Define gate left out a file in which only the target or version of a reference changed.

- **Root cause:** `raw-files.ts` replaced each reference by its label before it compared the texts. It came from a ruling of the parent in Task 7, made to keep ids off the screen.
- **Fix:** the stored texts are compared; labels are put in only for showing, and a line that reads the same says `reference changed`. No id reaches the page.
- With it: the three notices of a gate are asserted on the screen, the remote tests send a request of another kind, "Approval without words" is asserted on the created change, one JSDoc, one sentence of `design.md` and one scenario were corrected.
- The pairing of lines was quadratic: a rewritten block of 3000 lines took over 12 s. It no longer is.

### Iteration 3

The second verify passed with two warnings (`2b67d997`); the user chose to fix them before finalize.

- A line that moved and changed its reference said nothing about the reference. Removed and added lines are now paired over all shown files, the closest first: in the same replaced part, stored alike anywhere, reading alike in the same file, then in another. A renamed capability, which moves its lines to another file, is covered.
- Two test files failed in one process, because a stored question left the shared fixture filled. The fixture is emptied before the app is disposed.

### Run with a real agent

On the tree of `57471a61`, before the fixes of the final review: `pi-acp` with `claude-code/claude-haiku-5-5`, the app's container, MCP over HTTP, a small repository. A script outside the repository played the user and answered with what the two view services returned.

- Idea → brief → changes requested with a note and a comment → second brief approved, renamed to `address-cap` with priority high, a note and a comment → Start → spec → changes requested with a note and a comment on a requirement → round 2 approved.
- The Shaping agent received the note and the comment. The change was created as `address-cap`, priority high; the first Input of its main agent held the approval's note and comment. The main agent received the comment with the requirement's id and changed that requirement.
- Three earlier starts did nothing: the script gave the app no data directory, so the read-only agent had no temporary folder.
- **Not covered:** the browser with a real agent, a restart in between. The acceptance of milestone M1 asks for both.

---

## Cases of #456

| Case | Evidence |
|---|---|
| #53 both dialogs | journeys below; `tests/web/define-gate/`, `tests/web/shaping-review/` |
| #53 comments survive a revision | `tests/e2e/review-define-gate.check.ts` "Comment survives a revision", "Commented item is gone" |
| #53 comments of an approval reach the agent; of an earlier round are shown; locked while sending | `packages/requests/tests/user/answers.test.ts`; journey "Comments of an earlier round"; "Locked while sending" in both check files |
| #53 edits and final names | journeys "Rename and approve", "Taken name shows its suffix"; `review-shaping.check.ts` "Name taken before the approval" |
| #343 three commands refuse a Shaping review | `packages/requests/tests/server/commands.test.ts` |
| #343 submit, answer and decline work as before | `tests/web/composition/shaping-reviews.test.ts` |
| #344 notes in the context package; none without notes | `shaping-reviews.test.ts` "Approval with edits in the app"; `packages/shapings/tests/server/approve.test.ts` |
| #344 `livespec-shaping` | `packages/prompts/tests/core-skills/` "Shaping skill covers the review" |
| An edit while an answer is submitted, also Request changes | `tests/web/composition/answer-checks.test.ts`; both seen to be accepted on the old code |
| Drafts can be read from the gate | journey "Whole spec is read in the gate"; the newest version, with a notice when it is newer than the question |

### Scenario ↔ journey

| Requirement | Scenario | Journey file |
|---|---|---|
| Shaping review view | Brief is shown in full | `review-shaping` |
| Shaping review view | Brief without a change | `review-shaping` |
| Dependency graph of a brief | Graph follows the edits | `review-shaping` |
| Editing proposed changes | Rename and approve | `review-shaping` |
| Editing proposed changes | Edits survive closing | `review-shaping` |
| Editing proposed changes | Edits with Request changes | `review-shaping` |
| Invalid edits stop the approval | Invalid name | `review-shaping` |
| Invalid edits stop the approval | Dependency cycle | `review-shaping` |
| Final names | Taken name shows its suffix | `review-shaping` |
| Inline comments on reviewed items | Comment on a proposed change | `review-shaping` |
| Define gate view | Whole spec is read in the gate | `review-define-gate` |
| Differences of changed items | Raw text | `review-define-gate` |
| Inline comments on reviewed items | Comment on a scenario | `review-define-gate` |
| Comments belong to their item | Earlier comment at its item | `review-define-gate` |
| Closed requests and earlier rounds | Comments of an earlier round | `request-read` |
| Main view per request kind | Kind without a view (now a Plan gate) | `request-answer` |

---

## Contract deviations

**Public**
- `decideApproved` takes the approved brief, and `ProposalComment` is exported: both follow from the approved plan but were missing from its Contracts table. Added there.

**Internal**, listed in `plan.md`
- `inAnswerUnit`, `ApprovalInput`, `GateContentSources.docs`, `CommentBox.closed`, `CapabilityGroup.key`, the two view tokens.
- `RawSpecFile` is `{ path, blocks: { lines: TextDiff; referenceChanged: boolean }[] }`; `textLines` is new in `features/references` (iteration 2).
- `getShapingReview` reads again when the request version moves, not only the content version, because an approval leaves the latter as it is.

**Spec changes made during apply**
- `change-lifecycle` "Creating a change": the context package may hold notes; the code already took them.
- `ui-review-shaping-define` "Differences of changed items": a line whose reference changed says so, with the scenario "Only a reference changes"; `ui-request-frame` "Small and large delta" names the one more batch its requirement allows (iteration 2); "Differences of changed items" covers moved lines too, with the scenario "Moved line with another reference" (iteration 3).
- `ui-review-shaping-define` "Rename and approve": the priority is checked in the review, the board lists the name. The row of the board is fixed by `ui-board` "Board row content" and shows no priority. Decided on the owner's instruction to follow the business rules.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `define-gate-review--task-1` | `d5251323..5c6634c0` | PASS after 1 fix round | `4c0f7e1c` |
| 2 | `define-gate-review--task-2` | `9798981a..c01d37bf` | PASS | `de1d4d24` |
| 3 | `define-gate-review--task-3` | `d5251323..884047e3` | PASS after 1 fix round | `ab96c8b1` |
| 4 | `define-gate-review--task-4` | `e13e7428..a494c33c` | PASS | `fc905d0c` |
| 5 | `define-gate-review--task-5` | `d5251323..6f6c1a36` | PASS after 1 fix round | `f41d373c` |
| 6 | `define-gate-review--task-6` | `caf3c3fc..c1b15105` | PASS after 1 fix round | `48799ed5`, `20e5c497` |
| 7 | `define-gate-review--task-7` | `20e5c497..2879f046` | PASS | `be67b1d9` |
| 8 | `define-gate-review--task-8` | `487552cf..1747bf72` | PASS after 1 fix round | `fcf0939a` |
| 9 | `define-gate-review--task-9` | `681396f6..87b0301c` | PASS after 1 fix round | `95542361` |
| 10 | `define-gate-review--task-10` | `a86146b0..f77bed30` | CHANGES_REQUESTED for the priority on the board only; settled by the spec change above | `dd2d3a64` |
| Iteration 2 | `define-gate-review--iter-2` | `efb2a521..41461bfc` | PASS; `41461bfc` read by the parent only | `23877c10` |
| Iteration 3 | `define-gate-review--iter-3` | `c3582724..6af3a337` | PASS after 2 fix rounds | `5b722a33` |
| Final review | `define-gate-review--fixes` | `d5251323..dd2d3a64`, fixes `57471a61..99ad58fd` | PASS, fixes PASS | `0dd30d21` |

- Read by the parent only: `c1b15105` (it restores `packages/requests` to the reviewed state), `2879f046` and `f77bed30` (small findings of passed reviews).
- The first merge of Task 6 was made while a correction was still being written; the correction followed in its own merge.

---

## Rulings

- A comment is about the base name of the brief as submitted, also after a rename.
- Invalid edits stop an approval, not Request changes; they are then not sent, and the view says so.
- The raw spec text shows the label of a reference, not its id, and says when only the reference changed.
- A scenario of the living spec that the agent removes stays visible as `Removed` and keeps its comment box; only one that existed in the draft alone is listed as gone.
- Recordings that show the prompt set version were recorded again.

---

## Known limitations

- An answer covers the living items a delta changes only while the app fixes `specConcurrency` to `lock`. When `detect` becomes selectable, their versions have to count (design D12).
- A requirement whose scenarios only changed their order reads `Changed` with every scenario unchanged; the raw text shows it.
- Raw text: a new line that happens to read like a removed line of another requirement, with no closer candidate, says that its reference changed. Identical lines removed in two places, of which one moved, can be paired the wrong way round.
- Entries: a reference that changed only its version shows as two chips that read the same, one removed and one added.
- The stored text of a replaced brief can show the id of a change that does not exist. It was so before.
- A blank comment can stay in the draft when the dialog closes while its box has the focus; it is never sent.
- Issues cited only inside spec texts cause one refresh request; the budget allows it, no check covers it.
- A click right under a blank comment box that closes may miss. Reasoned from the code, not reproduced.

---

## Next step

Run `/opsx-verify`.
