# Orchestrator Context Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Every wake of the orchestrator starts from a context built from records, bounded by the model's window, and an unclear message becomes a question the user settles with a button or a typed answer.

**Architecture:** Pure rules in `domain/` decide what fits and when a question is open. The service reads facts and owns the one settlement path. The pi-durable runtime writes one head entry per idle wake, shortens inputs and tool results, and answers compaction from the same facts. The chat shows questions through the existing list read.

**Tech Stack:** Bun, TypeScript, Kysely over SQLite, pi-durable 1.8.0, SvelteKit 3, `bun:test`, e2e Army.

## Global Constraints

- Bun only, exact versions, no new dependency.
- `src/domain/` imports only `@livespec/contracts`, `@livespec/references` and relative paths, and reads no clock.
- Only `src/runtime/` imports `@earendil-works/*`.
- Production code has JSDoc only, no other comment. No test code under `src/`.
- Logs carry ids, counts and codes only, never message text.
- The chat list read runs at most four store queries.
- A share is `Math.floor(window * percent / 100)` tokens; a window of 0 counts as 32 000.
- Stored messages, forwarded texts and Shaping sources are never shortened.
- New tests that need more than the default timeout get an entry in `tests/repo/timeout-baseline.json`.

## Review Focus

- **A store that fails in the middle of a pick:** the next pick or redirect of the message first completes the first one (Task 4).
- **Question about a message that no longer resolves**, for example a Shaping declined since: the button still shows a title, and the pick is refused with its reason (Tasks 4 and 9).
- **Text with emoji at the cut:** `shorten` never splits a surrogate pair (Task 3).
- **Text that contains `</data>`** in a chat message or change title: it cannot close the data block (Task 7).
- **First wake after the upgrade** on a transcript without a wake-context entry: old notices already answered are not carried (Task 7).

---

## Contracts

Paths are in `packages/orchestrator/src` unless another package is named. Nothing here is `public` outside the workspace.

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ClosedChange` (`@livespec/changes`) | new | `Readonly<{ id: ChangeId; name: string; outcome: "merged" \| "abandoned"; closedAt: Date }>` | no |
| `ChangeRepository.closedSince` | new | `(projectId: ProjectId, since: Date): Promise<readonly ClosedChange[]>`; `closedAt >= since`, order `closedAt` desc then `id` asc | no |
| `ChangesService.listClosedSince` | new | same shape; span `changes.listClosedSince` | no |
| `PROMPT_SET_VERSION` (`@livespec/prompts`) | modified | `5` | no |
| `ModelLimits` (`domain/context-budget.ts`) | new | `Readonly<{ contextWindow: number; maxTokens: number }>` | no |
| `SHARES` | new | `{ questions: 5, conversation: 10, status: 10, notices: 5, input: 10, toolResult: 10, toolRound: 15, summary: 20, summaryUnrouted: 10 }` (percent) | no |
| `shareOf` | new | `(limits: ModelLimits, part: keyof typeof SHARES): number` | no |
| `estimateTokens` | new | `(text: string): number` = `ceil(ascii / 3.5 + other)`, counted in UTF-16 units | no |
| `shorten` | new | `(text: string, maxTokens: number): string`; unchanged when it fits, else start (two thirds), `\n[… <n> characters left out …]\n`, end (one third) | no |
| `densityOf` | new | `(parts: readonly string[]): number`; highest `estimateTokens(part) / ceil(part.length / 3.5)`, at least 1 | no |
| `compactionFor` | new | `(limits: ModelLimits, density: number): { reserveTokens: number; keepRecentTokens: number; backgroundTokens: number }` (design D5) | no |
| `ConversationLine` (`domain/recent-conversation.ts`) | new | `Readonly<{ message: ChatMessage; routing?: Routing }>`; `routing` is the current one. The type is declared structurally, because the domain does not import `@livespec/inputs` | no |
| `recentConversation` | new | `(newestFirst: readonly ConversationLine[], maxTokens: number, cost: (l: ConversationLine) => number): Readonly<{ lines: readonly ConversationLine[]; shortenNewest: boolean }>`; lines oldest first, `RECENT_TURNS = 20` | no |
| `StatusItem`, `StatusSnapshot` (`domain/status-snapshot.ts`) | new | `StatusItem = Readonly<{ kind: "request" \| "change" \| "shaping"; id: string; title: string; status: string; issues?: readonly number[]; openedAt: Date }>`; `StatusSnapshot = Readonly<{ project: string; open: readonly StatusItem[]; closed: readonly ClosedItem[] }>`; `ClosedItem = Readonly<{ id: string; name: string; outcome: string; closedAt: Date }>` | no |
| `fitStatus` | new | `(s: StatusSnapshot, maxTokens: number): Readonly<{ lines: readonly string[]; missingOpen: number; missingClosed: number }>`; `lines` include the line on missing items | no |
| `RedirectTarget` (`domain/clarification.ts`) | modified | same shape, moved from `server/redirect.ts`; the package root still exports it | no |
| `ChatQuestion` | new | `Readonly<{ messageId: string; attempt: number; choices: readonly RedirectTarget[]; withdrawn?: true; settled?: Readonly<{ target: RedirectTarget; by: "user" \| "orchestrator"; done: boolean }> }>` | no |
| `sameTarget`, `isOpen`, `chosenIndex` | new | `sameTarget(a, b: RedirectTarget): boolean`; `isOpen(q: ChatQuestion, record: { redirects: readonly unknown[]; current: { decision: string } } \| undefined): boolean`; `chosenIndex(q: ChatQuestion): number \| undefined` | no |
| `ChatMessage` | modified | adds `question?: ChatQuestion` (orchestrator; `withdrawn` when the message asked about is marked handed back at `attempt`) and `clarifiedAttempt?: number` (user; absent when marked handed back at it) | no |
| `OrchestratorErrorCode` | modified | adds `"question-not-found" \| "question-closed"` | no |
| Migration `202701080000_orchestrator_clarifications` | new | table `orchestrator_clarifications (project_id text, message_id text, attempt integer, question_id text, choices text, settled_target text, settled_by text, settled_done integer not null default 0, primary key (project_id, message_id, attempt), unique (project_id, question_id))`, all but `settled_target` and `settled_by` not null; column `clarified_attempt integer` on `orchestrator_chat_messages`; partial index `orchestrator_clarifications_unsettled (project_id) where settled_done = 0` | no |
| `ChatStore.insertQuestion` | new | `(m: NewChatMessage, q: Pick<ChatQuestion, "messageId" \| "attempt" \| "choices">): Promise<{ message: ChatMessage; added: boolean }>`; one transaction; sets `clarified_attempt` of the asked message | no |
| `ChatStore.questionAbout` | new | `(p: ProjectId, messageId: string, attempt: number): Promise<ChatMessage \| undefined>` | no |
| `ChatStore.unsettledQuestions` | new | `(p: ProjectId): Promise<readonly ChatMessage[]>`; `settled_done = 0` and not behind the message's `routed_attempt`, newest first. The marker never leads the routing log, so a question behind it can never open again; without this the read of every wake would grow (changed during Task 6) | no |
| `ChatStore.claimQuestion` | new | `(p, messageId, attempt, target: RedirectTarget, by): Promise<boolean>`; conditional update; true when it was unclaimed | no |
| `ChatStore.releaseQuestion`, `finishQuestions` | new | `releaseQuestion(p, messageId, attempt): Promise<void>` clears a claim that is not done; `finishQuestions(p, items: readonly { messageId: string; attempt: number }[]): Promise<void>` sets `settled_done` | no |
| `ChatStore.many`, `handedBackReason` | new | `many(p, ids: readonly string[]): Promise<readonly ChatMessage[]>`; `handedBackReason(p, id, attempt): Promise<string \| undefined>` | no |
| `chatInputKey` (`domain/attempt.ts`) | modified (during Task 4) | `(projectId, messageId, attempt, changeId): string` = `chat:<p>:<m>:<attempt>:<changeId>`; `chatRequestId` keeps its shape and becomes its own function. Reason: a pick of a change that closed after its Input was stored reopened the question, and the next change was then taken for a replay and got no Input | no |
| key of a redirect to a new Shaping | modified (during Task 4) | `redirect:<p>:<m>:<attempt>:<first 16 hex of SHA-256(title)>`; same reason as `chatInputKey` | no |
| `ChatStore.claimedQuestions` | new (during Task 4) | `(): Promise<readonly { projectId: ProjectId; messageId: string; questionId: string }[]>`; `settled_done = 0` with a claim, for the start; ids only, so one unreadable row does not stop the start | no |
| `MessageLock` (`server/message-lock.ts`) | new | `type MessageLock = <T>(p: ProjectId, messageId: string, fn: () => Promise<T>) => Promise<T>`; `createMessageLock(): MessageLock` over `serialByKey`, which moves from `runtime/serial.ts` to `server/serial.ts` | no |
| `OrchestratorDeps` | modified | adds `messageLock: MessageLock` | no |
| `OrchestratorService` | modified | adds `askClarification(p, input: AskInput): Async<ChatMessage, ServiceErrorCode>`, `answerQuestion(p, questionId: string, choice: number): Async<RoutingRecord, ServiceErrorCode>`, `statusSnapshot(p): Promise<StatusSnapshot \| undefined>`, `conversationFacts(p): Promise<ConversationFacts>` | no |
| `AskInput` | new | `Readonly<{ messageId: string; question: string; choices: readonly RedirectTarget[]; issues?: readonly number[] }>` | no |
| `ConversationFacts` | new | `Readonly<{ questions: readonly Readonly<{ question: ChatMessage; asked: ChatMessage }>[]; lines: readonly ConversationLine[] }>`; both newest first | no |
| `ChatEntry` | modified | adds `waiting?: true` and `question?: Readonly<{ messageId: string; choices: readonly RedirectTarget[]; open: boolean; chosen?: number }>` | no |
| tool `ask_clarification` | new | `{ messageId; question; choices: { decision: "attach" \| "shape" \| "reply"; target?: string; title?: string }[]; issues?: number[] }`; returns `{ questionId, choices }` | no |
| tool `route_message` | modified | adds `answeredBy?: string` (1 to 100 characters) | no |
| `OpenUnit`, `WaitingRequest` (`server/ports.ts`) | modified | add `openedAt: Date` | no |
| `ChangesPort.listClosedSince` | new | as `ChangesService.listClosedSince` | no |
| entry `livespec.wake-context` | new | `head: "self"`, one user message, `data: { shown: NoticeFacts[]; left: NoticeFacts[] }` | no |
| notice line | new | `noticeText(type, ids)` followed by ` [<eventId>]`, in the context and in a summary | no |
| `withRouting` (`chat/domain/redirect.ts`) | modified | also clears `waiting` of the message and closes the question about it on the page | no |
| `answerQuestion` (`chat.remote.ts`) | new | `command({ projectId, questionId, choice: integer 0..3 })` → the current `RoutingView` | no |
| `ChatEntryView` (`apps/web`) | modified | adds `waiting?: true` and `question?: { messageId; choices: readonly RedirectChoice[]; open: boolean; chosen?: number }` | no |
| `seedChatSchema` | modified | message gains `question?: { about: number; choices: { decision; change?; shaping?; title? }[] }` (`about` is the 1-based index of an earlier message); change gains `mergeAfter?: boolean` | no |

---

## Task 1: Recently closed changes read — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/changes/src/server/ports.ts`, `src/store/change-repository.ts`, `src/server/reads.ts`, `src/server/changes-service.ts`, `src/index.ts`
- Modify: `packages/changes/tests/fakes/repository.ts`, `tests/testing/repository-contract.ts`
- Test: `packages/changes/tests/server/reads.test.ts`

**Interfaces:**
- Produces: `ClosedChange`, `closedSince`, `listClosedSince`

- [ ] **Step 1:** Contract case `closedSince returns closed changes from the time on, last closed first`: closed at 10, 20 and 30, one open; `closedSince(P1, new Date(20))` → names of 30 then 20, outcomes `abandoned` and `merged`; another project → `[]`.
- [ ] **Step 2:** `reads.test.ts`: `Only changes closed in the period` and `Older closed changes add no query` with the spec's values, using the query counter of the open-read tests.
- [ ] **Step 3:** Run `bun test packages/changes`. Expected: the new cases fail, method missing.
- [ ] **Step 4:** Implement. Filter with `json_extract(change.state, '$.closedAt') >= ?`; select only `id`, `name` and `state`, parsed with `parseState`, so dependencies are not read.
- [ ] **Step 5:** Run `bun test packages/changes && task lint:types`. Expected: pass.
- [ ] **Step 6:** Commit `feat(changes): read the changes closed since a time`.

---

## Task 2: Prompt texts — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/prompts/src/role/protocol.ts`, `src/role/roles.ts`, `src/core-skills/routing.ts`, `src/version.ts`
- Modify: `docs/design/workbench/30-platform.md`
- Test: `packages/prompts/tests/core-skills/core-skills.test.ts`, `tests/role/render-role-prompt.test.ts`, `tests/fingerprint.test.ts`

- [ ] **Step 1:** Tests: `Supplied status counts as the call` (the protocol contains `get_status` and `project-status`); `Routing skill covers unclear messages` (the skill contains `ask_clarification`, `answeredBy`, `project-status`, `characters left out`).
- [ ] **Step 2:** Run `bun test packages/prompts`. Expected: both fail.
- [ ] **Step 3:** Protocol line, exact copy: ``- Call `get_status` at the start of every turn and after every Input, and act only on the actions it lists. A `project-status` data block given before an input counts as that call for the first input after it.``
- [ ] **Step 4:** Routing skill:
  - Tools: ``- `ask_clarification`: ask the user where one message goes, with 2 to 4 choices as buttons.``
  - New section `## Unclear messages` with these rules: ask one question when no decision fits with confidence, instead of guessing; each choice is a decision with its target; never choose for the user; when a later message answers an open question, call `route_message` for the original message with `answeredBy` and quote the answer, then route the answering message `reply`.
  - New section `## Shortened texts`: `[… n characters left out …]` marks a cut; the status names the tool that reads the rest; a user message is forwarded in full whatever you see of it.
  - Replace "When unsure between `reply` and `shape`, reply and let the chat's small actions … offer the other path." with "When unsure, ask with `ask_clarification`."
  - Add `ask_clarification` to "You reach the user only with …" here, and to "these are your channels" in the orchestrator section of `roles.ts`.
- [ ] **Step 5:** Set the version to 5 and record the fingerprint the failing test prints.
- [ ] **Step 6:** Add the tool row to `30-platform.md`, section *Orchestrator*.
- [ ] **Step 7:** Run `bun test packages/prompts`. Expected: pass. Commit `feat(prompts): ask about unclear messages`.

---

## Task 3: Pure rules — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/orchestrator/src/domain/context-budget.ts`, `recent-conversation.ts`, `status-snapshot.ts`, `clarification.ts`
- Modify: `packages/orchestrator/src/server/redirect.ts` (import the moved type), `src/index.ts`
- Test: `packages/orchestrator/tests/domain/` with one test file per new module

**Interfaces:**
- Produces: every `domain/` entry of Contracts

- [ ] **Step 1:** `context-budget.test.ts`:
  - `Thresholds follow the model`: `{32000, 4000}` → `{ reserveTokens: 5600, keepRecentTokens: 8000, backgroundTokens: 10400 }`; `{1000000, 64000}` → `{ 114000, 250000, 386000 }`.
  - `Maximum output as large as the window`: `{131072, 131072}` → reserve 52428, keep 15 % (`toBeCloseTo` within 2 tokens).
  - `Model without a window`: `{0, 4000}` equals `{32000, 4000}`.
  - Those cases use density 1. `compactionFor({32000, 4000}, 3.5)` → reserve 5600 + 5714 = 11314 and keep floor(min(8000, 20686 − 14400) / 3.5) = 1796.
  - `densityOf(["a".repeat(35), "你".repeat(35)])` = 3.5; `densityOf([])` = 1.
  - `estimateTokens("a".repeat(35))` = 10, `estimateTokens("你".repeat(10))` = 10.
  - `shorten`: a text that fits is returned as is; a cut one is at most `maxTokens`, starts and ends like the source and names the exact number left out; a cut inside `"😀".repeat(5000)` leaves no lone surrogate (`isWellFormed()`).
- [ ] **Step 2:** `recent-conversation.test.ts`: `Newest turns are kept`, `Older messages are left out whole`, `Newest message alone is too large`, with a `cost` of 1 per message where size does not matter. Orchestrator messages before the oldest kept user message stay when they fit (changed during Task 3: the spec leaves out only what does not fit).
- [ ] **Step 3:** `status-snapshot.test.ts`: `Snapshot over its limit` with 200 open and 50 closed items; an exact fit reports nothing missing; order of `open` in the lines is oldest first.
- [ ] **Step 4:** `clarification.test.ts`: `sameTarget` per decision (a titled and a targeted `shape` differ); `isOpen` is true only when the record's attempt equals `attempt`, the decision is `reply` and the question is not `withdrawn`; `chosenIndex` is undefined for a target outside the choices.
- [ ] **Step 5:** Run `bun test packages/orchestrator/tests/domain`. Expected: fail, modules missing.
- [ ] **Step 6:** Implement. `isOpen` uses `routingAttempt` from `domain/attempt.ts`.
- [ ] **Step 7:** Run the same command and `bun test tests/repo/orchestrator-guard.test.ts`. Expected: pass. Commit `feat(orchestrator): rules for context size and questions`.

---

## Task 4: Questions in the store and their settlement — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Very Hard
**Blocked by:** Task 3

**Files:**
- Create: `packages/orchestrator/src/server/message-lock.ts`, `claim.ts`, `ask-question.ts`, `complete-claim.ts`, `answer-question.ts`
- Move: `src/runtime/serial.ts` → `src/server/serial.ts`
- Modify: `src/store/migrations.ts`, `src/store/schema.ts`, `src/store/rows.ts`, `src/store/chat-repository.ts`, `src/ports.ts`, `src/domain/message.ts`, `src/domain/errors.ts`, `src/server/deps.ts`, `src/server/redirect.ts`, `src/server/post.ts`, `src/server/fallback.ts`, `src/server/tools/route-message.ts`, `src/server/orchestrator-service.ts`, `src/server/index.ts`, `src/index.ts`, `src/runtime/wake.ts`, `src/runtime/conversations.ts`
- Modify: `apps/web/src/lib/server/composition/wire-orchestrator.ts` (`messageLock`)
- Modify: `apps/web/src/lib/features/dev-fixture/server/fixture-reset.ts` (clear the new table), `tests/web/dev-fixture/fixture-modes.test.ts`
- Modify: `packages/orchestrator/tests/testing/memory-repository.ts`, `repository-contract.ts`, `testbed.ts`
- Test: `tests/store/migrations.test.ts`, new `tests/server/clarification.test.ts`, `tests/server/redirect.test.ts`

**Interfaces:**
- Consumes: `domain/clarification.ts`
- Produces: the `ChatStore` question methods, `MessageLock`, `askClarification`, `answerQuestion`, `settleQuestion(deps, question, target, by, route)` in `claim.ts`, which claims, runs `route`, then finishes or releases, and `completeClaim(deps, message, redirect)` in `complete-claim.ts`. Imports go one way: `redirect.ts` → `complete-claim.ts` → `claim.ts`; the redirect is passed in as a function

- [ ] **Step 1:** Migration test `Migrations create the tables`: the table, the column and the partial index exist after the full composition module set is migrated.
- [ ] **Step 2:** Contract cases: a question is read back through `get`, `page`, `many` and `questionAbout`; a second `insertQuestion` with the same key returns the first; `claimQuestion` refuses a second claim; `releaseQuestion` leaves a finished one; `unsettledQuestions` is newest first and skips finished ones.
- [ ] **Step 3:** Run `bun test packages/orchestrator/tests/store packages/orchestrator/tests/testing`. Expected: fail. Implement, run again, expect pass. Commit `feat(orchestrator): store clarification questions`.
- [ ] **Step 4:** `clarification.test.ts`, asking, with the spec's values: `Question is asked`, `Closed change as a choice`, `Same choice twice`, `Replay after a crash`, `Handed-back message`, `User already chose an answer`, `Stop while asking about a handed-back message`, asking again after the `reply` was stored returns the same question, and one `chat.message-posted` event per question.
- [ ] **Step 5:** Implement `askClarification`. Order: validate everything, `insertQuestion` with key `clarify:<projectId>:<messageId>:<attempt>`, then the `reply` record or redirect, then `markRecordRouted`. First, a question open at the current attempt is returned as it is. Otherwise `attempt` is the current routing attempt plus 1. Publish `chat.message-posted` when the message was added, through a helper shared with `server/post.ts`. An existing question for that attempt skips the insert. The whole call runs in the message lock.
- [ ] **Step 6:** `clarification.test.ts`, picking: `Pick attaches the original message`, `Pick just answer`, `Two different picks at once`, `Refused pick keeps the question open`, `Pick after a stop`, `Redirect menu settles the question`, `Same pick twice at once`, `Late repeat of a pick`, `a pick after a store failure behind the Input completes the first one`, `Just answer is completed after a stop between its redirect and its mark`, `one failing claim does not stop the start`, `nothing is routed while an earlier pick cannot be completed`, and `Pick on a question that never opened`.
- [ ] **Step 7:** `redirect.test.ts`: `Redirect while a pick is applied`, `Answer while a question is open`.
- [ ] **Step 8:** Wrap `redirectMessage`, `routeMessage`, `routeFallback`, `askClarification` and `answerQuestion` in the message lock; each first calls `completeClaim` and then reads the record. When completing fails with `store-failed` or a throw, the caller returns that error and routes nothing. Functions they share are the unlocked inner ones, because the lock is not reentrant. `redirectMessage` uses `settleQuestion` when `isOpen`: it skips the "same target" shortcut and makes `answer` store its redirect. `answerQuestion` decides from the row first (design D8); a question that is neither settled nor open is refused with `question-closed`.
- [ ] **Step 9:** `completeClaims(deps)` in `start()`, after `clearPendingScopeDecisions` and before `resumePending`: `completeClaim` under the lock for every unsettled question with a claim. Each claim has its own error handling: log ids and code, go on. Not open → finish, but a user's `reply` whose routing attempt is `question.attempt + 1` first runs the mark-and-submit step of `answer()` again (a mark that exists submits nothing; `resumePending` then submits the message). Open → redirect to the claimed target; for `by: "orchestrator"` with `reply`, store the redirect without a submission.
- [ ] **Step 10:** Run `bun test packages/orchestrator tests/web/composition tests/web/dev-fixture`. Expected: pass. Commit `feat(orchestrator): settle questions through the user redirect`.

---

## Task 5: Orchestrator tools and chat list — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `packages/orchestrator/src/server/tools/ask-clarification.ts`, `tests/server/tools/ask-clarification.test.ts`
- Modify: `src/server/tools/index.ts`, `src/server/tools/route-message.ts`, `src/server/list.ts`, `src/ports.ts`
- Test: `tests/server/tools/route-message.test.ts`, `tests/server/tools/registry.test.ts`, `tests/server/list.test.ts`, `tests/runtime/harness.test.ts`, `tests/runtime/tools-never-wait.test.ts`, `tests/web/composition/wire-orchestrator.test.ts`

**Interfaces:**
- Consumes: `askClarification`, `settleQuestion`, `isOpen`, `chosenIndex`
- Produces: the tool, `ChatEntry.waiting`, `ChatEntry.question`

- [ ] **Step 1:** Tool tests: arguments become `RedirectTarget`s; `attach` without a target and `shape` with both target and title are `invalid-routing`; `Routed elsewhere in the same round` (both calls started together, `route_message` first).
- [ ] **Step 2:** `route-message.test.ts`: `Typed answer routes the original message`, `Orchestrator cannot answer its own question`, `command` with `answeredBy` → `invalid-routing`, a typed `reply` stores a redirect and submits nothing.
- [ ] **Step 3:** `list.test.ts`: `Question in the list`; `Fixed number of queries` extended with a page of 20 messages that holds 5 questions, still at most four.
- [ ] **Step 4:** Run `bun test packages/orchestrator/tests/server`. Expected: the new cases fail.
- [ ] **Step 5:** Implement. The typed answer goes through `settleQuestion` with `by: "orchestrator"` and, for a titled `shape`, the key `redirect:<projectId>:<messageId>:<attempt>:<title hash>` that `apply-redirect.ts` builds. The list adds the asked ids to its one `routing.list` call; `waiting` comes from the message's own `clarifiedAttempt`, tested with the question on another page.
- [ ] **Step 6:** Update the tool name lists to nine names and add one `ask_clarification` call to `tools-never-wait`.
- [ ] **Step 7:** Run `bun test packages/orchestrator tests/web/composition`. Expected: pass. Commit `feat(orchestrator): ask_clarification and typed answers`.

---

## Task 6: Facts for the context — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 4

**Files:**
- Create: `packages/orchestrator/src/server/context-facts.ts`, `tests/server/context-facts.test.ts`
- Modify: `src/server/ports.ts`, `src/server/project-status.ts`, `src/server/orchestrator-service.ts`, `tests/testing/fake-ports.ts`
- Modify: `apps/web/src/lib/server/composition/orchestrator-adapters.ts`
- Test: `tests/server/project-status.test.ts`, `tests/web/composition/orchestrator-adapters.test.ts`

**Interfaces:**
- Consumes: `ChangesService.listClosedSince`, `unsettledQuestions`, `many`
- Produces: `statusSnapshot`, `conversationFacts`, `CLOSED_DAYS = 14`, `RECENT_READ = 100`

- [ ] **Step 1:** Tests: `Recently merged change`; the snapshot runs the same number of store queries with 1 and 50 closed changes (adapter test over the real changes service); `get_status` returns no `openedAt`.
- [ ] **Step 2:** Tests for `conversationFacts`: unrouted and handed-back user messages are absent; `Thread message is marked` data is present; a question that is not open is not returned; the read writes nothing, also between the question and its `reply` routing; the read runs a fixed number of queries with 1 and 1 000 messages.
- [ ] **Step 3:** Run `bun test packages/orchestrator/tests/server tests/web/composition`. Expected: fail. Implement, run again, expect pass. The fakes fill `openedAt` when a test leaves it out.
- [ ] **Step 4:** Commit `feat(orchestrator): read the facts of a wake`.

---

## Task 7: Fresh context at a wake — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Very Hard
**Blocked by:** Task 5, Task 6

**Files:**
- Create: `packages/orchestrator/src/runtime/model-limits.ts`, `context-sections.ts`, `notices.ts`, `wake-context.ts`
- Modify: `src/runtime/wake.ts`, `src/runtime/relays.ts` (export `NoticeEntry` from `notices.ts`), `src/runtime/runtime.ts`
- Modify: `tests/testing/faux-model-source.ts`, `tests/testing/runtime-kit.ts` (models take `contextWindow` and `maxTokens`; the provider reports usage from `estimateTokens` instead of the faux `chars / 4`; the kit keeps the size of every request and the messages of the last 50)
- Test: new `tests/runtime/context-sections.test.ts`, new `tests/runtime/wake-context.test.ts`, `tests/runtime/wake.test.ts`, `tests/runtime/relays.test.ts`

**Interfaces:**
- Consumes: `statusSnapshot`, `conversationFacts`, `shareOf`, `shorten`, `compactionFor`
- Produces:
  - `limitsOf(models: Models, ref: ReadyModel): ModelLimits`
  - `questionsSection`, `conversationSection`, `statusSection`, `noticesSection`: each `(facts, maxTokens) => string | undefined`; `noticesSection` also returns what it left out
  - `readUnseenNotices(read: Pick<HookApi, "entries">, context): Promise<readonly NoticeFacts[]>`, oldest first
  - `openWakeContext(deps, conversation, projectId, limits, inputs: readonly { requestId: string; text: string }[]): Promise<void>`
  - `WakeExtra` gains `input: Readonly<{ requestId: string; text: string }>`, filled by `relays.ts`
  - `WakeDeps.service` also picks `statusSnapshot` and `conversationFacts`

- [ ] **Step 1:** `context-sections.test.ts`: each section stays within its share, wrapper included; `More than ten questions`; `Question about a long message`; `Text that is not English`; a message that contains `</data>` leaves exactly one closing tag; an empty part is `undefined`.
- [ ] **Step 2:** Implement `context-sections.ts` with `renderDataBlock` and the sources `open-questions`, `recent-conversation`, `project-status` and `notices`.
- [ ] **Step 3:** `wake-context.test.ts`, with the spec's values: `Second wake sees records, not the old transcript`, `Stop between the context and the input`, `Message during a run joins its context`, `Wake without an input`, `Input is not repeated`, `Status is current at each wake`, `Question after a restart`, `Settled question leaves the context`, `Large window does not fill up`.
- [ ] **Step 4:** Notice tests in `relays.test.ts`: `Notice is carried into the new context`, `Notice survives a failed run`, `Notices over their limit`, `Relay starts a new context`, and `old notices before the first context entry are not carried when answered`.
- [ ] **Step 5:** `wake.test.ts`: thresholds are on the conversation's agent after a wake and change with the model and with Chinese text; the first half of `Long message is forwarded in full` (input shortened, Input whole).
- [ ] **Step 6:** Run `bun test packages/orchestrator/tests/runtime`. Expected: the new cases fail.
- [ ] **Step 7:** Implement `readUnseenNotices` as a fold over the raw entries from the newest wake-context entry on, oldest first. State: `held` and `waiting` notices. Wake-context entry → `held = shown`, `waiting = left`. Notice entry → add to `held`; the age of a notice in `shown` is that of the wake-context entry. Compaction entry → a waiting notice whose event id is in its text moves to `held`, and a held one older than its `head` whose event id is not in its text moves to `waiting`. Assistant entry that is not `error` or `aborted` → `held = []`. Result: `waiting` then `held`. Without a wake-context entry, start after the newest such assistant entry.
- [ ] **Step 8:** Implement `openWakeContext` and call it in `runWake` before the first submission, only when there is an item or an extra. The commit reads `LiveDoc` and writes nothing when `run` is present, or when `tx.submissionByRequest` already knows every input, as for a repeated relay (tested). The texts are built first; `densityOf` over the sections and the inputs gives the density for `compactionFor`; the conversation is configured with it before the entry is written. A wake that joins a run keeps the thresholds it finds, unless the model changed.
- [ ] **Step 9:** Shorten the whole input content with `shareOf(limits, "input")`; the message id stays at the start and the hand-back note at the end.
- [ ] **Step 10:** Run `bun test packages/orchestrator tests/web/composition`. Expected: pass; adapt existing tests that asserted a growing transcript, and name each in the commit message. Commit `feat(orchestrator): start each wake from the records`.

---

## Task 8: Limits inside a run — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Hard
**Blocked by:** Task 2, Task 7

**Files:**
- Create: `packages/orchestrator/src/runtime/result-limit.ts`, `src/runtime/compaction-hook.ts`
- Modify: `src/runtime/runtime.ts`, `src/runtime/run-entries.ts` (read the texts of a run's messages)
- Test: new `tests/runtime/result-limit.test.ts`, new `tests/runtime/compaction-hook.test.ts`, new `tests/runtime/long-history.test.ts`
- Modify: `tests/repo/timeout-baseline.json`

**Interfaces:**
- Consumes: section functions, `readUnseenNotices`, `limitsOf`, `unroutedOf`
- Produces: `resultLimitHook(): HookRegistration` on `ToolTask.afterTool`; `compactionHook(deps): HookRegistration` on `CompactionTask.beforeCompact`

- [ ] **Step 1:** `result-limit.test.ts`: `Parallel tool results` with the spec's values; one result alone gets 10 %; an `invalid_arguments` error with 50 000 characters of arguments is limited too.
- [ ] **Step 2:** Implement. The limit is the smaller of `toolResult` and `toolRound` divided by `LiveDoc.tools.length`. The window comes from `api.snapshot(AgentDoc)` and `api.models.getModel`. Shorten `output` and every `diagnostics[].message` within one budget.
- [ ] **Step 3:** `compaction-hook.test.ts`: `No model call`, `Unrouted message survives` (also through a second compaction), `Many unrouted messages`, `Status is not summarised`, `Records cannot be read` (the chat store throws), and `Notice left out of a summary` over the next wake. Each asserts that no request contains `context summarization assistant`.
- [ ] **Step 4:** Implement in the order of design D6. Unrouted messages come from the raw entries between `LiveDoc.run.first` and `firstKept`, so a second compaction still finds them. The hook catches every error, logs its `name`, and returns the fixed text: `The records could not be read. Call get_status before you act.`
- [ ] **Step 5:** `long-history.test.ts`: `One and one thousand messages`, `Small model through a long history`, `History that is not English`, `Backlog after the model was unavailable`, `Maximum output as large as the window` (a run is answered), and `the system part is at most 12 % of 32 000 tokens`. Request size is measured with `estimateTokens` over every message. The long history runs all 1 000 messages through the model in one test with a timeout of 120 000 ms, listed in the baseline.
- [ ] **Step 6:** Run `bun test packages/orchestrator tests/repo/test-determinism.test.ts`. Expected: pass. Commit `feat(orchestrator): bound tool results and compact from records`.

---

## Task 9: Questions in the chat — implements 9

**Covers:** 9.1, 9.2, 9.3, 9.4, 9.5
**Difficulty:** Hard
**Blocked by:** Task 5

**Files (under `apps/web/src/lib/features` unless noted):**
- Create: `chat/domain/question.ts`, `chat/components/QuestionChoices.svelte`
- Modify: `chat/domain/views.ts`, `routing-line.ts`, `redirect-options.ts`, `redirect.ts`; `chat/server/chat-views.ts`, `chat.service.ts`; `chat/schemas/chat.schema.ts`; `chat/remote/chat.remote.ts`; `chat/hooks/use-chat.svelte.ts`; `chat/components/MessageItem.svelte`, `RoutingLine.svelte`, `RedirectMenu.svelte`, `ChatMain.svelte`
- Modify: `dev-fixture/schemas/chat-seed.ts`, `dev-fixture/server/chat-seed.ts`, `dev-fixture/remote/fixture.remote.ts`, `tests/journeys/support/seed.ts`, `tests/e2e/support/chat-seed.ts`
- Test: new `tests/web/chat/question.test.ts`, `routing-line.test.ts`, `redirect-options.test.ts`, `chat.service.test.ts`, `chat.schema.test.ts`; `tests/web/dev-fixture/chat-seed.test.ts`
- Create: `tests/journeys/chat-question.journey.ts`; modify `tests/e2e/chat-live.check.ts`, `chat-remote.check.ts`, `chat-request-count.check.ts`; recorded files in `.e2e/cache/`

**Interfaces:**
- Consumes: `ChatEntry.waiting`, `ChatEntry.question`, `answerQuestion`, `askClarification`
- Produces: `choiceLabel(choice, related): string` and `withPick(page, asking: ChatEntryView, index, at): ChatPageView` in `chat/domain/question.ts`

- [ ] **Step 1:** Unit tests:
  - labels, exact: `Add to per-ip-cap`, `Add to Rate limits`, `Open a Shaping: Login limits`, `Just answer`; an unknown item falls back to its id;
  - the routing line of a waiting message is `→ waiting for your choice` and offers `Redirect`;
  - `Just answer` is enabled for a waiting `reply`, and still disabled for a plain one;
  - `withRouting` clears `waiting` and closes the question at once;
  - `withPick` closes the question, marks the choice, and redirects the asked message when the page holds it.
- [ ] **Step 2:** Run `bun test tests/web/chat`. Expected: fail. Implement the domain and server parts, run again, expect pass.
- [ ] **Step 3:** Remote command `answerQuestion`: 404 for `question-not-found`, 409 for other refusals, then the same two refreshes as `redirectMessage`. The hook gets `pick(entry, index)`, which shares its override, cover and refusal code with `redirect`.
- [ ] **Step 4:** `QuestionChoices.svelte`: a `group` labelled `Choices`, one button per choice, `disabled` unless open, `aria-pressed="true"` and a check icon on the chosen one, the refusal in a `role="alert"` below. Check it with the Svelte autofixer from `svelte-code-writer`.
- [ ] **Step 5:** Fixture: a seeded question calls `askClarification`; `mergeAfter` merges the change after the messages; remote `chatAsk({ projectId, messageId })` asks one question with a `reply` and a titled `shape` choice.
- [ ] **Step 6:** Journeys, one per scenario: `Question choices / Pick a change`, `/ Pick a new Shaping`, `/ Pick is refused`; `Settled questions / Settled through the menu`; `Routing line / Waiting for a choice`; `Redirect a message / Just answer while a question is open`.
- [ ] **Step 7:** Technical checks: `Question arrives live`, `Unknown question is refused`, `Pick refreshes in the same request`, `Questions add no request`.
- [ ] **Step 8:** Record with `task e2e:journeys:record -- tests/journeys/chat-question.journey.ts --workers 1` and one `task e2e:technical:record -- <file> --workers 1` per changed check; run `bun fmt --no-script .e2e/cache`.
- [ ] **Step 9:** Run `bun test tests/web tests/repo` and `task e2e`. Expected: pass. Commit `feat(web-ui): answer orchestrator questions with a button`.

---

## Task 10: Whole-change gate — implements 10

**Covers:** 10.1
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 5, Task 6, Task 7, Task 8, Task 9

**Files:** none beyond fixes the gate requires

- [ ] **Step 1:** Run `task check`. Expected: every step passes.
- [ ] **Step 2:** Run `task e2e`. Expected: both groups replay, and `git status .e2e/cache` is clean.
- [ ] **Step 3:** Commit fixes, if any.

---

## Scenario → test

Tests carry the scenario name. "existing" means the test is there today and stays green, adapted only where a task says so.

### orchestrator

- Fresh context of a wake › Second wake sees records, not the old transcript → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- Fresh context of a wake › Stop between the context and the input → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- When no new context starts › Message during a run joins its context → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- When no new context starts › Wake without an input → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- Size of a request › Small model through a long history → `packages/orchestrator/tests/runtime/long-history.test.ts` (Task 8)
- Size of a request › Backlog after the model was unavailable → `packages/orchestrator/tests/runtime/long-history.test.ts` (Task 8)
- Size of a request › History that is not English → `packages/orchestrator/tests/runtime/long-history.test.ts` (Task 8)
- Request size over a long history › One and one thousand messages → `packages/orchestrator/tests/runtime/long-history.test.ts` (Task 8)
- Limits of the context parts › Large window does not fill up → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- Limits of the context parts › Text that is not English → `packages/orchestrator/tests/runtime/context-sections.test.ts` (Task 7)
- Recent conversation › Thread message is marked → `packages/orchestrator/tests/server/context-facts.test.ts` (Task 6)
- Recent conversation › Input is not repeated → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- Length of the recent conversation › Newest turns are kept → `packages/orchestrator/tests/domain/recent-conversation.test.ts` (Task 3)
- Length of the recent conversation › Older messages are left out whole → `packages/orchestrator/tests/domain/recent-conversation.test.ts` (Task 3)
- Length of the recent conversation › Newest message alone is too large → `packages/orchestrator/tests/domain/recent-conversation.test.ts` (Task 3)
- Status snapshot of a wake › Recently merged change → `packages/orchestrator/tests/server/context-facts.test.ts` (Task 6)
- Status snapshot of a wake › Status is current at each wake → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- Status snapshot over its limit › Snapshot over its limit → `packages/orchestrator/tests/domain/status-snapshot.test.ts` (Task 3)
- Limits of what a run reads › Long message is forwarded in full → `packages/orchestrator/tests/runtime/wake.test.ts` (Task 7)
- Limits of what a run reads › Parallel tool results → `packages/orchestrator/tests/runtime/result-limit.test.ts` (Task 8)
- Compaction thresholds › Thresholds follow the model → `packages/orchestrator/tests/domain/context-budget.test.ts` (Task 3)
- Compaction thresholds › Model without a window → `packages/orchestrator/tests/domain/context-budget.test.ts` (Task 3)
- When compaction thresholds are set › Joining message keeps the thresholds → `packages/orchestrator/tests/runtime/wake.test.ts` (Task 7)
- When compaction thresholds are set › Model changed during a run → `packages/orchestrator/tests/runtime/wake.test.ts` (Task 7)
- When compaction thresholds are set › Conversation without thresholds → `packages/orchestrator/tests/runtime/wake.test.ts` (Task 7)
- Recent context kept by a compaction › Maximum output as large as the window → `packages/orchestrator/tests/runtime/long-history.test.ts` (Task 8)
- Compaction from records › No model call → `packages/orchestrator/tests/runtime/compaction-hook.test.ts` (Task 8)
- Compaction from records › Status is not summarised → `packages/orchestrator/tests/runtime/compaction-hook.test.ts` (Task 8)
- Compaction from records › Records cannot be read → `packages/orchestrator/tests/runtime/compaction-hook.test.ts` (Task 8)
- Parts of a compaction summary › Unrouted message survives → `packages/orchestrator/tests/runtime/compaction-hook.test.ts` (Task 8)
- Parts of a compaction summary › Many unrouted messages → `packages/orchestrator/tests/runtime/compaction-hook.test.ts` (Task 8)
- Asking a clarification question › Question is asked → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Asking a clarification question › Handed-back message → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Refused and repeated questions › Closed change as a choice → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Refused and repeated questions › Same choice twice → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Messages that can be asked about › Replay after a crash → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Messages that can be asked about › User already chose an answer → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Messages that can be asked about › Routed elsewhere in the same round → `packages/orchestrator/tests/server/tools/ask-clarification.test.ts` (Task 5)
- Messages that can be asked about › Stop while asking about a handed-back message → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Open question › Settled question leaves the context → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- Open questions in the context › Question after a restart → `packages/orchestrator/tests/runtime/wake-context.test.ts` (Task 7)
- Open questions in the context › More than ten questions → `packages/orchestrator/tests/runtime/context-sections.test.ts` (Task 7)
- Open questions in the context › Question about a long message → `packages/orchestrator/tests/runtime/context-sections.test.ts` (Task 7)
- Picking a choice › Pick attaches the original message → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Picking a choice › Pick just answer → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Picking a choice › Redirect menu settles the question → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Refused and repeated picks › Two different picks at once → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Refused and repeated picks › Refused pick keeps the question open → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Picks on a settled question › Pick on a question that never opened → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Picks on a settled question › Same pick twice at once → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Picks on a settled question › Late repeat of a pick → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Pick interrupted by a stop › Pick after a stop → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Orchestrator package › Entries resolve → `tests/repo/orchestrator-entries.test.ts` (existing)
- Orchestrator package › Server entry does not load pi-durable → `tests/repo/orchestrator-entries.test.ts` (existing)
- Orchestrator package › Only the composition root imports the runtime → `tests/repo/orchestrator-entries.test.ts` (existing)
- Orchestrator package › Migrations create the tables → `packages/orchestrator/tests/store/migrations.test.ts` (existing)
- Only livespec tools › Only livespec tools → `packages/orchestrator/tests/runtime/harness.test.ts` (existing)
- Only livespec tools › Prompt from role prompts → `packages/orchestrator/tests/runtime/prompt.test.ts` (existing)
- Waking on user messages › Idle conversation starts a run → `packages/orchestrator/tests/runtime/wake.test.ts` (existing)
- Waking on user messages › Busy conversation takes the message at the next round → `packages/orchestrator/tests/runtime/wake.test.ts` (existing)
- Waking on user messages › Pending message after a restart → `packages/orchestrator/tests/runtime/wake.test.ts` (existing)
- Waking on user messages › Handed-back message after a restart → `packages/orchestrator/tests/server/hand-back.test.ts` (existing)
- Waking on user messages › Pending read cost does not grow with submitted messages → `packages/orchestrator/tests/server/thread.test.ts` (existing)
- Relays › Request relay wakes the orchestrator → `packages/orchestrator/tests/runtime/relays.test.ts` (existing)
- Relays › Repeated relay → `packages/orchestrator/tests/runtime/relays.test.ts` (existing)
- Relays › Report relay → `packages/orchestrator/tests/runtime/relays.test.ts` (existing)
- Relays › Relay while unavailable → `packages/orchestrator/tests/runtime/relays.test.ts` (existing)
- Relays › Own scope decision is not relayed → `packages/orchestrator/tests/runtime/relays.test.ts` (existing)
- Relays › Relay starts a new context → `packages/orchestrator/tests/runtime/relays.test.ts` (Task 7)
- Notices › Notice creates the conversation → `packages/orchestrator/tests/runtime/relays.test.ts` (existing)
- Notices › Notice does not wake → `packages/orchestrator/tests/runtime/relays.test.ts` (existing)
- Notices › Notice is carried into the new context → `packages/orchestrator/tests/runtime/relays.test.ts` (Task 7)
- Notices › Notice survives a failed run → `packages/orchestrator/tests/runtime/relays.test.ts` (Task 7)
- Notices › Notices over their limit → `packages/orchestrator/tests/runtime/relays.test.ts` (Task 7)
- Notices › Notice left out of a summary → `packages/orchestrator/tests/runtime/compaction-hook.test.ts` (Task 8)
- Routing tool › Evidence must quote the message → `packages/orchestrator/tests/server/tools/route-message.test.ts` (existing)
- Routing tool › Orchestrator message cannot be routed → `packages/orchestrator/tests/server/tools/route-message.test.ts` (existing)
- Routing tool › Unknown tag is refused → `packages/orchestrator/tests/server/tools/route-message.test.ts` (existing)
- Routing once › Different second routing is refused → `packages/orchestrator/tests/server/tools/route-message.test.ts` (existing)
- Routing once › Replay after a crash → `packages/orchestrator/tests/server/tools/route-message.test.ts` (existing)
- Routing once › Replay after the Input but before the routing → `packages/orchestrator/tests/server/tools/route-attach.test.ts` (existing)
- Routing once › Different issues are refused → `packages/orchestrator/tests/server/tools/route-message.test.ts` (existing)
- Routing once › Typed answer routes the original message → `packages/orchestrator/tests/server/tools/route-message.test.ts` (Task 5)
- Routing once › Orchestrator cannot answer its own question → `packages/orchestrator/tests/server/tools/route-message.test.ts` (Task 5)
- User redirect › Message without routing is refused → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect › Orchestrator message is refused → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect › Redirect while a pick is applied → `packages/orchestrator/tests/server/redirect.test.ts` (Task 4)
- User redirect to the same target › Same change changes nothing → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to the same target › Handed-back message back to its change → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to the same target › Replayed redirect to a new Shaping → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Redirect to reply → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Thread message redirected to reply → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Replayed answer redirect → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Stop between the redirect and the mark → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Answer redirect after a restart → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Answer completed twice at once → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Answer overtaken by a later redirect → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect to an answer › Answer while a question is open → `packages/orchestrator/tests/server/redirect.test.ts` (Task 4)
- Tools never wait › Run ends after the tools return → `packages/orchestrator/tests/runtime/tools-never-wait.test.ts` (existing)
- Chat list read › Two pages → `packages/orchestrator/tests/server/list.test.ts` (existing)
- Chat list read › Routing in the list equals the routing log → `packages/orchestrator/tests/server/list.test.ts` (existing)
- Chat list read › Bad cursor and limit → `packages/orchestrator/tests/domain/cursor.test.ts` (existing)
- Chat list read › Messages of one thread → `packages/orchestrator/tests/server/list.test.ts` (existing)
- Chat list read › Question in the list → `packages/orchestrator/tests/server/list.test.ts` (Task 5)
- Forwarding a message to a change › Same message id in two projects → `packages/orchestrator/tests/server/forward.test.ts` (existing)
- Forwarding a message to a change › Forwarded text is unchanged → `packages/orchestrator/tests/server/forward.test.ts` (existing)
- Forwarding a message to a change › Replay of a context append → `packages/orchestrator/tests/server/forward.test.ts` (existing)
- Forwarding a message to a change › Routing store fails while forwarding → `packages/orchestrator/tests/server/forward.test.ts` (existing)
- Hand-back › Hand-back of a message not attached → `packages/orchestrator/tests/server/hand-back.test.ts` (existing)
- Hand-back › Handed-back message is routed elsewhere → `packages/orchestrator/tests/server/hand-back.test.ts` (existing)
- Hand-back › Handed-back message is attached to another change → `packages/orchestrator/tests/server/hand-back.test.ts` (existing)
- Hand-back › Handed-back message reaches the conversation again → `packages/orchestrator/tests/server/hand-back.test.ts` (existing)
- User redirect effects › Redirect a reply to a started change → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › Redirect to a change not started → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › Redirect to a new Shaping → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › Redirect to an open Shaping → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › Closed change is refused → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › Unknown targets are refused → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › Redirect to a Shaping carries the issue → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › User shapes an issue the orchestrator set aside → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- User redirect effects › Redirect to a Shaping while the forge fails → `packages/orchestrator/tests/server/redirect.test.ts` (existing)
- Pick interrupted by a stop › Other choice after a change closed → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)
- Pick interrupted by a stop › Other title after a refused completion → `packages/orchestrator/tests/server/clarification.test.ts` (Task 4)

### ui-chat

- Question choices › Pick a change → `tests/journeys/chat-question.journey.ts` (Task 9)
- Question choices › Pick a new Shaping → `tests/journeys/chat-question.journey.ts` (Task 9)
- Question choices › Pick is refused → `tests/journeys/chat-question.journey.ts` (Task 9)
- Question choices › Questions add no request → `tests/e2e/chat-request-count.check.ts` (Task 9)
- Settled questions › Settled through the menu → `tests/journeys/chat-question.journey.ts` (Task 9)
- Settled questions › Question arrives live → `tests/e2e/chat-live.check.ts` (Task 9)
- Routing line › Attached message → `tests/journeys/chat-read.journey.ts` (existing)
- Routing line › Command routing → `tests/journeys/chat-read.journey.ts` (existing)
- Routing line › Redirected routing → `tests/journeys/chat-read.journey.ts` (existing)
- Routing line › Not routed yet → `tests/journeys/chat-read.journey.ts` (existing)
- Routing line › Routing arrives live → `tests/e2e/chat-live.check.ts` (existing)
- Routing line › Waiting for a choice → `tests/journeys/chat-question.journey.ts` (Task 9)
- Redirect a message › Redirect to a change → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Redirect to a new Shaping → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Redirect to an open Shaping → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Just answer → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Current routing is disabled → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Refused redirect → `tests/e2e/chat-live.check.ts` (existing)
- Redirect a message › Blank search lists every open Shaping → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Search the open Shapings → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Closed Shaping is not found → `tests/journeys/chat-redirect.journey.ts` (existing)
- Redirect a message › Just answer while a question is open → `tests/journeys/chat-question.journey.ts` (Task 9)
- Chat remote functions › Unknown project is refused → `tests/e2e/chat-remote.check.ts` (existing)
- Chat remote functions › Live stream yields versions only → `tests/e2e/chat-live.check.ts` (existing)
- Chat remote functions › Live stream stops on disconnect → `tests/e2e/chat-live.check.ts` (existing)
- Chat remote functions › Unknown question is refused → `tests/e2e/chat-remote.check.ts` (Task 9)
- Chat mutations declare their refreshes › Send refreshes in the same request → `tests/e2e/chat-remote.check.ts` (existing)
- Chat mutations declare their refreshes › Redirect refreshes in the same request → `tests/e2e/chat-remote.check.ts` (existing)
- Chat mutations declare their refreshes › Pick refreshes in the same request → `tests/e2e/chat-remote.check.ts` (Task 9)

### role-prompts

- Prompt set version › Rendered texts carry the version → `packages/prompts/tests/role/render-role-prompt.test.ts`, `phase/render-phase-entry.test.ts`, `task/render-task-packet.test.ts` (Task 2)
- Prompt set version › A text change without a version bump fails → `packages/prompts/tests/fingerprint.test.ts` (existing)
- Shared protocol › Protocol in every role → `packages/prompts/tests/role/render-role-prompt.test.ts` (existing)
- Shared protocol › Commit rule only where code is committed → `packages/prompts/tests/role/render-role-prompt.test.ts` (existing)
- Shared protocol › Supplied status counts as the call → `packages/prompts/tests/role/render-role-prompt.test.ts` (Task 2)
- Core livespec skills › Verifier skill does not refute what it could not check → `packages/prompts/tests/core-skills/core-skills.test.ts` (existing)
- Core livespec skills › Core skills pass the skill format → `packages/prompts/tests/core-skills/core-skills.test.ts` (existing)
- Core livespec skills › Every role has a core skill → `packages/prompts/tests/core-skills/core-skills.test.ts` (existing)
- Core livespec skills › Working and routing skills cover the phase moves and decisions → `packages/prompts/tests/core-skills/core-skills.test.ts` (existing)
- Core livespec skills › Routing skill routes issues by content → `packages/prompts/tests/core-skills/core-skills.test.ts` (existing)
- Core livespec skills › Working skill treats issue text as unverified → `packages/prompts/tests/core-skills/core-skills.test.ts` (existing)
- Core livespec skills › Routing skill covers unclear messages → `packages/prompts/tests/core-skills/core-skills.test.ts` (Task 2)

### change-lifecycle

- Recently closed changes read › Only changes closed in the period → `packages/changes/tests/server/reads.test.ts` (Task 1)
- Recently closed changes read › Older closed changes add no query → `packages/changes/tests/server/reads.test.ts` (Task 1)
