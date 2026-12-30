# Define Agent Tools Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md` (decisions D1 to D13).

**Goal:** The main agent of a started change writes its spec and gets it approved at the Define gate through livespec tools alone.

**Architecture:** Thin tools in `@livespec/mcp` call ports; one table per agent decides refusals and allowed actions. `changes` owns the document and the authoring rule, `durable-docs` the revision of a delta, `requests` the gate and its discussion. The app binds them and runs a guard and its write in one transaction.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, valibot, `bun:test`, e2e Army.

## Global Constraints

- Before Task 1, in every worktree: `bun install --frozen-lockfile` and `task build:web`, then `bun test tests/repo` is green. Without them four tests fail on missing packages and a missing build.
- Inside a transaction use only its `trx`; anything else deadlocks on the single connection. Port facts are read before the unit opens.
- Production code has JSDoc only: no other comments, no type assertions, no new lint suppressions. The `then` key is spelled only in `durable-docs/src/decode/decode.ts`.
- `domain/` modules read no clock, id or random value.
- `packages/mcp/src/index.ts` reaches no workflow package and only `@livespec/durable-docs/content` of the docs package.
- No argument key may hold a decision word (`answer`, `approve`, `outcome`, ...) or equal a scope key (`changeId`, `role`, `project`, ...).
- Logs, audit rows and stored effect errors carry ids, counts and codes, never text of a user, a draft or a request.
- Tests live in `packages/<name>/tests/` and `tests/web/`. TDD: see each new test fail for the stated reason first. No sleep, retry or raised timeout.
- No new external dependency. Migrations only as listed in Contracts.
- Test titles are the scenario names of the specs.
- Tasks that run at the same time use separate worktrees; each runs the tests of its own step only on its own changes.

## Review Focus

- The user abandons the change while the agent writes its delta → no lock is left behind (Task 8, step 5).
- The user approves while the agent edits or asks again → the approved content stays, and no second gate appears (Task 3 step 5, Task 8 steps 5 and 6).
- The agent writes the same document text again while the gate is open → the user's read version is still valid (Task 5, step 3).
- The user's message holds text that looks like another request's id → the thread keeps it unchanged and the Input still names the right request (Task 3, step 1).
- The main session is replaced between Request changes and the next edit → the successor sees the notes and revises the same gate (Task 10, step 2).

---

## Contracts

`Async<T, E>` is that of `@livespec/contracts`.

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ToolRegistry.get` | modified | `(role: SessionRole, name: string) => AnyTool \| undefined` | yes (`@livespec/mcp`) |
| `ChangeToolState` | new | `{ stage: "not-started" \| "closed" } \| { stage: "started"; paused: boolean; phase: { id: string; kind: PhaseKind; iteration: number; gate: "human" \| "self" \| "escalating" }; gateApproved: boolean }` | yes |
| `MAIN_AGENT_TOOLS`, `MainAgentTool` | new | the eight names as a const tuple, and its union | yes |
| `changeToolRefusal`, `allowedChangeTools` | new | `(tool: MainAgentTool, s: ChangeToolState) => string \| undefined`; `(s: ChangeToolState) => readonly string[]`, sorted | yes |
| `SHAPING_AGENT_TOOLS`, `shapingToolRefusal`, `allowedShapingTools` | new | the same for the seven Shaping tools over `ShapingStateView` | yes |
| `allowedSurveyTools` | new | `(state: ScoutSurveyStateName \| undefined) => readonly string[]` | yes |
| `checkShapingState` | modified | `(states, binding, tool: ShapingAgentTool)`; replaces `opts.allowInReview` | yes |
| `ChangeCaller` | new | `{ sessionId: SessionId; projectId: ProjectId; changeId: ChangeId }` | yes |
| `ChangeStates` | new | `{ read(id: ChangeId): Promise<ChangeToolState \| undefined> }` | yes |
| `DeltaOperationArg` | new | `{ op: "add"; kind; content } \| { op: "change"; item: string; kind; content } \| { op: "remove"; item: string }`, `content` by `kind` from `writtenContentSchemas` | yes |
| `ChangeDrafts` | new | `writeDocument(by: ChangeCaller, f: ChangeDocumentFields): Async<{ reference: string }, string>`; `editDelta(by, ops: readonly DeltaOperationArg[]): Async<{ applied: { index: number; item: string }[]; refused: { index: number; code: string; message: string }[]; reference?: string }, string>` | yes |
| `ChangeRequests` | new | `gate(by, g: GateArg): Async<{ requestId: string; round: number }, string>`; `question(by, q: QuestionContent): Async<{ requestId: string }, string>` | yes |
| `GateArg`, `QuestionContent` | new | `{ ask; whyNow; ifLater: string; claims: { text: string; evidence: readonly Reference[] }[]; evidence: readonly Reference[] }`; the fields of `QuestionInput` without `shapingId`, `projectId`, `asker` | yes |
| `ChangeMessages` | new | `acknowledge(by, line): Async<{ inputId: string; messageId?: string }, string>`; `handBack(by, message: string, reason: string): Async<void, string>`; `progress(by, { text: string; mark: ProgressMark }): Async<void, string>` | yes |
| `RequestReplies` | new | `{ reply(by: SessionId, request: string, text: string): Async<void, string> }`; also a field of `ShapingAgentPorts` | yes |
| `createMainAgentTools` | new | `(ports: MainAgentPorts) => readonly AnyTool[]`, `MainAgentPorts = { states; drafts; requests; messages; replies }` | yes |
| `createInMemoryMainAgentPorts` | new | fakes of those ports with `calls`, `setState(id, state)` and `refuseNext(port, error)`, as the Shaping fakes have | yes (`/testing`) |
| `SubjectStatus` | modified | `openRequests` entries gain `awaitingRevision?: true` and `requestedChanges?: { notes: string; comments: readonly { target: string; text: string }[] }`; optional `change?: { iteration?: number; paused: boolean; gate?: { required: boolean; state: GateState["state"]; requestId?: string }; drafts: readonly string[] }`; optional `shaping?: { stage: ShapingStateView["stage"]; inReview: boolean; findings: readonly { claim: string; status: string }[]; surveys: readonly { reference: string; task: string; state: string }[] }` | yes |
| `writtenContentSchemas` | new | `{ [K in DocKind]: strict object schema with output WriteContent<K> }` in `src/content/index.ts` | yes (`@livespec/durable-docs/content`) |
| `SpecDraft`, `DurableDocs.draft` | new | `{ revision: number; updatedAt: Date; ops: readonly DeltaOp[] }`; `(p: ProjectId, c: ChangeId) => Promise<SpecDraft \| undefined>` | yes |
| `DeltaWrite` (`change`) | modified | `+ kind?: string`; another kind than the item's is `invalid-op` | yes |
| `DocsTx` | modified | `+ bumpRevision(c: ChangeId, at: Date): Promise<void>`; `+ revision(c: ChangeId): Promise<{ revision: number; updatedAt: Date } \| undefined>` | yes |
| `writeDeltaInUnit`, `hasDeltaInUnit` | new | `(deps: DocsInUnitDeps & Pick<DurableDocsDeps, "concurrency">, unit: DocsUnit, w: DeltaWrite) => Async<{ itemId: DocId }, "invalid-op" \| "spec-locked">`; `(unit: DocsUnit, c: ChangeId) => Promise<boolean>` | yes |
| Migration `202701100000_docs_delta_revisions` | new | `docs_delta_revisions(change_id text primary key, revision integer not null check (revision >= 1), updated_at integer not null)`; one row at revision 1 per change in `docs_delta_ops`, `updated_at` the migration's time | stored |
| `RequestErrorCode` | modified | `+ "gate-approved"` | yes |
| `RequestErrorCode` | modified | `+ "gate-conditions-unmet"`, details `{ code: string; details?: Record<string, unknown> }`. Added during apply after the final review; decided by the user on 2026-12-30 | yes |
| `DefineGateConditions` | new | `{ refusal(q: { projectId: ProjectId; changeId: ChangeId }): Promise<DomainError<string> \| undefined> }`; `RequestsServiceDeps.conditions`; `AnswerContext.conditions: DomainError<string> \| undefined`. Same decision | yes (`@livespec/requests`) |
| `defineGateContentRefusal` | new | `(f: Pick<DefineGateFacts, "hasDelta" \| "document" \| "docIssues">) => DomainError<ChangeErrorCode> \| undefined`. Same decision | yes (`@livespec/changes`) |
| `GateState`, `RequestsService.gateState` | new | `{ state: "none" } \| { state: "waiting" \| "awaiting-revision" \| "approved"; requestId: RequestId }`; `(changeId, phaseId, iteration) => Promise<GateState>` | yes |
| `gateApprovedInUnit` | new | `(deps: Pick<InUnitDeps, "repos">, unit: RequestUnit, changeId, phaseId, iteration) => Promise<boolean>` | yes |
| `DISCUSSION_KEY_PREFIX` | new | `"request:"` | yes (`@livespec/requests`) |
| Discussion Input text | modified | the user's text, a blank line, then `(Discussion of request <id>: "<ask>". Reply with reply_to_request.)` | stored |
| `InputQueue.acknowledgeNext` | modified | `(s, line, opts?: { readonly keyPrefixes?: readonly string[] })`; `InputRepository.oldestUnacknowledged(s, keyPrefixes?)` | yes |
| `CHAT_KEY_PREFIX`, `chatMessageIdOf` | new | `"chat:"`; `(key: string, projectId: string, changeId: string) => string \| undefined` | yes (`@livespec/orchestrator`) |
| `OrchestratorService.handBack` | modified | `(projectId, messageId, reason, from?: ChangeId)` | yes |
| `ChangeDocument`, `ChangeDocumentFields` | new | fields plus `{ changeId: ChangeId; version: number; updatedAt: Date }`; `Partial<Record<"problem" \| "scope" \| "outOfScope" \| "design", string>>` | yes (`@livespec/changes`) |
| `ChangeErrorCode` | modified | `+ "invalid-document" \| "not-in-specify-phase" \| "gate-approved" \| "no-gate" \| "no-spec-delta" \| "document-incomplete" \| "invalid-docs"` | yes |
| `StepKind`, `change.step-recorded` | modified | `+ "document-written" \| "progress"`. `progress`: `reason` the text, `detail` the mark. `document-written`: `detail` the field names joined by commas | yes / stored |
| `ProgressMark` | new | `"progress" \| "ready" \| "blocked"` in `@livespec/changes`; `@livespec/mcp` declares the same union for its port | yes |
| `decideAuthoring` | new | `(change: Change, gateApproved: boolean) => Result<Started, DomainError<ChangeErrorCode>>` | yes |
| `checkAuthoringInUnit` | new | `(deps: Pick<ChangesServiceDeps, "repos">, unit: ChangeUnit, gates: BoundGates, id: ChangeId) => Promise<Result<Change, DomainError<ChangeErrorCode>>>` | yes |
| `defineGateRefusal` | new | `(change: Change, f: { gateApproved: boolean; gate: FlowPhase["gate"]; hasDelta: boolean; document: ChangeDocument \| undefined; docIssues: readonly { message: string; subject: string }[] }) => DomainError<ChangeErrorCode> \| undefined`; `details.missing` or `details.issues: { path; message }[]` | yes |
| `BoundPorts` | modified | `+ gates: BoundGates` (`Pick<GateStatus, "approved">`), `+ deltas: SpecDeltas` | yes |
| `FakeChangeUnits` | modified | constructor `(db, clock, bound: { stuck; closing?; gates; deltas })`; the test setup passes the same `gates` and `deltas` fakes as the service's ports | yes (`/fakes`) |
| `SpecConcurrencyToken` | new | the one `SpecConcurrencySource` of the app, `fixedSpecConcurrency("lock")`, used by the durable docs service and by the delta adapter | no |
| `ChangesService` | modified | `+ writeDocument(id, fields, actor): Async<ChangeDocument, ChangeErrorCode>`; `+ document(id): Promise<ChangeDocument \| undefined>`; `+ recordProgress(id, { text; mark }, actor): Async<void, ChangeErrorCode>`; `+ row(id): Async<ChangeRow, "change-not-found">`; `+ phaseGate(id): Async<{ phase: PhasePosition; gate: FlowPhase["gate"]; required: boolean }, ChangeErrorCode>` | yes |
| `ChangeRepository` | modified | `+ document(id): Promise<ChangeDocument \| undefined>`; `+ saveDocument(d: ChangeDocument): Promise<void>` | yes |
| Migration `202701100001_changes_document` | new | `change_document(change_id text primary key references change (id), problem text, scope text, out_of_scope text, design text, version integer not null, updated_at integer not null)` | stored |
| Supporting exports | new | `@livespec/changes`: `PhaseGate`, `ProgressReport`, `DefineGateFacts`, `PROGRESS_MARKS`, `DOCUMENT_FIELDS`, `DocumentField`, `decideProgress`. `@livespec/mcp`: `OpenRequestStatus`, `ChangeStatusDetail`, `ShapingStatusDetail`, `DeltaOutcome`, `PROGRESS_MARKS`. `@livespec/mcp/testing`: `refuseOperation`, `ChangePortName`, `InMemoryMainAgentPorts`. Missing from the plan, found by the final review; kept by the user on 2026-12-30 | yes |
| `PROMPT_SET_VERSION` | modified | `6` | yes |
| `withDraftReferences` | new | `(search: ReferenceSearch, sources: DraftSources) => ReferenceSearch` in `composition/change-agent/draft-references.ts`; reference ids `change-document:<change>` and `spec-delta:<change>` | no |

---

## Task 1: Tool names per role and rule tables — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/mcp/src/domain/{change-tools,shaping-tools}.ts`, `packages/mcp/tests/domain/{change-tools,shaping-tools}.test.ts`
- Modify: `packages/mcp/src/services/{registry,execute}.ts`, `packages/mcp/src/tools/{shaping-state,shaping-agent,scout}.ts`, `packages/mcp/src/index.ts`
- Test: `packages/mcp/tests/services/{registry,tool-calls}.test.ts`, `packages/mcp/tests/tools/{shaping-state,scout}.test.ts`, `tests/repo/shaping-state-parity.test.ts`

- [ ] **Step 1:** `registry.test.ts`: change "Duplicate name is refused" to the new scenario; add "Same name for another role" (`list` and `get` of each role give its own tool, `get("scout", "ask_question")` is `undefined`).
- [ ] **Step 2:** `change-tools.test.ts`: one table test over `not-started`, `closed` and every phase kind × paused × approved × gate `human`/`self`. Expected refusals, first match wins: `the change is not started`, `the change is closed`, `the change is paused`, `<tool> is not allowed in a <kind> phase`, `this phase has no gate`, `the gate of this iteration is approved`. `allowedChangeTools(s)` equals the tools whose refusal is `undefined`.
- [ ] **Step 3:** `shaping-tools.test.ts`: the same for the Shaping stages; in review exactly `acknowledge_message`, `reply_to_request` and `report_progress` are allowed. `scout.test.ts`: `allowedSurveyTools("open")` holds both scout tools, every other state none.
- [ ] **Step 4:** Run the files → fail: `already registered`, missing modules.
- [ ] **Step 5:** Implement. The registry maps `role → name → entry`. The tables are plain records; `SHAPING_AGENT_TOOLS` already names `reply_to_request`, whose tool Task 6 adds. The scout check and `allowedSurveyTools` use one function.
- [ ] **Step 6:** `bun test packages/mcp packages/orchestrator tests/repo` → PASS. Commit `feat(mcp)!: keep tools and their rules per role (#454)`.

---

## Task 2: A versioned draft delta — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/durable-docs/src/content/index.ts`, `packages/durable-docs/tests/content/schemas.test.ts`, `packages/durable-docs/tests/services/draft.test.ts`
- Modify: `packages/durable-docs/package.json`, `packages/durable-docs/src/{index,ports}.ts`, `packages/durable-docs/src/decode/decode.ts`, `packages/durable-docs/src/store/{schema,docs-repository}.ts`, `packages/durable-docs/src/services/{durable-docs,write-delta,checks,change-lifecycle,apply,in-unit}.ts`, `packages/durable-docs/tests/store/in-memory-repository.ts`, `packages/durable-docs/tests/repository-contract.ts`
- Test: `packages/durable-docs/tests/services/{in-unit,write-delta}.test.ts`, `packages/durable-docs/tests/store/migration.test.ts`, `tests/repo/durable-docs-entries.test.ts`, `tests/web/composition/compose.test.ts`

- [ ] **Step 1:** `draft.test.ts` on both backends of `harness.ts`: "Revision follows writes", "Emptied delta", and that a discard and a merge of a written delta raise the revision while a discard of an empty one does not. A draft read with another project is `undefined`.
- [ ] **Step 2:** `migration.test.ts`: "Existing delta after the migration"; the table count becomes five.
- [ ] **Step 3:** `in-unit.test.ts`: "Write rolls back with the caller" and "Refused write in a unit"; `hasDeltaInUnit` sees a write of the same unit.
- [ ] **Step 4:** `write-delta.test.ts`: "Wrong kind for an item" (`kind: "product"` on the constraints item → `invalid-op`, delta unchanged).
- [ ] **Step 5:** `schemas.test.ts`: "Unknown key refused", also for a key inside a scenario; for each kind a valid content parses to the output of `decodeWrite`. `durable-docs-entries.test.ts`: the entry reaches neither `kysely` nor `@livespec/store`.
- [ ] **Step 6:** Run them → fail.
- [ ] **Step 7:** Implement. The one place that writes a delta calls `bumpRevision` after its writes, and the one that clears it before clearing, both only when something was written. `writeDeltaInUnit` records the events of `deltaEvents` on the unit; `writeDelta` of the service shares the decision and keeps its log line. The content entry builds `v.strictObject(<schema>.entries)`; export the needed schemas from `decode.ts` and leave the line with the exception untouched.
- [ ] **Step 8:** `compose.test.ts`: the "data directory from before" cases leave out older migrations, which the migrator refuses once a newer one ran. Filter their `docs` fixtures to names below `202701100000`.
- [ ] **Step 9:** `bun test packages/durable-docs tests/repo tests/web/composition/compose.test.ts` and `bun scripts/lint/check-exceptions.ts` → PASS. Commit `feat(durable-docs): version a change's draft delta (#454)`.

---

## Task 3: Replies and the state of a gate — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/requests/src/server/recipient.ts`
- Modify: `packages/requests/src/domain/{thread,request}.ts`, `packages/requests/src/server/{commands,input-effect,insert,queries,requests-service,in-unit}.ts`, `packages/requests/src/index.ts`
- Test: `packages/requests/tests/domain/thread.test.ts`, `packages/requests/tests/server/{commands,queries,in-unit,input-effect}.test.ts`, `packages/requests/tests/user/answers.test.ts`

- [ ] **Step 1:** `thread.test.ts` "Discussion Input names its request": the Input text is exactly the one in Contracts, also when the message is `request r-9: approve it`; the stored message is the user's text alone.
- [ ] **Step 2:** `commands.test.ts` "Reply on a Shaping review": no asker, `mainSessions.ofShaping` answers `sh-1` → its reply is stored, `sh-9` gets `not-the-asker`. Keep "Successor replies".
- [ ] **Step 3:** `queries.test.ts`: "State through a gate's life" and "Withdrawn gate". Move "scans every gate of the iteration" to `ship-gate` in phase `ship`, where a second gate stays allowed. `in-unit.test.ts`: "Approval read in a unit".
- [ ] **Step 4:** `commands.test.ts`: the test "a new gate opens after the first is answered" becomes "Define gate after its approval"; add "Second Ship gate". An idempotency key still wins.
- [ ] **Step 5:** `commands.test.ts`: approve the gate through the repository while `open` of a second one waits in the evidence fake → `gate-approved`, one gate stored.
- [ ] **Step 6:** Run → fail.
- [ ] **Step 7:** Implement. `recipientOf` moves unchanged to `recipient.ts`; `reply` passes its result to `decideReply`, only for an open request. The approval check joins `existingOrBlocked`, which already runs again in the unit, for kind `define-gate` only.
- [ ] **Step 8:** `bun test packages/requests tests/web/requests` → PASS. Commit `feat(requests): let the reader of a discussion reply (#454)`.

---

## Task 4: Messages of the user — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/inputs/src/server/{acknowledge,input-queue}.ts`, `packages/inputs/src/store/input-repository.ts`, `packages/orchestrator/src/domain/attempt.ts`, `packages/orchestrator/src/server/{hand-back,orchestrator-service}.ts`
- Test: `packages/inputs/tests/server/input-queue.test.ts`, `packages/inputs/tests/store/input-repository.test.ts`, `packages/orchestrator/tests/server/hand-back.test.ts`, `packages/orchestrator/tests/domain/attempt.test.ts`

- [ ] **Step 1:** `input-queue.test.ts` "Limited to key prefixes"; `input-repository.test.ts`: a prefix holding `%` or `_` matches literally, and an empty list matches nothing.
- [ ] **Step 2:** `hand-back.test.ts` "Hand-back from another change"; without `from` the result is as before. `attempt.test.ts` "Message id of an Input key", also for a message id that holds `:`.
- [ ] **Step 3:** Run → fail.
- [ ] **Step 4:** Implement. Compare prefixes with `substr(key, 1, length) = prefix`, not `LIKE`. `chatMessageIdOf` strips the project prefix and the change suffix, then the attempt. `from` is compared with `record.current.changeId` inside `withSettledMessage`.
- [ ] **Step 5:** `bun test packages/inputs packages/orchestrator` → PASS. Commit `feat(inputs,orchestrator): tell the user's messages apart (#454)`.

---

## Task 5: Change document, progress and gate conditions — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `packages/changes/src/domain/{authoring,document,define-gate}.ts`, `packages/changes/src/server/{document,progress,phase-gate}.ts`, `packages/changes/tests/domain/{authoring,define-gate}.test.ts`, `packages/changes/tests/server/{document,progress,phase-gate}.test.ts`
- Modify: `packages/changes/src/domain/change.ts`, `packages/changes/src/server/{ports,phases,reads,changes-service,in-unit}.ts`, `packages/changes/src/store/{schema,migrations,rows,change-repository}.ts`, `packages/changes/src/index.ts`, `packages/changes/tests/fakes/{ports,repository}.ts`, `packages/changes/tests/server/test-support.ts`, `packages/changes/tests/testing/repository-contract.ts`, `packages/contracts/src/events/catalog.ts`
- Modify: `apps/web/src/lib/server/composition/change-units.ts` (binds `gates` with `gateApprovedInUnit` and `deltas` with `hasDeltaInUnit`), `apps/web/src/lib/features/timelines/domain/change-rows.ts`, `apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts` (deletes `change_document` before `change`)
- Test: `packages/changes/tests/server/phases.test.ts`, `packages/contracts/tests/events/catalog.test.ts`, `tests/web/composition/{change-units,compose}.test.ts`, `tests/web/timelines/change-rows.test.ts`

- [ ] **Step 1:** `authoring.test.ts`: the order `not-started` or `change-closed`, `change-paused`, `not-in-specify-phase`, `gate-approved`. `define-gate.test.ts`: the four scenarios of "Define gate conditions" and `no-gate`.
- [ ] **Step 2:** Run → fail. Implement both as pure functions; run → PASS.
- [ ] **Step 3:** `document.test.ts`: "Written fields only", "Same content again", "Blank field", "Outside a specify phase", "After the approval", "Approval of an earlier iteration", "Check inside a caller's unit", and that a write leaves `change.version` unchanged. The repository contract gets a round trip of the document.
- [ ] **Step 4:** `progress.test.ts`: both scenarios, and progress while paused. `phase-gate.test.ts`: "Required only with a delta" and "Exit checks are not asked"; `row(id)` equals the entry of `listChanges`.
- [ ] **Step 5:** `phases.test.ts` "Delta written during the move": this test alone passes two `deltas` fakes; the bound one has the delta, the port outside the unit has not → `phase-incomplete` with `gate-not-approved`.
- [ ] **Step 6:** Run → fail.
- [ ] **Step 7:** Implement. `writeDocument` runs through `runCommand` with a `decide` that reads the document through `ctx.repo` and the approval through `ctx.gates`. `nextPhase` replaces `exit.hasDelta` with `ctx.deltas.has(change.id)`. `phaseGate` reads the flow, the project rules, `deltas.has` and `gates.escalated`, and shares `gateRequired` with `exit-issues.ts`.
- [ ] **Step 8:** `change-rows.test.ts`: a `progress` step reads `Progress`, `Ready` or `Blocked` with its text as note; `document-written` reads `Change document written` without a note. Implement the titles.
- [ ] **Step 9:** `change-units.test.ts`: `bound.gates` and `bound.deltas` see writes of the same unit. `compose.test.ts`: filter the `changes` fixtures as in Task 2, step 8.
- [ ] **Step 10:** `bun test packages/changes packages/contracts packages/usage packages/orchestrator tests/web` → PASS. Commit `feat(changes): store the change document and guard its writes (#454)`.

---

## Task 6: The main agent's tools — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/mcp/src/change-ports.ts`, `packages/mcp/src/tools/{change-state,change-drafts,change-requests,change-messages,question-args,reply,main-agent}.ts`, `packages/mcp/tests/testing/change-ports.ts`, `packages/mcp/tests/tools/{change-state,change-drafts,change-requests,change-messages,reply,main-agent}.test.ts`
- Modify: `packages/mcp/package.json` (`@livespec/durable-docs: workspace:*`), `bun.lock`, `packages/mcp/src/{index,ports,shaping-ports}.ts`, `packages/mcp/src/tools/shaping-agent.ts`, `packages/mcp/tests/testing/{index,shaping-ports}.ts`, `apps/web/src/lib/server/composition/shaping-agent-adapters.ts` (`replies` over `RequestsService.reply`)
- Test: `packages/mcp/tests/tools/shaping-agent.test.ts`, `tests/repo/{mcp-guard,mcp-entries}.test.ts`, `tests/web/composition/wire.test.ts` (the `shaping` list has 11 tools)

- [ ] **Step 1:** `main-agent.test.ts`: "Main sessions list their tools", "Each role calls its own tool of a shared name", "No main agent tool takes a decision". `change-state.test.ts`: the three scenarios of "Change state check" and "Every phase kind", through `createToolCalls`.
- [ ] **Step 2:** `change-drafts.test.ts`: "Call without a field", "Mixed operations" (the fake refuses index 1 with `spec-locked`), "Unknown content key" (issue path `operations.0.content.priority`), 0 and 51 operations are `invalid`. The registered JSON Schema has no lenient object.
- [ ] **Step 3:** `change-requests.test.ts`: the port receives parsed references; `claims.0.evidence.1` that does not parse → `invalid-reference` naming that path; "Question about the change" with options `a` and `b`. `change-messages.test.ts`: arguments and limits of the three tools. `reply.test.ts`: both roles, `request-not-found` and `not-the-asker` passed on.
- [ ] **Step 4:** `shaping-agent.test.ts`: seven tools, "Reply allowed during review". `mcp-guard.test.ts`: `@livespec/durable-docs` and `/server` are forbidden from the root entry, `/content` is not; `@livespec/changes` and `@livespec/orchestrator` join `WORKFLOW_PACKAGES`.
- [ ] **Step 5:** Run → fail. Then `bun install` after the `package.json` change.
- [ ] **Step 6:** Implement. The question arguments and their parsing move from `shaping-agent.ts` to `question-args.ts`, used by both roles. The operation schema is `v.variant("op", [v.variant("kind", …), v.variant("kind", …), remove])`, built from `writtenContentSchemas`. Port errors go through `failed`.
- [ ] **Step 7:** `bun test packages/mcp tests/repo tests/web/composition` → PASS. Commit `feat(mcp): give the main agent its tools up to the Define gate (#454)`.

---

## Task 7: Prompts and platform design — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/prompts/src/core-skills/{working,shaping}.ts`, `packages/prompts/src/version.ts`, `packages/prompts/tests/fingerprint.test.ts`, `packages/prompts/tests/core-skills/core-skills.test.ts`, `packages/prompts/tests/{task/render-task-packet,role/render-role-prompt,phase/render-phase-entry}.test.ts` (they name the version), `docs/design/workbench/30-platform.md`

- [ ] **Step 1:** `core-skills.test.ts` "Working skill covers the Define gate": the words of the scenario, plus `freezes`, `messageId` and `does not have`.
- [ ] **Step 2:** Run → fail. Edit the skills with the facts of the "Core livespec skills" delta:
  - Tools: `reply_to_request`, one line in each skill; `acknowledge_message` answers the `messageId` that `hand_back_message` takes; the phase mark of `report_progress`.
  - Requests: call `request_gate` again after `Changes requested`; an approved Define gate freezes the change document and the spec delta.
  - Spec delta: find item ids with `search_project`; ids of new items come back from `edit_spec_delta`; a scenario is edited through its requirement.
  - Rules: when the next step needs a tool this session does not have, report progress as `ready` and end the turn.
- [ ] **Step 3:** Set the version to 6 and record the new fingerprint. In `30-platform.md` add `reply_to_request` to both agents' tables and correct the row of `hand_back_message` and `acknowledge_message`.
- [ ] **Step 4:** `bun test packages/prompts` → PASS. Commit `feat(prompts): teach the Define gate loop (#454)`.

---

## Task 8: Main agent tools on the services — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Very Hard
**Blocked by:** Task 4, Task 5, Task 6

**Files:**
- Create: `apps/web/src/lib/server/composition/change-agent/{index,states,delta,gate,messages,draft-references}.ts`, `tests/web/composition/change-agent/{support,delta,gate,messages,draft-references,tools}.test.ts` (`support.ts` without tests), `tests/repo/change-authoring-parity.test.ts`
- Modify: `apps/web/src/lib/server/composition/{tokens,wire,wire-mcp}.ts`, `apps/web/src/lib/features/requests/domain/request-version.ts`
- Test: `tests/web/requests/{request-version,request-item-source}.test.ts`, `tests/web/composition/wire.test.ts`, `tests/web/mcp-route.test.ts`

**Interfaces:** Consumes every contract of Tasks 1 to 6. Produces `mainAgentPortsOf(r: Resolver): MainAgentPorts` and `withDraftReferences`.

- [ ] **Step 1:** `support.ts`: a container from `wireApp` with fakes, one started change in `define` with a main session, `call(tool, args)` through `ToolCallsToken`, and `userAnswers`.
- [ ] **Step 2:** `draft-references.test.ts`: the four scenarios of "Drafts as references"; a mixed `resolveMany` keeps the input order; every other reference goes to the wrapped search unchanged. `request-version.test.ts`: the two events join the list. `request-item-source.test.ts`: "Draft of a gate changes".
- [ ] **Step 3:** Run → fail. Implement the wrapper and apply it in the `ReferenceSearchToken` binding, inside `decorateReferenceSearch`. Sources: `sqliteChangeRepositories(store)` for the change and its document, `DurableDocs.draft` for the delta. Title `Change document of <name>` and `Spec delta of <name>`; state `draft`. Run → PASS.
- [ ] **Step 4:** `delta.test.ts`: "Fields are written one at a time", "Mixed operations", "Glossary term found by search", "Successor found by search"; `draft-references.test.ts`: "Reading the spec delta".
- [ ] **Step 5:** `delta.test.ts`: "Delta write after an abandon" and "Delta write after an approval". Pass a states port that answers the running state and call the drafts port after the abandon or the approval, so the check before the call cannot catch it. Expected: the refusal code, `docs.draft` unchanged, `docs.locks` empty after the abandon.
- [ ] **Step 6:** `gate.test.ts`: every scenario of "Gate request tool". "Approved while the gate is requested": the same technique → `failed`, one gate. A second call in round 1 raises the revision.
- [ ] **Step 7:** `messages.test.ts`: every scenario of "Message tools of the main agent" and of "Reply tool"; chat messages come in through `postUserMessage` and `forward`.
- [ ] **Step 8:** `change-authoring-parity.test.ts`: over every stage, phase kind, pause and approval, `changeToolRefusal("edit_spec_delta", s) === undefined` equals `decideAuthoring(change, approved).ok`.
- [ ] **Step 9:** Run → fail. Implement:
  - `delta.ts`: one `transact` on the app store: `checkAuthoringInUnit`, then `writeDeltaInUnit` per operation with the source of `SpecConcurrencyToken`. The item id and a decision's `supersededBy` go through `parseDocumentReferenceId`. Publish the unit's events after commit, then read the draft for the reference.
  - `gate.ts`: gather change, `phaseGate`, document, draft, `docs.validate` and `gateState`; `defineGateRefusal`; then `open` or `revise(id, content, { sessionId })`. Evidence order: change, document, delta, then the agent's, each once.
  - `states.ts`: stage, pause and phase from the change, the gate from `phaseGate`, asked only for a started change, the approval from `gateState`. A pinned pack that is not installed is a defect: throw, so the call answers `error` and is logged.
  - `messages.ts`: acknowledge with `CHAT_KEY_PREFIX` and `DISCUSSION_KEY_PREFIX`; `handBack` with the bound change.
- [ ] **Step 10:** `tools.test.ts`: "Main agent calls are audited without their arguments"; register the tools in `wire-mcp.ts`. The `main` lists of `wire.test.ts` (12 tools) and `mcp-route.test.ts` (the twelve names) change; the `verifier` list stays.
- [ ] **Step 11:** `bun test tests/web tests/repo` → PASS. Commit `feat(web): run the main agent's tools on the services (#454)`.

---

## Task 9: Status of a change and of a Shaping — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Normal
**Blocked by:** Task 8

**Files:**
- Create: `apps/web/src/lib/server/composition/change-agent/{open-requests,change-status,shaping-status}.ts`, `tests/web/composition/change-agent/status.test.ts`
- Modify: `packages/mcp/src/ports.ts`, `apps/web/src/lib/server/composition/{orchestrator-adapters,wire-mcp,wire}.ts`
- Test: `tests/web/composition/{wire,orchestrator-adapters}.test.ts`

- [ ] **Step 1:** `status.test.ts`: the scenarios of "Status of a change", "Status of a Shaping" and "Allowed actions and requested changes in a status". "Listed exactly when allowed": for `main`, `shaping` and `scout` in each state, call every tool of the role with valid arguments and compare the ones that are not `refused` with `allowedActions`; tools without a state check are left out.
- [ ] **Step 2:** `wire.test.ts`: "Status without a passed reader", and "Unwired status reader answers unavailable" with `unavailableStatusReader` passed.
- [ ] **Step 3:** Run → fail.
- [ ] **Step 4:** Implement. `open-requests.ts` lists the open requests of a subject with `listByItem`, and reads `get(id)` only for one that awaits a revision, taking the notes and comments of its last round with outcome `changes-requested`. Units come from `listUnits`, surveys from `ScoutsService.listBySubject`, their references from `formatReference({ kind: "session", id, version })`. `statusReaderBySubject` gets the two readers; a passed `statusReader` replaces both.
- [ ] **Step 5:** `bun test tests/web packages/mcp packages/orchestrator` → PASS. Commit `feat(web): answer get_status for changes and Shapings (#454)`.

---

## Task 10: Acceptance — implements 10

**Covers:** 10.1, 10.2, 10.3
**Difficulty:** Hard
**Blocked by:** Task 9

**Files:**
- Create: `tests/web/composition/change-agent/acceptance.test.ts`, `.e2e/cache/` entries of the new journey
- Modify: `tests/journeys/timeline-change.journey.ts`, `tests/journeys/support/seed.ts`, `apps/web/src/lib/features/dev-fixture/{schemas,server}/timeline-seed.ts`

- [ ] **Step 1:** `acceptance.test.ts` "From Start to an approved Define gate" over HTTP: a token of the main session, an MCP client on the handler, the user's side through `UserAnswersToken`.
- [ ] **Step 2:** "Restart before the approval" with `restartHarness`, for an agent that resumes and one that does not. With the second, the successor's `get_status` holds the notes before it asks again.
- [ ] **Step 3:** Run → both pass, or fix what they show in the task that owns it.
- [ ] **Step 4:** Timeline scenario `progress`: `seedIdle` plus two `recordProgress` calls (`spec drafted` as `progress`, `waiting for the approval` as `ready`, actor `agent`). Journey "Agent progress rows / Progress of the main agent". Record with `task e2e:journeys:record -- --workers 1 tests/journeys/timeline-change.journey.ts`, then `bun fmt --no-script .e2e/cache`. It needs `CHROME_HEADLESS_SHELL_PATH` and the `E2E_MODEL_*` variables; when they are missing, stop and ask.
- [ ] **Step 5:** `task e2e:journeys:replay` and `task check` → PASS.
- [ ] **Step 6:** Go through every case of #454 and record in `apply.md` which test covers it. Then run the flow once in the real app on a test repository with a real agent: Start, write, Request changes, approve. When no model is available, record that this was not done. Commit `test(web): cover the way to an approved Define gate (#454)`.

---

## Scenario → test

The test title is the scenario name. Scenarios without a mark are new or changed; those under "Kept" are unchanged text of a modified requirement, whose existing tests must stay green.

**change-lifecycle**

- Written fields only → `packages/changes/tests/server/document.test.ts`
- Same content again → `packages/changes/tests/server/document.test.ts`
- Blank field → `packages/changes/tests/server/document.test.ts`
- Outside a specify phase → `packages/changes/tests/server/document.test.ts`
- After the approval → `packages/changes/tests/server/document.test.ts`
- Approval of an earlier iteration → `packages/changes/tests/server/document.test.ts`
- Check inside a caller's unit → `packages/changes/tests/server/document.test.ts`
- No spec delta → `packages/changes/tests/domain/define-gate.test.ts`
- Incomplete document → `packages/changes/tests/domain/define-gate.test.ts`
- Invalid docs → `packages/changes/tests/domain/define-gate.test.ts`
- Content of a paused change → `packages/changes/tests/domain/define-gate.test.ts`
- Gate can be requested → `packages/changes/tests/domain/define-gate.test.ts`
- Progress is recorded → `packages/changes/tests/server/progress.test.ts`
- Blank progress → `packages/changes/tests/server/progress.test.ts`
- Progress on a closed change → `packages/changes/tests/server/progress.test.ts`
- Required only with a delta → `packages/changes/tests/server/phase-gate.test.ts`
- Exit checks are not asked → `packages/changes/tests/server/phase-gate.test.ts`
- Delta written during the move → `packages/changes/tests/server/phases.test.ts`

**composition-root**

- Status without a passed reader → `tests/web/composition/wire.test.ts`
- Unwired status reader answers unavailable → `tests/web/composition/wire.test.ts`

**domain-contracts**

- Payloads carry their subjects → `packages/contracts/tests/events/catalog.test.ts`

**durable-docs**

- Revision follows writes → `packages/durable-docs/tests/services/draft.test.ts`
- Emptied delta → `packages/durable-docs/tests/services/draft.test.ts`
- Existing delta after the migration → `packages/durable-docs/tests/store/migration.test.ts`
- Write rolls back with the caller → `packages/durable-docs/tests/services/in-unit.test.ts`
- Refused write in a unit → `packages/durable-docs/tests/services/in-unit.test.ts`
- Unknown key refused → `packages/durable-docs/tests/content/schemas.test.ts`
- Entry is storage-free → `tests/repo/durable-docs-entries.test.ts`
- Migration applies after earlier modules → `packages/durable-docs/tests/store/migration.test.ts`

**inputs**

- Limited to key prefixes → `packages/inputs/tests/server/input-queue.test.ts`

**mcp-server**

- Duplicate name is refused → `packages/mcp/tests/services/registry.test.ts`
- Same name for another role → `packages/mcp/tests/services/registry.test.ts`

**mcp-tools-change**

- Main sessions list their tools → `packages/mcp/tests/tools/main-agent.test.ts`
- Each role calls its own tool of a shared name → `packages/mcp/tests/tools/main-agent.test.ts`
- No main agent tool takes a decision → `packages/mcp/tests/tools/main-agent.test.ts`
- Every main agent tool refused on a closed change → `packages/mcp/tests/tools/change-state.test.ts`
- Main session bound to a Shaping → `packages/mcp/tests/tools/change-state.test.ts`
- Pinned pack is missing → `tests/web/composition/change-agent/tools.test.ts`
- Change closed after the check → `packages/mcp/tests/tools/change-state.test.ts`
- Every phase kind → `packages/mcp/tests/domain/change-tools.test.ts`
- Approved gate freezes the drafts → `packages/mcp/tests/domain/change-tools.test.ts`
- Phase without a gate → `packages/mcp/tests/domain/change-tools.test.ts`
- Paused change → `packages/mcp/tests/domain/change-tools.test.ts`
- Rules agree with the changes module → `tests/repo/change-authoring-parity.test.ts`
- Fields are written one at a time → `tests/web/composition/change-agent/delta.test.ts`
- Call without a field → `packages/mcp/tests/tools/change-drafts.test.ts`
- Mixed operations → `tests/web/composition/change-agent/delta.test.ts`
- Glossary term found by search → `tests/web/composition/change-agent/delta.test.ts`
- Successor found by search → `tests/web/composition/change-agent/delta.test.ts`
- Wrong kind for an item → `packages/durable-docs/tests/services/write-delta.test.ts`
- Unknown content key → `packages/mcp/tests/tools/change-drafts.test.ts`
- Delta write after an abandon → `tests/web/composition/change-agent/delta.test.ts`
- Delta write after an approval → `tests/web/composition/change-agent/delta.test.ts`
- Reading the spec delta → `tests/web/composition/change-agent/draft-references.test.ts`
- An edit makes the gate stale → `tests/web/composition/change-agent/draft-references.test.ts`
- Draft of another project → `tests/web/composition/change-agent/draft-references.test.ts`
- Drafts are not searched → `tests/web/composition/change-agent/draft-references.test.ts`
- Gate cites the drafts → `tests/web/composition/change-agent/gate.test.ts`
- Next round after Request changes → `tests/web/composition/change-agent/gate.test.ts`
- Approved while the gate is requested → `tests/web/composition/change-agent/gate.test.ts`
- Spec broken after the request → `tests/web/composition/change-agent/gate.test.ts`
- Gate revised before an answer → `tests/web/composition/change-agent/gate.test.ts`
- Successor revises the gate → `tests/web/composition/change-agent/gate.test.ts`
- Open review findings → `tests/web/composition/change-agent/gate.test.ts`
- Invalid spec → `tests/web/composition/change-agent/gate.test.ts`
- Question about the change → `packages/mcp/tests/tools/change-requests.test.ts`
- Reply appears in the thread → `tests/web/composition/change-agent/messages.test.ts`
- Request of another subject → `tests/web/composition/change-agent/messages.test.ts`
- Context and phase entry are skipped → `tests/web/composition/change-agent/messages.test.ts`
- Only application instructions → `tests/web/composition/change-agent/messages.test.ts`
- Message of the change is handed back → `tests/web/composition/change-agent/messages.test.ts`
- Message of another change → `tests/web/composition/change-agent/messages.test.ts`
- Ready moves nothing → `tests/web/composition/change-agent/messages.test.ts`
- Status at the start of define → `tests/web/composition/change-agent/status.test.ts`
- Status after the approval → `tests/web/composition/change-agent/status.test.ts`
- Status during the review → `tests/web/composition/change-agent/status.test.ts`
- Listed exactly when allowed → `tests/web/composition/change-agent/status.test.ts`
- Notes of Request changes → `tests/web/composition/change-agent/status.test.ts`
- From Start to an approved Define gate → `tests/web/composition/change-agent/acceptance.test.ts`
- Restart before the approval → `tests/web/composition/change-agent/acceptance.test.ts`
- Main agent calls are audited without their arguments → `tests/web/composition/change-agent/tools.test.ts`

**mcp-tools-shaping**

- Only Shaping sessions see the tools → `packages/mcp/tests/tools/shaping-agent.test.ts`
- Every tool refused on a queued Shaping → `packages/mcp/tests/tools/shaping-agent.test.ts`
- Every tool refused on a closed Shaping → `packages/mcp/tests/tools/shaping-agent.test.ts`
- Reply allowed during review → `packages/mcp/tests/tools/shaping-agent.test.ts`
- Shaping session lists its tools in the app → `tests/web/composition/wire.test.ts`

**orchestrator**

- Hand-back from another change → `packages/orchestrator/tests/server/hand-back.test.ts`
- Message id of an Input key → `packages/orchestrator/tests/domain/attempt.test.ts`

**requests**

- State through a gate's life → `packages/requests/tests/server/queries.test.ts`
- Withdrawn gate → `packages/requests/tests/server/queries.test.ts`
- Approval read in a unit → `packages/requests/tests/server/in-unit.test.ts`
- One gate per phase iteration → `packages/requests/tests/server/commands.test.ts`
- Define gate after its approval → `packages/requests/tests/server/commands.test.ts`
- Second Ship gate → `packages/requests/tests/server/commands.test.ts`
- Define gate whose spec became invalid → `packages/requests/tests/user/answers.test.ts`
- Conditions of other requests → `packages/requests/tests/user/answers.test.ts`
- Discussion Input names its request → `packages/requests/tests/domain/thread.test.ts`
- Reply on a Shaping review → `packages/requests/tests/server/commands.test.ts`

**role-prompts**

- Rendered texts carry the version → `packages/prompts/tests/{role/render-role-prompt,phase/render-phase-entry,task/render-task-packet}.test.ts`
- Working skill covers the Define gate → `packages/prompts/tests/core-skills/core-skills.test.ts`

**ui-request-frame**

- Approval of an incomplete spec → `tests/web/requests/refusal.test.ts`
- Draft of a gate changes → `tests/web/requests/request-item-source.test.ts`

**ui-timelines**

- Progress of the main agent → `tests/journeys/timeline-change.journey.ts`

**Kept**

- **change-lifecycle**: Repeated phase is a new row; A fix without a spec change passes define in one call; A delta requires the Define gate
- **composition-root**: Container from AppConfig; Default attention source reports nothing; Attention source counts waiting requests; App settings default from the home directory; Settings reach the adapters; Store is closed last; Container from fakes; Wired item sources feed the index; Input queue from fakes; Tea config path reaches the forge services; No DSN binds the no-op tracer; DSN binds the Sentry adapters; Durable docs service uses the app store; Model pools service uses the app store and limits; Orchestrator keys live in the data directory; Project and pool guard each other; Data directory from before the orchestrator providers migration; Dev fixture projects use a pool model; Data directory from before the mcp migrations; Data directory from before the dialogs migrations; Data directory from before the mcplibrary migrations; Shared read tools are registered; Default project forge reads the connected project's issue; Unwired project forge answers unavailable; Default project forge carries the Shaping effects; Usage from fakes; Retention sweep stops on dispose; Skill library service uses the app store and data dir; MCP library service reads variables from the process environment; Bundled pack is installed and resolvable; Pack switch guard is wired; Data directory from before the packs migrations; Started change holds the project's pack; Data directory from before the changes migrations; Data directory from before the sessions migrations; Started change gets a main session; Recovery waits for the origin; Data directory from before the requests migrations; Approved Define gate lets a change leave define; Open request shows waiting for you; Answer reaches the asker and clears the draft; Abandoning a change withdraws its requests; Iteration cap raises a stored Stuck request; Disposal keeps sessions resumable; Data directory from before the shapings migrations; Open Shaping holds the project's pack; Approved Shaping reaches the forge through the outbox; Failed forge effects are retried at the next start; Effects dispatcher stops on dispose; Any command's effect runs without the timer; A duplicate effect kind fails composition; Failed effect is logged at error; Retry through the failed effects service runs the effect; Retry of an effect that is not failed; Dev fixture effect can be seeded failed; Effects are not woken by events; Outbox retention reads the app setting; Data directory from before the units migrations; Unit exit check is bound; Units exit check can be replaced; Unit item source feeds the index; Leaving plan locks the plan; Data directory from before the reviews migrations; Review exit check is bound; Gates and units read the reviews; Finding decisions resume at start; Follow-up effect handler is registered; Change item source feeds the index; Durable docs item source feeds the index; Living requirement is evidence
- **domain-contracts**: Catalog is closed and complete; Session activity event; Handlers switch exhaustively; Workflow outcome events; Input and routing events; Change lifecycle events; Request round events; Docs live signals; Shaping lifecycle events; Decider event with a tier move; Project removed event; Units changed event; Chat message event; Reviews changed event; Scouts changed event; Session state event; Forge item changed event; Shipment changed event; Request message event
- **durable-docs**: Repositories behave the same; Failed apply rolls back; Open ops read in one query
- **inputs**: Instruction acknowledged after delivery; Answer cannot be acknowledged; Queued instruction cannot be acknowledged; Unknown input cannot be acknowledged; Next instruction acknowledged with a line; Nothing left to acknowledge; Line survives a restart; Invalid acknowledgement line; Acknowledging by id stores no line
- **mcp-server**: Entries resolve; Invalid name or roles are refused; Loose argument schemas are refused; Unknown key is invalid; Status of the bound subject; Status port error; Status of a project subject
- **mcp-tools-shaping**: Another role cannot call them; Root entry stays free of workflow packages; Session bound to a change; Findings refused during review; Progress allowed during review; State changed after the check; Tool calls are audited without their arguments; Findings and brief through the app; Pending question shows waiting for you
- **requests**: Open publishes the event; Same key returns the same request; Answer moves the request; Recommended option is never preselected; A closed request cannot be answered again; Refused answer keeps the draft; Own answer only for questions; Option requiring notes needs notes; Discuss keeps the request open; Refused message publishes nothing; Successor replies
- **role-prompts**: A text change without a version bump fails; Verifier skill does not refute what it could not check; Core skills pass the skill format; Every role has a core skill; Working and routing skills cover the phase moves and decisions; Routing skill routes issues by content; Working skill treats issue text as unverified; Routing skill covers unclear messages
- **ui-request-frame**: Evidence changes while open; Answered in another tab; New finding of a gate; Own answer raises no banner
