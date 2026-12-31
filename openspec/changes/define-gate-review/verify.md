# Verification Report

**Change**: `define-gate-review`
**Verified at**: `2027-01-01 00:12`
**Iteration**: `2`
**Verifier**: `superspec.verifier` collected the evidence; the parent ran the test suites and reproduced both warnings

**Outcome**: `PASS_WITH_WARNINGS`

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
Change 'define-gate-review' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 25 of 25

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: 52 of 52 have implementation evidence
- REMOVED: not applicable, none
- RENAMED: not applicable, none

The verifier re-opened every cited line; the rows that moved are corrected.

Paths: `R/` = `packages/requests/src/`, `S/` = `packages/shapings/src/`, `W/` = `apps/web/src/lib/`, `F/` = `W/features/`.

| Requirement | Evidence | Verdict |
|---|---|---|
| **change-lifecycle** | | |
| Preview of change names (A) | `packages/changes/src/server/reads.ts:132`, using `allocateName` | Pass |
| Creating a change (M: notes) | `packages/changes/src/domain/change.ts:13` | Pass |
| **composition-root** | | |
| Answer checks wiring (A) | `W/server/composition/answer-checks.ts:30-55`; `wire-requests.ts:90` | Pass |
| Reviewed proposal wiring (A) | `W/server/composition/reviewed-shapings.ts:22-32` | Pass |
| **durable-docs, mcp, review-findings** | | |
| Draft reads inside a caller's transaction (A) | `packages/durable-docs/src/services/in-unit.ts:75,84` | Pass |
| Allowed actions and requested changes (M: label) | `packages/mcp/src/ports.ts:43`; `W/server/composition/change-agent/open-requests.ts:7` | Pass |
| Findings report inside a caller's transaction (A) | `packages/reviews/src/server/adapters.ts:69,95` | Pass |
| **requests** | | |
| An answer is checked where it is stored (A) | `R/user/answer-unit.ts:17-50`; `R/user/answers.ts:48-75` | Pass |
| Answer units port (A) | `R/server/ports.ts:174-182`; `R/user/answers.ts:84-98` | Pass |
| Inline comments (A) | `R/domain/comments.ts:12-19`; `R/store/rows.ts` (optional `label`) | Pass |
| Opening a request (M: refuse review first) | `R/server/commands.ts:41-42`; `R/domain/ownership.ts:8` | Pass |
| Content version and staleness (M: in transaction) | `R/user/answers.ts:36-39,72-75` | Pass |
| Answering a request (M: proposal, comments) | `R/domain/answer.ts:41-45,69-84,99-120` | Pass |
| Revising a request (M) | `R/server/commands.ts:86-88` | Pass |
| Finding decision requests (M: withdraw) | `R/server/commands.ts:157` | Pass |
| Shaping review decides its Shaping (M) | `R/server/review-answers.ts:34-38,79-85,123-131` | Pass |
| Request changes and rounds (M) | `R/domain/rounds.ts` (`commentLines`); `R/user/answers.ts:72` | Pass |
| Required context (M: `openInUnit` wording) | `R/server/commands.ts:41`; only a scenario wording change | Pass |
| **role-prompts** | | |
| Prompt set version (M: 7) | `packages/prompts/src/version.ts:4` | Pass |
| Core livespec skills (M: review) | `packages/prompts/src/core-skills/shaping.ts:32,34` | Pass |
| **shaping** | | |
| Reviewed proposal (A) | `S/server/approve.ts:167-182` | Pass |
| Reviewed proposal is checked (A) | `S/domain/proposal.ts:49,77`; `S/domain/brief-graph.ts` (`checkGraph`) | Pass |
| Named changes of the reviewed proposal (A) | `S/server/approve.ts:167-172` | Pass |
| Approved names are the shown names (A) | `S/server/approve.ts:111-121` | Pass |
| Words given with an approval (A) | `S/domain/approval-words.ts:21`; `S/server/approve.ts:93,124` | Pass |
| Requested edits as comments (A) | `S/domain/proposal.ts:136` | Pass |
| Shapings package (M: `/proposal`) | `packages/shapings/package.json` exports; `S/proposal/index.ts:2` | Pass |
| Shapings service surface (M: `names-changed`) | `S/domain/shaping.ts:135` | Pass |
| User decides the review (M: arguments) | `S/review/decisions.ts:69,85` | Pass |
| Approval creates the changes (M) | `S/server/approve.ts:93,158-182` | Pass |
| **ui-request-frame** | | |
| Agent briefing (M) | `F/requests/request-views.ts:56`; `components/RequestMain.svelte:77` | Pass |
| Answering in the dialog (M: block) | `F/requests/domain/shown-content.ts:33`; `hooks/use-answer-form.svelte.ts:118-162` | Pass |
| Draft answer (M: edits) | `F/requests/domain/answer-draft.ts:17`; `schemas/answer.schema.ts:21` | Pass |
| Closed requests and earlier rounds (M: comments) | `components/RequestOutcome.svelte:32,53`; `EarlierRounds.svelte:55` | Pass |
| Main view per request kind (M) | `components/RequestMain.svelte:75`; `hooks/use-review-content.svelte.ts:45-52`; `use-comments.svelte.ts:55-68` | Pass |
| Request dialog budget (M) | `F/define-gate/remote/define-gate.remote.ts:10`; `F/shaping-review/remote/shaping-review.remote.ts:18` | Pass (static; check not run) |
| Submit on changed content (M: names) | `F/requests/domain/refusal.ts:55-57`; `use-answer-form.svelte.ts:168-171` | Pass |
| **ui-review-shaping-define** | | |
| Shaping review view | `F/shaping-review/components/ShapingReviewMain.svelte:39-101` | Pass |
| Review of a replaced brief | `F/shaping-review/domain/review-view.ts:17-48` | Pass |
| Dependency graph of a brief | `domain/dependency-graph.ts:27`; `components/DependencyGraph.svelte` | Pass |
| Editing proposed changes | `components/ProposedChangeCard.svelte:44-82`; `domain/proposal-edits.ts:19,93` | Pass |
| Proposed changes of a closed review | `domain/review-view.ts:36-55`; `ProposedChangeCard.svelte:38-42` | Pass |
| Invalid edits stop the approval | `domain/edit-issues.ts:27`; `proposal-edits.ts:64` | Pass |
| Final names | `hooks/use-final-names.svelte.ts:57-93`; `server/shaping-review.service.ts:43-52` | Pass |
| Define gate view | `F/define-gate/components/DefineGateMain.svelte:32-33`; `domain/gate-view.ts:59` | Pass |
| Entries of the spec delta | `F/define-gate/domain/spec-entries.ts:134-214` | Pass |
| Gate whose drafts moved on | `domain/gate-view.ts:40-56`; `components/SpecDelta.svelte:23-26` | Pass |
| Differences of changed items | `F/define-gate/domain/raw-files.ts:28-87`; `F/define-gate/components/RawSpec.svelte`; `F/references/domain/text-diff.ts:28,155-160` | Pass, see W1 |
| Drafts newer than the question | `domain/gate-view.ts:33`; `DefineGateMain.svelte:22-26` | Pass |
| Inline comments on reviewed items | `F/requests/components/CommentBox.svelte:34-49`; `use-comments.svelte.ts` | Pass |
| Comments belong to their item | `F/define-gate/domain/comment-targets.ts`; `F/requests/components/LostComments.svelte`; `F/requests/domain/comments.ts:34` | Pass |
| Review view remote functions | `F/define-gate/server/define-gate.service.ts:38-60`; `F/shaping-review/server/shaping-review.service.ts:70-87` | Pass |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test (159)
- [x] The project tests were run fresh for this verify, on `e492df0e`, 2026-12-31 23:35 to 2027-01-01 00:15

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | 14069 pass, 0 fail, 4 skip |
| `task test:os` | 0 | 35 pass, 0 fail, 2 skip |
| `task e2e:technical:replay` | 0 | 349 passed (349), 452 steps replayed |
| `task e2e:journeys:replay` | 0 | 320 passed (320), 439 steps replayed |

The test title equals the scenario name (journeys: `<Requirement> / <name>`) unless a different title is quoted. Line numbers follow the colon.

**requests** (`Q/` = `packages/requests/tests/`)

| Test file | Scenarios |
|---|---|
| `Q/user/answers.test.ts` | Draft edited while an approval is submitted:432; Draft edited while Request changes is submitted:440; Finding opened while an approval is submitted:449; Checks run in the transaction:461; Define gate whose spec became invalid:381; Conditions of other requests:402; Comments of an approval reach the asker:140; Proposal on another kind:477 |
| `Q/user/answers.test.ts`, other titles | An answer against a stale version is refused → "stale after the evidence version changed; the draft is kept":78; Change steps do not make a request stale → "a change reference version bump is not stale":99; A revision makes earlier reads stale → "a revision makes the earlier version stale":90; Answer moves the request → "moves the request, queues one answer input and clears the draft":33; A closed request cannot be answered again → "answering again is request-closed":65; Refused answer keeps the draft → "a refused answer keeps the draft":157; Request changes goes back to the asker → "closes the round, queues an input…":304; Request changes needs notes → "empty notes is invalid-answer…":329; Gate goes stale when its spec changes → the :432 test (also `tests/web/composition/answer-checks.test.ts:68`) |
| `Q/domain/answer.test.ts` | Recommended option is never preselected → "the recommended option is not applied…":74; Own answer only for questions → :84 and :104; Option requiring notes needs notes → :266 and :277 |
| `Q/domain/rounds.test.ts` | Labelled comment in an Input:177; Revision opens the next round → "after changes requested starts round 2":48 |
| `Q/testing/repository-contract.ts` | Comment stored before labels:154 |
| `Q/server/commands.test.ts` | One gate per phase iteration:156; Define gate after its approval:166; Second Ship gate:175; Shaping review is not opened by the service:549; Successor revises:248; Unrelated session is refused:256; Shaping review is not revised:566; Shaping review is not withdrawn alone:581 |
| `Q/server/commands.test.ts`, other titles | Open publishes the event → :55; Same key returns the same request → :73; Revision of an open round → :220; Finding decision opens and answers like any scope decision → :521; Application withdraws one request → :501; Option requiring notes → "is stored with the flag…":488 |
| `Q/validate/validate-request.test.ts` | A request without evidence is refused → :48; Every missing field is listed → :54; Two recommended options are refused → :66; Gate citing only its change is refused → :125; Gate options come from the application → :134; Shaping review cites only its Shaping:95 |
| `Q/user/review-answers.test.ts` | Approval decides both:57; Approval hands on what the user wrote:73; Name no longer free:87; Refused approval keeps the request open:98; Refused creation keeps both codes:112; Source added before the answer is stale:134; Failed request write undoes the Shaping:166; Concurrent review answers:194; Request changes closes a Shaping review:252 |

**shaping** (`H/` = `packages/shapings/tests/`)

| Test file | Scenarios |
|---|---|
| `H/server/approve.test.ts` | Edited proposal is what is created:412; Name taken after it was shown:430; Shown suffix is accepted:444; Removing a dependency on an unknown change:453; Notes reach every change:496; Comment reaches its change:525; No change to receive the notes:564; Approval creates every proposed change with its dependencies:35; Final names come from the changes service:61; Amending a started change is refused:76; Unknown existing dependency is refused:93; Amendment of a not-started change:107; Context package carries the brief:130 |
| `H/domain/approval-words.test.ts` | Approval without words:30 |
| `H/domain/proposal.test.ts` | Invalid edits (describe):35; Edited fields as comments:195 |
| `H/server/commands.test.ts` | Unknown Shaping → :334; Blank change-request note → :437; Blank decline reason → :467; An agent cannot approve → :446 (with `tests/repo/shapings-guard.test.ts:114`) |
| `H/review/decisions.test.ts` | Another request does not decide the Shaping:38 |
| `tests/repo/shapings-entries.test.ts` | Entries resolve → several tests, :11–:69 |

**Other capabilities**

| Test file | Scenarios |
|---|---|
| `packages/changes/tests/server/reads.test.ts` | Names in creation order:405; Preview reserves nothing:418 |
| `packages/changes/tests/server/commands.test.ts` | New change is not started:30; Repeated idempotency key:57; Unknown dependency:66; Notes given at creation:170 |
| `tests/web/composition/answer-checks.test.ts` | Spec edited during an approval:68; Cited requirement edited during an answer:111 |
| `tests/web/composition/shaping-reviews.test.ts` | Approval with edits in the app:296; Name taken during an approval:321; Words of requested changes reach the Shaping agent:344 |
| `tests/web/composition/change-agent/status.test.ts` | Listed exactly when allowed:371; Comment of Request changes:442; Notes of Request changes:460 |
| `packages/durable-docs/tests/services/in-unit.test.ts` | Unit sees its own write:291; Same answer as the service:330 |
| `packages/reviews/tests/server/adapters.test.ts` | Unit sees a finding of its own transaction:200; Same report as the adapter:216 |
| `packages/prompts/tests/core-skills/core-skills.test.ts` | Verifier skill does not refute what it could not check:141; Routing skill routes issues by content:113; Routing skill covers unclear messages:98; Working skill covers the Define gate:160; Working skill treats issue text as unverified:177; Shaping skill covers the review:190; Core skills pass the skill format → :13; Every role has a core skill → :24; Working and routing skills cover the phase moves and decisions → :70 and :84 |
| `packages/prompts/tests/{role,phase,task}/render-*.test.ts` | Rendered texts carry the version |
| `packages/prompts/tests/fingerprint.test.ts` | A text change without a version bump fails → :126 |

**ui-request-frame** (`T/` = `tests/`)

| Test file | Scenarios |
|---|---|
| `T/journeys/request-read.journey.ts` | Unsupported claim is marked; Answered request; Earlier rounds are folded; Comments of an earlier round |
| `T/journeys/request-answer.journey.ts` | Answer a question; Draft answer survives closing; Kind without a view |
| `T/web/requests/request-views.test.ts` | Registering a view; View that shows the briefing itself |
| `T/web/requests/shown-content.test.ts` + `T/e2e/review-define-gate.check.ts` | Content not shown yet; View shows an older version |
| `T/web/requests/answer-draft.test.ts` | Option removed by a revision (also `requests-live.check.ts:146`); Draft saved before edits existed |
| `T/e2e/requests-answer.check.ts` | Draft cannot be read:291; Notes too large to save:319; Submitted draft stays gone:276; Content changed at submit:90; Chosen option removed before the submit:108 |
| `T/e2e/requests-render.check.ts` | Withdrawn request:68 |
| `T/e2e/review-define-gate.check.ts` | Shortcut in a view's editor; Locked while sending (also `review-shaping.check.ts`) |
| `T/e2e/requests-request-count.check.ts` | Small and large request:81; Small and large delta:178 |
| `T/web/requests/refusal.test.ts` | Shown name taken before the submit (UI part in `review-shaping.check.ts` "Name taken before the approval") |

**ui-review-shaping-define**

| Test file | Scenarios |
|---|---|
| `T/journeys/review-shaping.journey.ts` | Brief is shown in full; Brief without a change; Graph follows the edits; Rename and approve; Edits survive closing; Edits with Request changes; Invalid name; Dependency cycle; Taken name shows its suffix; Comment on a proposed change |
| `T/journeys/review-define-gate.journey.ts` | Whole spec is read in the gate; Raw text; Comment on a scenario; Earlier comment at its item |
| `T/e2e/review-define-gate.check.ts` | Edited while open; Edited after the question; Comment survives a revision; Commented item is gone; Changed words are marked; Only a reference changes:125 (with `T/web/define-gate/raw-files.test.ts`); on the screen also Drafts gone after the merge:98, Delta emptied while the gate waits:109, Drafts edited after the answer:116 |
| `T/e2e/review-shaping.check.ts` | Name taken before the approval |
| `T/web/shaping-review/review-view.test.ts` | Review of round 1 after round 2; Approved review shows what was created |
| `T/web/define-gate/spec-entries.test.ts` | Removed capability lists its requirements; Every kind of item has an entry |
| `T/web/define-gate/scenario-cards.test.ts` | Scenarios of a changed requirement |
| `T/web/define-gate/gate-view.test.ts` | Drafts gone after the merge; Delta emptied while the gate waits; Drafts edited after the answer |
| `T/web/references/text-diff.test.ts` | Very long text |
| `T/web/define-gate/define-gate.service.test.ts` | Edit during the read; Request of another kind (also both `*-remote.test.ts`) |

**Scenarios without a test:** none.

- Also since iteration 2: "Request of another kind" in both `*-remote.test.ts` with the id of a stored question; "Approval without words" on the created change, `H/server/approve.test.ts:541`.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D14 in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Rows | Result |
|---|---|
| `draftInUnit`/`docIssuesInUnit`, `previewNames` (service), `InlineComment`, `RequestErrorCode` | match |
| `findingsReportInUnit` | match structurally (the return type is inferred) |
| `AnswerChecks`, `AnswerUnits`, `RequestsServiceDeps`, `UserAnswersDeps`, `answer` input | match |
| `evidenceResolverOf`/`evidenceVersionsOf`, `ReviewedShaping.approve`, `ReviewApproval` | match |
| `OpenRequestStatus`, Input text, `ProposalEdit`/`ReviewedChange`, `editBrief`, `applyProposal`, `proposalComments` | match |
| `proposedTarget`/`approvalOrder`, `approveInUnit`, `decideApproved`, `prepareApproval`/`ApprovalInput`, `inAnswerUnit` | match |
| `GateContentSources.docs`, `ShapingErrorCode`, `NewChangeRequest.context`, `PROMPT_SET_VERSION`, `answerUnitsOf` | match |
| `AnswerDraft`, `answerFormSchema`, `ShownContent`, `RequestViewProps`, `RequestKindView`, `CommentView`, `readStable` | match |
| `TextDiff`/`diffWords`/`diffLines`, `DefineGateView`, `CapabilityGroup`/`SpecEntry`/`ScenarioCard`, `ShapingReviewView` | match (`CapabilityGroup.key` is in the later row) |
| `ProposalComment`, `CommentBox.closed` and view tokens, both content queries, `previewNames` query, fixtures | match |

Nothing is mismatched or not comparable. Both deviations listed in `apply.md` (`decideApproved`, `ProposalComment`) are in the table and in the code.

- `RawBlock`, `RawSpecFile`, `textLines` (iteration 2): match.

**Drift warnings** (non-blocking): the fixture row of plan.md lacks three drive steps (S1).

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty)

**Commit range**: `d5251323..23877c10` (60 commits); `e492df0e` after it changes documents only

---

## Issues

### Iteration 1

C1, W1 and S1 to S5 are resolved. C1 was probed for a reference that changes only its target or only its version, in a requirement, a scenario line, a capability purpose, a glossary term and a decision: each is listed and marked, and the data of the raw view holds no id and no `ref:`.

### CRITICAL

None.

### WARNING

- **W1. A line that moved and changed its reference says nothing about the reference.** `raw-files.ts` pairs lines only where a removed part is followed by an added one. The change stays visible as a removed and an added line, but both read the same, so it looks like a mere move. The requirement says without exception that such a line SHALL say so. Reproduced by the parent. Listed in apply.md.
  - Recommendation: narrow the sentence of the requirement to a line that is replaced in place, or pair over the whole file.
- **W2. Two test files fail when they run in one process.** `bun test tests/web/define-gate/define-gate-remote.test.ts tests/web/dev-fixture/dev-compose-restart.test.ts` fails with "number 12 is already used"; `storedQuestion()` in `tests/web/support/dev-app.ts` leaves the shared fixture forge filled. New in iteration 2. `task test:unit` runs with `--parallel` and passes.
  - Recommendation: reset the fixture before `storedQuestion()` disposes its app.

### SUGGESTION

- **S1.** Add `empty-draft`, `retarget-reference` and `merge` to the fixture row of the Contracts in plan.md.
- **S2.** apply.md says the pairing of lines "is linear now". Lines that all read alike still cost a scan each. Soften the sentence.

### Outside this change

- `tests/repo/lint-skip.test.ts` "a killed lint runs again: lint:ts" failed once in the gate of iteration 2 and 1 of 25 times with every core busy. The test, its stubs and `Taskfile.yml` equal `main` (#474). No open issue names it.

---

## Not verified

- The run with a real agent was not repeated after iteration 2.
- The acceptance of milestone M1 (a real agent in the browser, a restart in between) is outside this change's checks and still open.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting W1 and W2
- [ ] FAIL

**Next step**: `/opsx-continue` in this worktree to finalize, then `/opsx-archive`. W1 and W2 can be fixed before the pull request.
