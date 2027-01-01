# Define Gate Review Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md` (decisions D1 to D14).

**Goal:** The user approves exactly the brief and the spec that are shown, and what the user writes reaches the work.

**Architecture:** A port opens the transaction of an answer and hands `requests` its checks bound to it. A Shaping approval takes the edited proposal with the names shown. Two features add main views to the request frame, which lets an answer go only for the content on screen.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, valibot, Svelte 5 with SvelteKit remote functions, `bun:test`, e2e Army.

## Global Constraints

- Before Task 1, in every worktree: `bun install --frozen-lockfile`, `task build:web`, then `bun test tests/repo` is green.
- Every commit runs `task lint` over the whole repository, so each task ends with the app compiling.
- Inside a transaction use only its `trx`; anything else deadlocks on the single connection.
- Production code has JSDoc only: no other comments, no type assertions, no new lint suppressions. Do not write an object key `then`; view types use `whenLines` and `thenLines`.
- `domain/` modules read no clock, id or random value.
- Svelte: `.svelte` files render only; logic lives in `use-*.svelte.ts` hooks or `domain/`. Components do not import `*.remote.ts`. Other features are imported through `domain.ts` (pure) or `index.ts` (UI).
- Client modules import no package root that reaches the store: types only, or `@livespec/shapings/proposal`.
- Logs and stored effect errors carry ids, counts and codes, never notes, comments or spec text.
- Tests live in `packages/<name>/tests/`, `tests/web/<feature>/`, `tests/e2e/`, `tests/journeys/`. TDD: see each new test fail for the stated reason first. No sleep, retry or raised timeout.
- No new dependency and no migration.
- Test titles are the scenario names of the specs.

## Review Focus

- The user writes a long comment, the agent removes that requirement, the user reloads → the text is still there and is sent (Task 7 step 5, Task 9 step 4).
- The user swaps two names (`a` → `b`, `b` → `a`) → both changes are created under the names shown (Task 4, step 1).
- The user removes the only change others depend on by editing dependencies until no order is left → a cycle is named at every change on it, nothing is created (Task 3, step 1).
- Text of a requirement or comment that holds HTML or a chip → shown as text or chip, never as markup (Task 7 step 5, Task 8 step 4).
- Approve is pressed twice quickly → one approval, the second is ignored by the lock or answers `request-closed` (Task 2, step 4).

---

## Contracts

`Async<T, E>` is that of `@livespec/contracts`.

| Name | new / modified | Shape | public |
|---|---|---|---|
| `draftInUnit`, `docIssuesInUnit` | new | `(unit: DocsUnit, p: ProjectId, c: ChangeId) => Promise<SpecDraft \| undefined>`; `… => Promise<readonly ValidationIssue[]>` | yes (`@livespec/durable-docs`) |
| `findingsReportInUnit` | new | `(deps: Pick<ReviewsServiceDeps, "repos">, unit: ReviewsUnit, q: { changeId: ChangeId; phaseId: string }) => ReturnType<ReviewsFindingsReport["ofPhase"]>` | yes (`@livespec/reviews`) |
| `ChangesService.previewNames` | new | `(projectId: ProjectId, bases: readonly string[]) => Promise<readonly string[]>`, same order as `bases` | yes (`@livespec/changes`) |
| `InlineComment` | modified | `{ target: string; text: string; label?: string }`; stored JSON of rounds and answers follows (`v.exactOptional`) | yes / stored |
| `RequestErrorCode` | modified | `+ "owned-by-shaping"`; `stale` may carry `details: { reason: "names" }` | yes |
| `AnswerChecks` | new | `{ evidence: Pick<EvidenceResolver, "resolveMany">; findings: ReviewFindings; conditions: DefineGateConditions }` | yes (`@livespec/requests`) |
| `AnswerUnits` | new | `{ transact<T>(work: (unit: RequestUnit, checks: AnswerChecks) => Promise<T>): Promise<TransactResult<T, DomainEvent>> }` | yes |
| `RequestsServiceDeps` | modified | `- conditions` | yes |
| `UserAnswersDeps` | modified | `+ answerUnits: AnswerUnits` | yes (`/user`) |
| `UserAnswers.answer` input, `AnswerInput` | modified | `+ proposal?: unknown`; `decideAnswer` refuses it for another kind | yes |
| `evidenceResolverOf` | modified | `(resolve: Pick<EvidenceResolver, "resolveMany">, forgeItems: Pick<ForgeItemsService, "load">) => EvidenceResolver`; new `evidenceVersionsOf(changes: Pick<ChangeRepository, "byIds">, search: Pick<ReferenceSearch, "resolveMany">) => Pick<EvidenceResolver, "resolveMany">` | no |
| `ReviewedShaping.approve` | modified | `(req: { shapingId; requestId; notes: string; comments: readonly InlineComment[]; proposal?: unknown }) => Promise<ReviewApproval>` | yes |
| `ReviewApproval` | new | `{ kind: "approved" } \| { kind: "names-changed" } \| { kind: "refused"; error: DomainError<string> }` | yes |
| `OpenRequestStatus.requestedChanges.comments` | modified | entries `+ label?: string` | yes (`@livespec/mcp`) |
| Input text of an answer | modified | `Chose: <label>`, then `Notes: …` when there are notes, then one comment line each | stored |
| `ProposalEdit`, `ReviewedChange` | new | `{ base: string; priority: Priority; dependsOn: ProposedChange["dependsOn"] }`; `ProposalEdit & { name: string }` | yes (`@livespec/shapings/proposal`) |
| `editBrief` | new | `(brief: Brief, edits: readonly ProposalEdit[]) => Result<Brief, InvalidBrief>` | yes (`/proposal`) |
| `applyProposal` | new | `(brief: Brief, raw: unknown) => Result<{ brief: Brief; names: readonly string[] }, InvalidBrief>` | yes (`/proposal`) |
| `proposalComments` | new | `(brief: Brief, edits: readonly ProposalEdit[], nameOf: (id: ChangeId) => string) => readonly { target: string; label: string; text: string }[]` | yes (`/proposal`) |
| `proposedTarget`, `approvalOrder` | new / re-exported | `(base: string) => string`, `proposed/<base>`; as today | yes (`/proposal`) |
| `approveInUnit` request | modified | `ReviewDecisionRequest & { notes: string; comments: readonly { target: string; text: string; label?: string }[]; proposal?: unknown }` | yes (`/review`) |
| `decideApproved` | modified | `(shaping: Shaping, brief: Brief, outcome: ShapingOutcome, f: Facts) => Decision`; stores `brief`. Named in Task 4 of the approved plan, missing from this table until the Task 4 review | yes |
| `prepareApproval`, `ApprovalInput` | modified / new | `(input: { notes: string; comments; proposal?: unknown }) => (ctx, before) => …`; internal, added during apply | no |
| `inAnswerUnit` | new | `(deps, span, id, decide: (request, checks: AnswerChecks, f: Facts) => Promise<Decision>)`; internal, the decision needs the checks | no |
| `GateContentSources.docs` | modified | structural `{ draft; validate }`, so that unit reads fit; internal, added during apply | no |
| `ShapingErrorCode` | modified | `+ "names-changed"`, details `{ names: { shown: string; actual: string }[] }` | yes |
| `NewChangeRequest.context` | modified | `+ notes: readonly string[]` | yes |
| `PROMPT_SET_VERSION` | modified | `7` | yes |
| `answerUnitsOf` | new | `(deps: { store: Store; clock: Clock; tracer: Tracer; reviewFindings?: ReviewFindings; gateConditions?: DefineGateConditions }) => AnswerUnits` in `composition/answer-checks.ts` | no |
| `AnswerDraft` | modified | `+ edits?: unknown`; `AnswerDraftHook + setEdits(edits: unknown): void`; `comments` entries `+ label?: string` | stored draft |
| `answerFormSchema` | modified | `+ proposal: v.optional(v.string(), "")`, the JSON text of `ReviewedChange[]`; `comments` entries `+ label` | no |
| `ShownContent` | new | `{ state: "loading" } \| { state: "failed" } \| { state: "shown"; contentVersion: string; approval?: { proposal?: string; blocked?: string; hint?: string }; changesComments?: AnswerDraft["comments"] }` | no |
| `RequestViewProps` | modified | `+ sending: boolean`, `+ shown: { report(content: ShownContent): void; readonly refusals: number }` | no |
| `RequestKindView` | modified | `+ showsBriefing?: true` | no |
| `CommentView` | new | `{ target: string; label?: string; text: string }`; `comments: readonly CommentView[]` on `RoundOutcome`, on the `awaiting` mode and on the outcomes `answered` and `changes-requested` | no |
| `readStable` | new | `<T>(version: () => Promise<string>, read: () => Promise<T>) => Promise<{ contentVersion: string; value: T }>`, 3 tries, then throws; in `features/requests/server/stable-read.ts` | no |
| `TextDiff`, `diffWords`, `diffLines` | new | `readonly { kind: "same" \| "added" \| "removed"; text: string }[]`; `(before: string, after: string) => TextDiff`; in `features/references/domain/text-diff.ts`; the component `TextDiff` is exported by `features/references/index.ts` | no |
| `DefineGateView` | new | `{ requestId; projectId; version: string; contentVersion: string; document: Partial<Record<"problem" \| "scope" \| "outOfScope" \| "design", string>>; editedSinceAsked: boolean; newerThanAnswer: boolean; delta: { kind: "shown"; capabilities: CapabilityGroup[]; others: SpecEntry[]; files: { path: string; lines: TextDiff }[] } \| { kind: "merged" } \| { kind: "empty" } }` | no |
| `CapabilityGroup`, `SpecEntry`, `ScenarioCard` | new | `{ name: string; entry?: SpecEntry; requirements: SpecEntry[] }`; `{ key: string; kind: DocKind; mark: "new" \| "changed" \| "removed"; title: TextDiff; fields: { label: string; diff: TextDiff }[]; scenarios: ScenarioCard[]; target?: string; label: string }`; `{ key: string; name: string; state: "same" \| "new" \| "changed" \| "removed"; whenLines: TextDiff[]; thenLines: TextDiff[]; target?: string }` | no |
| `ShapingReviewView` | new | `{ requestId; projectId; version: string; contentVersion: string; content: { kind: "brief"; brief: Brief; findings: readonly Finding[]; changeNames: Readonly<Record<string, string>>; names: readonly string[]; closed: boolean } \| { kind: "replaced"; briefing: readonly string[] } }` | no |
| `ProposalComment` | new | the entry type of `proposalComments`; exported with it, missing from the plan until the final review | yes (`/proposal`) |
| `RawBlock`, `RawSpecFile`, `textLines` | new / modified | `{ lines: TextDiff; referenceChanged: boolean }`; `{ path: string; blocks: readonly RawBlock[] }`, which replaces `files: { path; lines }` of `DefineGateView`; `(text: string) => readonly string[]`; internal, iteration 2 | no |
| `changedReferences` | new | `(diffs: readonly TextDiff[]) => ReadonlySet<TextDiff[number]>` in `features/define-gate/domain/reference-marks.ts`; internal, iteration 3 | no |
| `CommentBox` `closed`, `CapabilityGroup.key`, `DefineGateToken`, `ShapingReviewToken` | new | a closed gate shows earlier comments without an editor; a stable list key; the services of the two views; internal, added during apply | no |
| `getDefineGate`, `getShapingReview` | new | `query(requestIdSchema)`; 404 for an unknown request or another kind | no |
| `previewNames` | new | `query({ requestId, edits: ProposalEdit[] })` → `readonly string[] \| null`: names in brief order, `null` when the edits do not fit the brief or break a rule | no |
| Fixture `REQUEST_SCENARIOS`, drive steps | modified | `+ "define-gate" \| "define-gate-large" \| "define-gate-round-2" \| "plan-gate" \| "shaping-review" \| "shaping-review-taken" \| "shaping-review-no-change"`; `+ { kind: "edit-draft"; edit: "text" \| "rename" \| "remove-scenario" }`, `+ { kind: "take-name"; name: string }`, and from iteration 2 `empty-draft`, `retarget-reference`, `merge` | no |

`version` of both views is `RequestDialogView.version` of the request they were read with, so `useLiveRefresh` finds them current and reads once per opening.

`names` of a `ShapingReviewView`: the preview while it can be answered, the names of `outcome.created` by `index` when approved, else empty.

A comment without a label is shown as `Comment` without its target.

Comment targets: `requirement/<item id>`, `scenario/<item id>/<encodeURIComponent(name)>`, `proposed/<base>`.

Copy of the views: `The spec was edited after the question was asked. You see the newest version.` · `The spec was edited after this answer. You see the newest version.` · `The spec changes are part of the specs now.` · `The spec delta holds no change.` · `About something that is no longer there` · `Will be named {name}, because {base} is taken.` · `A name was taken in the meantime. Check the new names and submit again.` · `Use lower-case letters, digits and single hyphens.` · `These changes depend on each other.` · `Another change of this brief has this name.` · `No change receives your notes. They stay on this review.` · `Loading the content…` · `The content could not be read.`

---

## Task 1: Reads the checks and the views need — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/durable-docs/src/services/{durable-docs,in-unit}.ts`, `packages/durable-docs/src/index.ts`, `packages/reviews/src/server/adapters.ts`, `packages/reviews/src/index.ts`, `packages/changes/src/domain/names.ts`, `packages/changes/src/server/{reads,changes-service}.ts`
- Test: `packages/durable-docs/tests/services/in-unit.test.ts`, `packages/reviews/tests/server/adapters.test.ts`, `packages/changes/tests/server/reads.test.ts`

- [ ] **Step 1:** `in-unit.test.ts`: "Unit sees its own write" (revision 1 before the write, 2 inside) and "Same answer as the service". `adapters.test.ts`: "Unit sees a finding of its own transaction" and "Same report as the adapter".
- [ ] **Step 2:** `reads.test.ts`: "Names in creation order", which then creates the three changes and compares, and "Preview reserves nothing". Add a 41-character base used twice: the second name ends with `-2` and has at most 41 characters.
- [ ] **Step 3:** Run the three files → fail on missing exports.
- [ ] **Step 4:** Implement. `draftOf` and `docsOf` move to `services/draft.ts`, used by the service and by the unit functions through `docsTxOf(unit)`. The body of `ofPhase` becomes a function over a `ReviewRepository`. `previewNames` folds `allocateName` over a copy of `repo.names(projectId)`, in a span `changes.previewNames`.
- [ ] **Step 5:** `bun test packages/durable-docs packages/reviews packages/changes` → PASS. Commit `feat(durable-docs,reviews,changes): read drafts, findings and names for a review (#456)`.

---

## Task 2: Answers checked where they are stored — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/requests/src/domain/{comments,ownership}.ts`, `packages/requests/src/user/answer-unit.ts`, `apps/web/src/lib/server/composition/answer-checks.ts`, `packages/requests/tests/domain/comments.test.ts`, `tests/web/composition/answer-checks.test.ts`
- Modify: `packages/requests/src/domain/{answer,request,rounds}.ts`, `packages/requests/src/server/{commands,deps,ports,reads}.ts`, `packages/requests/src/store/rows.ts`, `packages/requests/src/user/answers.ts`, `packages/requests/src/index.ts`, `packages/requests/tests/fakes/ports.ts`, `packages/requests/tests/server/test-support.ts`, `packages/requests/tests/testing/repository-contract.ts`
- Modify: `packages/mcp/src/ports.ts`, `apps/web/src/lib/server/composition/{wire-requests,requests-adapters,define-gate-content}.ts`, `apps/web/src/lib/server/composition/change-agent/{open-requests,draft-references}.ts`, `apps/web/src/lib/features/requests/domain/refusal.ts`
- Test: `packages/requests/tests/user/{answers,review-answers}.test.ts`, `packages/requests/tests/server/{commands,in-unit,input-effect,item-source}.test.ts`, `packages/requests/tests/domain/{answer,rounds}.test.ts`, `packages/requests/tests/validate/validate-request.test.ts`, `tests/web/composition/{requests,wire,shaping-reviews,evidence-resolver}.test.ts`, `tests/web/composition/change-agent/status.test.ts`, `tests/web/requests/request-views.service.test.ts`

- [ ] **Step 1:** `commands.test.ts`: "Shaping review is not opened by the service", "Shaping review is not revised", "Shaping review is not withdrawn alone". `open` and `revise` refuse it also when the content is invalid. Test support gains `openedReview(h, over?, content?)`, which stores `shapingReview()` with `openInUnit`; the tests that used `service.open(shapingReview())` use it, also `request-views.service.test.ts`. `review-answers.test.ts` "Request changes closes a Shaping review": a later `revise` and `withdraw` are `owned-by-shaping`, the rest `request-closed`.
- [ ] **Step 2:** `comments.test.ts`: `Per-IP cap (requirement/d-1): Name the limit`, and `requirement/d-1: Name the limit` without a label. `answer.test.ts`: the Input of an approval is `Chose: Approve\nNotes: Good\nPer-IP cap (requirement/d-1): Name the limit`; "Proposal on another kind". `rounds.test.ts`: "Labelled comment in an Input". The repository contract: "Comment stored before labels" and a round trip with a label. `status.test.ts`: "Comment of Request changes".
- [ ] **Step 3:** Run → fail. Implement 2.1 and 2.2: `open` looks at the raw `kind` before it validates; `revise` and `withdraw` refuse right after `request-not-found`, before validation and state. Run → PASS. Commit `feat(requests)!: leave a Shaping review to its Shaping and send every comment (#456)`.
- [ ] **Step 4:** `answers.test.ts` with a `FakeAnswerUnits` that runs a real transaction, counts reads made outside it and offers `beforeStore(fn)`, which runs once before the transaction opens: "Draft edited while an approval is submitted", "Draft edited while Request changes is submitted", "Finding opened while an approval is submitted", "Checks run in the transaction". `item-source.test.ts` builds its own deps and gets this fake. Keep "Concurrent answers": the same approval sent twice gives one success and one `request-closed`.
- [ ] **Step 5:** `answer-checks.test.ts` on the wired app of `agentHarness()`: "Spec edited during an approval" and "Cited requirement edited during an answer". The edit runs in `beforeNextTransaction` (`tests/web/composition/support/before-transaction.ts`), after the version was read and before the answer's transaction opens. Also: approve a gate whose delta became invalid → `gate-conditions-unmet`, and one with an open finding stored through the reviews service → `open-findings`.
- [ ] **Step 6:** Run → fail.
- [ ] **Step 7:** Implement 2.3. `user/answer-unit.ts` holds `inAnswerUnit(deps, span, id, decide)`: load, checks, decide, `writeOutcome`, publish after commit, clear the draft. `resolveEvidence` and `gateReport` take the reader they use as a parameter. `answerUnitsOf` builds per unit `sqliteChangeRepositories`, `createReferenceSearch` with `withDraftReferences`, `draftInUnit`, `docIssuesInUnit` and `findingsReportInUnit`, each over `const db: Store = unit.trx`. `evidenceResolverOf` is split as in Contracts, so that `resolveMany` needs no forge items. The docs service must not be used here: its reads open a transaction of their own.
- [ ] **Step 8:** `bun test packages/requests packages/mcp tests/web tests/repo` → PASS. Commit `feat(requests)!: check an answer in the transaction that stores it (#456)`.

---

## Task 3: Rules of a reviewed proposal — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/shapings/src/domain/proposal.ts`, `packages/shapings/src/domain/brief-graph.ts`, `packages/shapings/src/proposal/index.ts`, `packages/shapings/tests/domain/proposal.test.ts`
- Modify: `packages/shapings/package.json` (export `./proposal`), `packages/shapings/src/domain/validate-brief.ts`
- Test: `tests/repo/shapings-entries.test.ts`

- [ ] **Step 1:** `proposal.test.ts`: the five cases of "Invalid edits" with their paths; a wrong number of entries → `changes`; an unknown key or a missing `name` → its path; a cycle over three changes names all three; swapped base names are accepted; no proposal for a brief of amendments only is accepted. Unedited fields stay as in the brief.
- [ ] **Step 2:** "Edited fields as comments": texts are `Name: request-limit`, `Priority: high` and `Depends on: rate-limit, add-login` or `Depends on: nothing`; equal values, also with dependencies in another order, give none.
- [ ] **Step 3:** `shapings-entries.test.ts`: the entry imports, and its module graph holds neither `kysely` nor `@livespec/store`.
- [ ] **Step 4:** Run → fail.
- [ ] **Step 5:** Implement. `cyclic`, `checkGraph` and the parsing of `dependsOn` move to `brief-graph.ts`, so a brief and a proposal share them.
- [ ] **Step 6:** `bun test packages/shapings tests/repo` → PASS. Commit `feat(shapings): check a reviewed proposal (#456)`.

---

## Task 4: Approval of what the user saw — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `packages/shapings/src/domain/approval-words.ts`, `packages/shapings/tests/domain/approval-words.test.ts`
- Modify: `packages/shapings/src/review/decisions.ts`, `packages/shapings/src/server/{approve,ports}.ts`, `packages/shapings/src/domain/{approval,context,shaping}.ts`, `packages/shapings/tests/fakes/ports.ts`, `packages/shapings/tests/server/test-support.ts`
- Modify: `packages/requests/src/server/{ports,review-answers}.ts`, `packages/requests/src/user/answers.ts`, `packages/requests/tests/fakes/ports.ts`
- Modify: `apps/web/src/lib/server/composition/{reviewed-shapings,shapings-adapters}.ts`, `apps/web/src/lib/features/dev-fixture/server/board-seed-ports.ts`, `tests/web/composition/support/app-setup.ts`
- Test: `packages/shapings/tests/server/approve.test.ts`, `packages/shapings/tests/review/decisions.test.ts`, `packages/shapings/tests/domain/approval.test.ts` (`decideApproved` takes the brief), `packages/shapings/tests/fakes/ports.test.ts` (`context.notes`), `packages/requests/tests/user/review-answers.test.ts`, `tests/web/composition/{shaping-reviews,reviewed-shapings-adapter}.test.ts`

- [ ] **Step 1:** `approve.test.ts`: "Edited proposal is what is created", "Name taken after it was shown", "Shown suffix is accepted", "Removing a dependency on an unknown change", and swapped names. The test helper `approveReview` sends the brief's own values unless a test passes others. It learns the names from a first run with the base names: when that is refused with `names-changed` and rolled back, it runs again with the `actual` names of the details. `board-seed.test.ts` uses the same helper.
- [ ] **Step 2:** `approval-words.test.ts`: the four scenarios of "Words given with an approval", and a comment on an unknown target treated as notes. A comment reads `Comment: <text>` in a context package.
- [ ] **Step 3:** `review-answers.test.ts`: "Approval hands on what the user wrote" and "Name no longer free".
- [ ] **Step 4:** `shaping-reviews.test.ts`: "Approval with edits in the app" (start the change, read its first Input), "Name taken during an approval", "Words of requested changes reach the Shaping agent". `answerReview` of `app-setup.ts` builds the proposal from the stored brief and `previewNames`.
- [ ] **Step 5:** Run → fail.
- [ ] **Step 6:** Implement. `prepareApproval` applies the proposal first, uses the edited brief for `checkNamed`, `createAll` and `planEffects`, compares created names with those shown after the last creation, and passes the brief to `decideApproved`, which stores it. `answerReview` throws `ReviewRefused` for both other kinds of `ReviewApproval`, so the unit rolls back.
- [ ] **Step 7:** `bun test packages/shapings packages/requests tests/web tests/repo` → PASS. Until Task 8 the web form sends no proposal, so an approval there is refused with `invalid-brief`; no recorded test does it. Commit `feat(shapings)!: approve the proposal and the names the user saw (#456)`.

---

## Task 5: Shaping skill — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/prompts/src/core-skills/shaping.ts`, `packages/prompts/src/version.ts`
- Test: `packages/prompts/tests/fingerprint.test.ts`, `packages/prompts/tests/core-skills/core-skills.test.ts`, and the three that name version 6: `packages/prompts/tests/task/render-task-packet.test.ts`, `packages/prompts/tests/role/render-role-prompt.test.ts`, `packages/prompts/tests/phase/render-phase-entry.test.ts`

- [ ] **Step 1:** "Shaping skill covers the review": the text holds `in review`, `Changes requested`, `submit_shaping_brief` and `edited`. Run → fail.
- [ ] **Step 2:** Add to `## Method`: "While the brief is in review, `record_findings`, `ask_question`, `submit_shaping_brief` and `dispatch_subagent` are refused. Answer a discussion with `reply_to_request`, then end the turn." and "On `Changes requested`, address every note and comment. A comment of the form `Name:`, `Priority:` or `Depends on:` is a value the user edited: take it over. Then submit a new brief." Version 7 with its fingerprint; the scenario "Rendered texts carry the version" expects 7.
- [ ] **Step 3:** `bun test packages/prompts tests/repo` → PASS. Commit `feat(prompts): tell the Shaping agent what a review asks of it (#456)`.

---

## Task 6: Request frame — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** Task 4

**Files (under `apps/web/src/lib/features/requests/`):**
- Create: `domain/{shown-content,comments}.ts`, `hooks/use-shown-content.svelte.ts`, `hooks/use-comments.svelte.ts`, `components/{CommentBox,CommentList,LostComments}.svelte`, `server/stable-read.ts`
- Modify: `request-views.ts`, `requests.types.ts`, `index.ts`, `domain.ts`, `domain/{types,rounds,answer-mode,answer-draft,refusal}.ts`, `schemas/answer.schema.ts`, `server/request-views.service.ts`, `hooks/{use-answer-draft,use-answer-form}.svelte.ts`, `components/{RequestMain,AnswerArea,AnswerOptions,RequestOutcome,EarlierRounds}.svelte`
- Test: `tests/web/requests/{shown-content,comments,stable-read}.test.ts` (new), `tests/web/requests/{answer-draft,answer-schema,answer-mode,refusal,view,request-views,request-views.service}.test.ts`

**Interfaces:**
- Produces for Tasks 7 and 8: `RequestViewProps`, `ShownContent`, `CommentBox` (`{ target; label; draft; locked; earlier }`), `LostComments` (`{ targets: ReadonlySet<string>; draft; locked }`), `readStable`, `requestIdSchema`.

- [ ] **Step 1:** `shown-content.test.ts`: `submitBlock(content, { hasMain, contentVersion, choice })` answers `loading`, `failed`, `approval.blocked` (only for an approval) or nothing; "Content not shown yet" and "View shows an older version" as cases; a kind without a `Main`, a question included although it is registered, is never blocked.
- [ ] **Step 2:** `comments.test.ts`: `withComment(comments, c)` replaces by target and removes a blank one; `lostComments(comments, targets)`; `earlierComments(rounds, target)` gives round and text. `stable-read.test.ts`: version `a` before and `b` after → reads again and answers `b`; three moves → throws.
- [ ] **Step 3:** `answer-draft.test.ts` "Draft saved before edits existed". `answer-schema.test.ts`: `proposal` and labels pass. `request-views.service.test.ts`: `proposal` text reaches `answers.answer` parsed; text that is no JSON → `invalid-answer`; Request changes sends `comments` and no proposal. `refusal.test.ts`: `stale` with reason `names` gives the names copy on the form, not on `contentVersion`.
- [ ] **Step 4:** `view.test.ts` and `answer-mode.test.ts`: comments with labels in the awaiting mode, both outcomes and earlier rounds. `request-views.test.ts`: "View that shows the briefing itself".
- [ ] **Step 5:** Run → fail. Implement the domain, schema and service parts → PASS.
- [ ] **Step 6:** Components and hooks. `useShownContent` holds the reported content and `refusals`; the answer form adds `approval.proposal` for an approval and `changesComments` for Request changes to its hidden inputs, and is `blocked` by `submitBlock`. `CommentBox` is a button `Comment on <label>` that opens a textarea named the same, in a `<form>` of its own whose submit does nothing, so the submit shortcut does not answer; it is read-only while `sending`. A comment is written to the draft on input, so it is in the hidden inputs before a submit. `approval.hint` is shown at the submit.
- [ ] **Step 7:** Run `bunx @sveltejs/mcp svelte-autofixer <file> --async` on each changed `.svelte` and `.svelte.ts`. `bun test tests/web tests/repo && task lint && task e2e:technical:replay -- tests/e2e/requests-answer.check.ts` → PASS. Commit after step 5 `feat(web-ui): decide when a request view may be answered (#456)` and after step 7 `feat(web-ui): answer only the content a request view shows (#456)`.

---

## Task 7: Define gate view — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:**
- Create: `apps/web/src/lib/features/references/domain/text-diff.ts`, `apps/web/src/lib/features/references/components/TextDiff.svelte`
- Create under `apps/web/src/lib/features/define-gate/`: `domain.ts`, `index.ts`, `kinds.ts`, `domain/{types,spec-entries,scenario-cards,comment-targets,raw-files,gate-view}.ts`, `server/define-gate.service.ts`, `remote/define-gate.remote.ts`, `hooks/use-define-gate.svelte.ts`, `components/{DefineGateMain,ChangeDocument,SpecDelta,CapabilitySection,SpecEntryCard,ScenarioCard,RawSpec}.svelte`
- Create: `apps/web/src/lib/server/composition/wire-review-views.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens,wire}.ts`, `apps/web/src/routes/dialog-kinds.ts`, `apps/web/src/lib/features/references/{domain,index}.ts`, `apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts`, `apps/web/src/lib/features/dev-fixture/server/request-seed.ts`, `tests/journeys/request-answer.journey.ts`, `.e2e/cache/**`
- Test: `tests/web/references/text-diff.test.ts`, `tests/web/dev-fixture/request-seed.test.ts`, `tests/web/define-gate/{spec-entries,scenario-cards,gate-view,define-gate.service,client-imports}.test.ts`, `tests/web/composition/review-views.test.ts`

- [ ] **Step 1:** `text-diff.test.ts`: "Changed words are marked"; equal texts give one `same`; an empty side; joining `same` and `added` gives the new text and `same` and `removed` the old one, for ten fixed pairs with line breaks and Vietnamese text; a chip whose version changed is one removed and one added token, each a whole chip; "Very long text". Commit `feat(web-ui): word and line differences (#456)`.
- [ ] **Step 2:** `spec-entries.test.ts` over plain items and operations: marks, grouping, order (capability name, then position), "Removed capability lists its requirements", "Every kind of item has an entry". `scenario-cards.test.ts`: "Scenarios of a changed requirement"; two scenarios of one name: only the first has a target.
- [ ] **Step 3:** `gate-view.test.ts`: "Drafts gone after the merge", "Delta emptied while the gate waits", "Drafts edited after the answer", "Edited after the question" (evidence of a draft resolves `changed`). `define-gate.service.test.ts`: "Edit during the read" with a docs fake that edits after its first read; one read of the living docs and of the draft per try.
- [ ] **Step 4:** `review-views.test.ts` on the wired app: the view of a gate requested by the agent holds the document and every operation, and its content version is accepted by `answer`; "Request of another kind": the service answers nothing for a question and for an unknown id. Run all → fail; implement domain, service, remote and wiring → PASS. Commit `feat(web-ui): read the spec a Define gate asks about (#456)`. The LCS table is over tokens split at word boundaries with their whitespace; `MAX_CELLS = 4_000_000`.
- [ ] **Step 5:** Components. Text goes through `RichText`, never `{@html}`. Marks use `<ins>` and `<del>` with a visually hidden `added` and `removed`. The toggle is two buttons, `Entries` and `Raw text`, with `aria-pressed`. `LostComments` gets the targets of the view. The raw view shows plain text. The hook reports to `shown` and follows the version of the shown request with `useLiveRefresh`, which reads once per version; a hand-written effect would loop when the view is newer than the frame.
- [ ] **Step 6:** Seed `plan-gate` (change in `plan`, evidence the cited requirement), let the journey "Kind without a view" use it, record that journey.
- [ ] **Step 7:** `tests/web/define-gate/define-gate-remote.test.ts`, on the built binary like `tests/web/requests/requests-remote.test.ts`: an unknown id gives 404, a malformed one 400. It needs the components of step 5 in the bundle.
- [ ] **Step 8:** Autofixer as in Task 6. `task build:web && bun test tests/web tests/repo && task lint` → PASS. Other recordings of a Define gate may be stale until Task 9; note them in `apply.md`. Commit `feat(web-ui): show the spec in the Define gate (#456)`.

---

## Task 8: Shaping review view — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Hard
**Blocked by:** Task 7

**Files:**
- Create under `apps/web/src/lib/features/shaping-review/`: `domain.ts`, `index.ts`, `kinds.ts`, `schemas/proposal.schema.ts`, `domain/{types,review-view,proposal-edits,edit-issues,dependency-graph}.ts`, `server/shaping-review.service.ts`, `remote/shaping-review.remote.ts`, `hooks/{use-shaping-review,use-proposal-edits,use-final-names}.svelte.ts`, `components/{ShapingReviewMain,ProposedChangeCard,DependencyPicker,DependencyGraph,BriefFindings,ReplacedBrief}.svelte`
- Modify: `apps/web/src/lib/server/composition/{tokens,wire-review-views}.ts`, `apps/web/src/routes/dialog-kinds.ts`
- Test: `tests/web/shaping-review/{review-view,proposal-edits,edit-issues,dependency-graph,shaping-review.service,client-imports}.test.ts`, `tests/web/composition/review-views.test.ts`; `tests/web/support/client-imports.ts` allows exactly `@livespec/shapings/proposal`

- [ ] **Step 1:** `review-view.test.ts`: "Approved review shows what was created", a review closed by Request changes has no names, "Review of round 1 after round 2" (by the `detail` of the latest `brief-submitted` step), names of amended and depended-on changes. `proposal-edits.test.ts`: stored edits that do not fit the brief (another count, unknown shape) are dropped; `reportOf(edits, names)` gives the proposal text, `blocked` while names are unknown or edits invalid, `changesComments` from `proposalComments`, and the hint for a brief without a change.
- [ ] **Step 2:** `edit-issues.test.ts`: messages per change for the three rules. `dependency-graph.test.ts`: levels by longest path, edges by index, nothing without a dependency.
- [ ] **Step 3:** `shaping-review.service.test.ts`: names come from `changes.previewNames` in `approvalOrder` and return in brief order, also when a dependency reverses it. `review-views.test.ts`: the view of a submitted brief; approving with its names succeeds, and the view read afterwards shows the approved values. `previewNames` answers `null` for a cycle. Run → fail; implement → PASS. Commit `feat(web-ui): read a brief with the names it would get (#456)`.
- [ ] **Step 4:** Components and hooks. Name is a text input, priority a native `<select>`, dependencies a group of checkboxes, each labelled with the change's name; the fields of a card are in a `<form>` of their own whose submit does nothing, and its `CommentBox` stands next to that form, because forms cannot be nested. `useFinalNames` asks `previewNames` 250 ms after the last valid edit through `After` (`lib/shared/domain/after-timeout.ts`), again when `refusals` rises, and offers `Try again`. The graph is an ordered list of levels with `after <names>` as text. `showsBriefing: true`. The view follows the version of the shown request as in Task 7, so it shows the approved values after the answer.
- [ ] **Step 5:** `tests/web/shaping-review/shaping-review-remote.test.ts` as in Task 7, step 7, for both queries. Autofixer. `task build:web && bun test tests/web tests/repo && task lint` → PASS. Commit `feat(web-ui): review and edit a brief before approving it (#456)`.

---

## Task 9: Dev fixture and technical checks — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Normal
**Blocked by:** Task 8

**Files:**
- Create: `apps/web/src/lib/features/dev-fixture/server/{review-seed,review-drive}.ts`, `tests/e2e/review-define-gate.check.ts`, `tests/e2e/review-shaping.check.ts`, `tests/e2e/support/review-dialog.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/schemas/request-seed.ts`, `apps/web/src/lib/features/dev-fixture/server/{request-seed,request-drive,request-seed-ports}.ts`, `tests/e2e/requests-request-count.check.ts`, `.e2e/cache/**`
- Test: `tests/web/dev-fixture/request-seed.test.ts`

- [ ] **Step 1:** `request-seed.test.ts`: every new scenario seeds through the real services; the two gates of the change `per-ip-cap` hold a document and drafts; `define-gate` has one new, one changed and one removed requirement, a term and a scenario `Burst`; `shaping-review` has the brief of "Brief is shown in full"; `shaping-review-taken` has a change `rate-limit`; each drive step applies.
- [ ] **Step 2:** Run → fail; implement → PASS. `gate`, `gate-awaiting` and `gate-round-2` keep their names and get the drafts of `define-gate`, so the existing journeys see a real gate. Every seeded gate cites the change document and the spec delta at their versions, next to the requirement; without that an edited draft raises no "Content changed".
- [ ] **Step 3:** `review-define-gate.check.ts`: "Edited while open", "Edited after the question", "Changed words are marked" (roles `insertion`), "Content not shown yet" and "View shows an older version" with `hold-route.ts`, "Locked while sending", "Shortcut in a view's editor" (with `fixPlatform`).
- [ ] **Step 4:** Same file: "Comment survives a revision" and "Commented item is gone", with the draft written by the agent step, then `driveRequest` and Reload. `review-shaping.check.ts`: "Name taken before the approval" / "Shown name taken before the submit". `requests-request-count.check.ts`: "Small and large delta" with `define-gate` and `define-gate-large` (30 operations, 5 capabilities, and chips in ten of the texts, which may add one reference batch and one forge batch to those of the frame), and the requests of `shaping-review`.
- [ ] **Step 5:** `task e2e:technical:record -- tests/e2e/review-define-gate.check.ts`, the same for the other two, `bun fmt --no-script .e2e/cache`, then `task e2e:technical:replay` over all; record stale entries of the request checks again. Commit `test(web): technical checks of both reviews (#456)` with the cache.

---

## Task 10: Journeys, documents and the full gate — implements 10

**Covers:** 10.1, 10.2, 10.3
**Difficulty:** Normal
**Blocked by:** Task 5, Task 9

**Files:**
- Create: `tests/journeys/{review-shaping,review-define-gate}.journey.ts`
- Modify: `tests/journeys/request-read.journey.ts`, `.e2e/cache/**`, `docs/design/workbench/{10-user-and-web-ui,30-platform}.md`
- Test: `tests/repo/journeys.test.ts` (unchanged, must pass)

- [ ] **Step 1:** `review-shaping.journey.ts` and `review-define-gate.journey.ts`: the journeys marked S and G below, each an `agent.act` per user action followed by an `expect`. "Rename and approve" expects `request-limit` in the dialog after the answer, with priority high, then opens the board and expects `request-limit`. The board row shows no priority (`ui-board`, "Board row content"); corrected during apply.
- [ ] **Step 2:** `request-read.journey.ts` gains "Comments of an earlier round".
- [ ] **Step 3:** `task e2e:journeys:record -- --workers 1`, `bun fmt --no-script .e2e/cache`, `task e2e:journeys:replay` → PASS. No native action is added without a recorded attempt that fails.
- [ ] **Step 4:** `10-user-and-web-ui.md`: the Shaping review (what is editable), the Define gate (newest draft, comments by item) and "what is shown is what is answered". `30-platform.md` section 7: R3 names `AnswerUnits`; the table gets "Checks of a user's answer (`requests`) | R2 | follows".
- [ ] **Step 5:** Run M1's review part once with a real agent: idea → Shaping approved with an edited name and a note → Start → changes requested on the spec with a comment → approved. Note in `apply.md` what the agent received.
- [ ] **Step 6:** `task check && task test:os && task e2e`. Write the scenario ↔ journey matrix and one line per case of #456 into `apply.md`. Commit `test(web): user journeys of both reviews (#456)`.

---

## Scenario → test

Files: AN `packages/requests/tests/user/answers.test.ts` · RA `packages/requests/tests/user/review-answers.test.ts` · CM `packages/requests/tests/server/commands.test.ts` · AC `tests/web/composition/answer-checks.test.ts` · SR `tests/web/composition/shaping-reviews.test.ts` · AP `packages/shapings/tests/server/approve.test.ts` · PR `packages/shapings/tests/domain/proposal.test.ts` · S `tests/journeys/review-shaping.journey.ts` · G `tests/journeys/review-define-gate.journey.ts` · DC `tests/e2e/review-define-gate.check.ts` · SC `tests/e2e/review-shaping.check.ts`.

**requests**
- Draft edited while an approval is submitted · Draft edited while Request changes is submitted · Finding opened while an approval is submitted · Checks run in the transaction → AN
- Labelled comment in an Input → `packages/requests/tests/domain/rounds.test.ts`
- Comment stored before labels → `packages/requests/tests/testing/repository-contract.ts`
- Shaping review is not opened by the service · Shaping review is not revised · Shaping review is not withdrawn alone → CM
- Comments of an approval reach the asker · Proposal on another kind → AN, `packages/requests/tests/domain/answer.test.ts`
- Approval hands on what the user wrote · Name no longer free · Request changes closes a Shaping review → RA
- Shaping review cites only its Shaping → `packages/requests/tests/server/in-unit.test.ts`, `packages/requests/tests/validate/validate-request.test.ts`

**shaping**
- Edited proposal is what is created · Name taken after it was shown · Shown suffix is accepted · Removing a dependency on an unknown change → AP
- Invalid edits · Edited fields as comments → PR
- Notes reach every change · Comment reaches its change · Approval without words · No change to receive the notes → `packages/shapings/tests/domain/approval-words.test.ts`, AP
- Entries resolve → `tests/repo/shapings-entries.test.ts`

**change-lifecycle, durable-docs, review-findings**
- Notes given at creation → `tests/web/composition/shaping-reviews.test.ts` "Approval with edits in the app", `packages/changes/tests/server/start.test.ts`
- Names in creation order · Preview reserves nothing → `packages/changes/tests/server/reads.test.ts`
- Unit sees its own write · Same answer as the service → `packages/durable-docs/tests/services/in-unit.test.ts`
- Unit sees a finding of its own transaction · Same report as the adapter → `packages/reviews/tests/server/adapters.test.ts`

**composition-root, mcp-tools-change**
- Spec edited during an approval · Cited requirement edited during an answer → AC
- Approval with edits in the app · Words of requested changes reach the Shaping agent · Name taken during an approval → SR
- Comment of Request changes → `tests/web/composition/change-agent/status.test.ts`

**role-prompts**
- Shaping skill covers the review → `packages/prompts/tests/core-skills/`
- Rendered texts carry the version → `packages/prompts/tests/{task,role,phase}/render-*.test.ts`
- A text change without a version bump fails → `packages/prompts/tests/fingerprint.test.ts`

**ui-request-frame**
- View that shows the briefing itself → `tests/web/requests/request-views.test.ts`
- Content not shown yet · View shows an older version → `tests/web/requests/shown-content.test.ts`, DC
- Draft saved before edits existed → `tests/web/requests/answer-draft.test.ts`
- Comments of an earlier round → journey in `tests/journeys/request-read.journey.ts`
- Kind without a view → journey in `tests/journeys/request-answer.journey.ts`
- Locked while sending · Shortcut in a view's editor → DC
- Small and large delta → `tests/e2e/requests-request-count.check.ts`
- Shown name taken before the submit → SC, `tests/web/requests/refusal.test.ts`

**ui-review-shaping-define**
- Journeys S: Brief is shown in full · Brief without a change · Graph follows the edits · Rename and approve · Edits survive closing · Edits with Request changes · Invalid name · Dependency cycle · Taken name shows its suffix · Comment on a proposed change
- Journeys G: Whole spec is read in the gate · Raw text · Comment on a scenario · Earlier comment at its item
- Review of round 1 after round 2 · Approved review shows what was created → `tests/web/shaping-review/review-view.test.ts`
- Name taken before the approval → SC
- Removed capability lists its requirements · Every kind of item has an entry → `tests/web/define-gate/spec-entries.test.ts`
- Scenarios of a changed requirement → `tests/web/define-gate/scenario-cards.test.ts`
- Drafts gone after the merge · Delta emptied while the gate waits · Drafts edited after the answer → `tests/web/define-gate/gate-view.test.ts`
- Changed words are marked → `tests/web/references/text-diff.test.ts`, DC
- Very long text → `tests/web/references/text-diff.test.ts`
- Only a reference changes → `tests/web/define-gate/raw-files.test.ts`, DC
- Moved line with another reference → `tests/web/define-gate/raw-files.test.ts`
- Edited after the question → `tests/web/define-gate/gate-view.test.ts`, DC
- Edited while open · Comment survives a revision · Commented item is gone → DC
- Edit during the read → `tests/web/define-gate/define-gate.service.test.ts`
- Request of another kind → `tests/web/composition/review-views.test.ts`, `tests/web/{define-gate,shaping-review}/*-remote.test.ts`

**Unchanged scenarios in modified requirements** keep their tests:
- `requests`: `packages/requests/tests/{server,user,validate}/`. Tests that opened a Shaping review through the service open it with `openInUnit` (Task 2, step 1).
- `shaping`: `packages/shapings/tests/{server,review}/`, `tests/repo/shapings-guard.test.ts`. Approvals send the brief's own values (Task 4, step 1).
- `ui-request-frame`: `tests/web/requests/`, `tests/e2e/requests-*.check.ts`, `tests/journeys/request-{read,answer}.journey.ts`.
- `role-prompts`: `packages/prompts/tests/`. `mcp-tools-change`: `tests/web/composition/change-agent/status.test.ts`.
