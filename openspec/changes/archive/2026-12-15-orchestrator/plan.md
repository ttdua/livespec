# Orchestrator Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`orchestrator`, `domain-contracts`, `mcp-server`) and `design.md`.

**Goal:** Ship `@livespec/orchestrator`: project chat messages and one isolated pi-durable orchestrator conversation per project that routes every user message through livespec tools only.

**Architecture:** Pure domain (validation, attempt numbers, cursors, texts) → `./server` chat service over SQLite repositories and ports to changes, Shapings, requests and inputs → four MCP-registry tools for role `orchestrator` → a pi-durable runtime under `src/runtime/` that exposes the registry tools in-process, wakes on messages and relays, writes notices, and enforces the routing invariant. The composition root wires it with `unavailableModelSource` until `orchestrator-providers` lands.

**Tech Stack:** Bun, TypeScript, Kysely 0.29.9 on `bun:sqlite`, Valibot 1.6.0, `@earendil-works/pi-durable` / `pi-ai` / `chord` / `pi-schema` 1.8.0 (already pinned in the workspace), `bun:test`.

## Global Constraints

- Bun only (`bun`, `bunx`); exact versions in `package.json`; `"license": "SEE LICENSE IN LICENSE.md"`.
- Code, comments, commits in English; follow `coding-standards` and `ddd-standards`; TDD: failing test first.
- Runtime config only from `AppConfig`; logs and spans through `Logger`/`Tracer`; logs carry ids and codes, never message text, reasons or evidence.
- pi-durable tables prefixed `pi_` in their own file `<dataDir>/orchestrator.db` (design D13), never the app store's file; no read of `~/.pi` or provider environment variables.
- Lint suppressions in production code need an owner-approved `lint/exceptions.json` entry; ask before adding one.
- Gate: `bun run check` green at the end of every task that touches production code.

## Review Focus

1. Same `msg-N` in two projects → each project's change gets its own Input (Task 4, `forward.test.ts` "same message id in two projects").
2. Crash between Input enqueue and routing record, and between context append and record → replay leaves one Input / one note / one record (Task 4 and Task 5 replay tests).
3. Handed-back message → new Input key and new conversation request id; left unrouted → `reply` redirect clears the mark (Task 4, Task 6).
4. Model unavailable for many wakes → one unavailable message, messages pending, relays become notices (Task 6).
5. Model loops on tools → run ends at 20 rounds and messages are routed `orchestrator run failed` (Task 6).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `DomainEvent` `chat.message-posted` | modified | payload `{ readonly messageId: string; readonly author: "user" \| "orchestrator" }` in `packages/contracts/src/events/catalog.ts` | yes |
| `SessionSubject` | modified | `{ kind: "shaping"; id: ShapingId } \| { kind: "change"; id: ChangeId } \| { kind: "project"; id: ProjectId }` in `packages/mcp/src/domain/binding.ts`; `validateBinding` refuses role `orchestrator` and any `kind: "project"` with `invalid-binding` | yes |
| `SubjectStatus.subject.kind` | modified | `"shaping" \| "change" \| "project"` in `packages/mcp/src/ports.ts` | yes |
| `RoutingDeps` | modified (exported) | `Pick<InputsDeps, "db" \| "repos" \| "clock" \| "ids" \| "bus" \| "logger" \| "tracer">` exported from `packages/inputs/src/server/routing-log.ts` | yes |
| `recordInUnit` | new | `recordInUnit(deps: RoutingDeps, unit: InputsUnit, raw: unknown): Async<RoutingRecord, "invalid-routing" \| "already-routed">` (`InputsUnit` exported; an app-wide unit is accepted as it is for `ChangeUnit`; no cast) | yes |
| `redirectInUnit` | new | `redirectInUnit(deps: RoutingDeps, unit: InputsUnit, projectId: ProjectId, messageId: string, raw: unknown): Async<RoutingRecord, "invalid-routing" \| "routing-not-found">` | yes |
| `ChatAuthor` | new | `"user" \| "orchestrator"` | yes |
| `ChatThread` | new | `{ kind: "change"; id: ChangeId } \| { kind: "shaping"; id: ShapingId }` | yes |
| `ChatMessage` | new | `Readonly<{ id: string; projectId: ProjectId; seq: number; author: ChatAuthor; text: string; at: Date; references: readonly Reference[]; widgets: readonly Reference[]; thread?: ChatThread; replyTo?: string }>` | yes |
| `NewChatMessage` | new | `Readonly<{ projectId: ProjectId; author: ChatAuthor; text: string; references: readonly Reference[]; widgets: readonly Reference[]; thread?: ChatThread; replyTo?: string; key: string; at: Date }>` | no |
| `ChatEntry` / `ChatPage` | new | `ChatEntry = Readonly<{ message: ChatMessage; routing?: RoutingRecord }>`; `ChatPage = Readonly<{ entries: readonly ChatEntry[]; next?: string }>` | yes |
| `OrchestratorErrorCode` | new | `"invalid-message" \| "message-not-found" \| "invalid-cursor" \| "invalid-page" \| "not-attached" \| "change-not-found" \| "change-closed" \| "not-started" \| "shaping-not-found" \| "invalid-routing" \| "already-routed"` plus passthrough codes of changes, Shapings and requests | yes |
| `routingAttempt` | new | `routingAttempt(record: RoutingRecord \| undefined): number` = `record === undefined ? 1 : 2 + record.redirects.length` | yes |
| Keys and request ids | new | Input key and conversation request id `chat:<projectId>:<messageId>:<n>`; relays `relay:<eventId>`, `relay:<projectId>:<reportId>`; Shaping key `route:<projectId>:<messageId>`; request key `scope:<projectId>:<messageId>` | yes |
| `ChatStore` | new | `insert(m: NewChatMessage): Promise<{ message: ChatMessage; added: boolean }>`; `get(p, id): Promise<ChatMessage \| undefined>`; `page(p, { beforeSeq?: number; limit: number }): Promise<readonly ChatMessage[]>` (2 queries); `markSubmitted(p, id, attempt)`; `markHandedBack(p, id, attempt: number, at)` (stores `handed_back_attempt`); `isHandedBack(p, id, currentAttempt: number): Promise<boolean>` (true when `handed_back_attempt === currentAttempt`, so a redirect clears the mark with no separate write); `pendingSubmissions(p?): Promise<readonly { message: ChatMessage; attempt: number }[]>`; `pendingThreadReplies(): Promise<readonly ChatMessage[]>`; `conversationOf(p)`; `saveConversation(p, conversationId)`; `rememberOwnRequest(requestId)`; `isOwnRequest(requestId)` | no |
| `ChangesPort` | new | `get(id): Promise<Change \| undefined>`; `ensureMainSession(id): Async<Change, ChangeErrorCode>`; `appendContextAndRoute(input: { projectId; changeId; note: string; routing: { kind: "record"; raw: unknown } \| { kind: "redirect"; messageId: string; raw: unknown } }): Async<RoutingRecord, ChangeErrorCode \| "invalid-routing" \| "already-routed" \| "routing-not-found">` (one `transact`; a refused routing throws a sentinel to roll the append back; events published after commit); `command(id, action: "start" \| "pause" \| "resume" \| "interrupt", actor "user")`; `setPriority(id, priority)`; `listOpen(projectId)` | no |
| `ShapingsPort` | new | `open(input: { projectId; title; sources: [{ kind: "message"; messageId; version: "1" }]; key }): Async<Shaping, ShapingErrorCode>`; `addSources(id, sources)`; `get(id)`; `listOpen(projectId)` | no |
| `RequestsPort` | new | `open(raw: unknown): Async<Request, RequestErrorCode>`; `listWaiting(projectId)` | no |
| `ProjectsPort` | new | `get(projectId): Promise<{ id; repo: RepoRef; orchestratorModel: ModelRef } \| undefined>` | no |
| `ConversationPort` / `ConversationLink` | new | `ConversationPort = { submitMessage(p, message: ChatMessage, attempt: number, note?: string): Promise<void>; relay(p, { requestId, text, notice }): Promise<void>; notice(p, { eventId, type, ids }): Promise<void> }` (deviation, Task 9: notice entries need structured data); `ConversationLink = ConversationPort & { fill(port: ConversationPort): void }` (before `fill`, submissions are no-ops: messages stay pending and are submitted by `start()`) | no |
| `OrchestratorService` | new | `createOrchestratorService(deps: { chat: ChatStore; inputs: InputQueue; routing: RoutingLog; routingDeps: RoutingDeps; changes: ChangesPort; shapings: ShapingsPort; requests: RequestsPort; projects: ProjectsPort; conversation: ConversationPort; clock; ids; bus; logger; tracer })` returning `postUserMessage({ projectId, text, thread?, replyTo?, key })`, `postOrchestratorMessage({ projectId, text, widgets?, thread?, replyTo?, key })`, `handBack(projectId, messageId, reason)`, `relay(projectId, { reportId, changeId, kind: "ready" \| "blocked" \| "failed", summary })`, `listMessages(projectId, { cursor?, limit? })`, `projectStatus(projectId)`, `routeFallback(projectId, messageId, reason)`, `start()` | yes |
| `createOrchestratorTools` | new | `createOrchestratorTools(deps: { service internals: chat, routing, forward, shapings, requests, changes }): readonly AnyTool[]` → `route_message { messageId; decision; reason; evidence[]; target?; title? }`, `post_chat_message { text; widgets?; replyTo?; thread? }`, `run_user_command { messageId; action; target; priority? }`, `request_scope_decision { messageId; target; ask; whyNow; amendCost; newChangeCost }` | yes |
| `OrchestratorModelSource` | new | `{ models(): Models; check(ref: ModelRef): Promise<Result<{ provider: string; modelId: string }, DomainError<"model-unavailable">>> }`; `details.reason: "not-in-pool" \| "unknown-provider" \| "no-credential"` | yes |
| `isolatedAuthContext` / `unavailableModelSource` | new | `AuthContext` with `env: async () => undefined`, `fileExists: async () => false`; source whose `models()` is an empty isolated `Models` and `check` always `no-credential` | yes |
| `OrchestratorRuntime` | new | `openOrchestratorRuntime(deps: { piDbPath: string; source: OrchestratorModelSource; registry: ToolRegistry; calls: ToolCalls; chat: ChatStore; routing: RoutingLog; service: OrchestratorService; projects: ProjectsPort; clock; logger; tracer }): Promise<OrchestratorRuntime & ConversationPort>`; `close(): Promise<void>`; `reconcile(): Promise<void>` | no |
| Transcript entry kinds | new | `livespec.chat-user` `{ messageId: string; attempt: number }`, `livespec.notice` `{ eventId: string; type: string; ids: Record<string, string> }`, `livespec.route-nudge` `{ messageIds: string[] }` | no |
| Migration module `orchestrator` | new | `orchestrator_chat_messages(project_id, seq, id, author, text, thread_kind, thread_id, reply_to, idempotency_key, submitted_attempt, handed_back_attempt, handed_back_at, created_at; pk(project_id, seq); unique(project_id, id); unique(project_id, idempotency_key))`, `orchestrator_chat_refs(project_id, message_id, position, role 'chip'\|'widget', kind, ref_id, version)`, `orchestrator_conversations(project_id pk, conversation_id, wakes)`, `orchestrator_own_requests(request_id pk)`, `orchestrator_pending_scope_decisions` (second migration, Task 9: own scope-decision marks recorded before `requests.open`) | no |
| `OrchestratorToken` / `OrchestratorRuntimeToken` / `startOrchestrator` | new | `token<OrchestratorService>("Orchestrator")`; `token<OrchestratorRuntimeHolder>("OrchestratorRuntime")` (holds the opened runtime for dispose); `startOrchestrator(scope: Resolver): Promise<void>` in `wire-orchestrator.ts` | no |

---

## Task 1: Contracts and bindings — implements 1


**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`
- Modify: `packages/mcp/src/domain/binding.ts`, `packages/mcp/src/domain/binding.test.ts`, `packages/mcp/src/ports.ts`, `packages/mcp/src/tools/shared-read.test.ts`, `packages/mcp/src/services/tool-calls.test.ts`, `packages/usage/src/store/facts-projector.ts` (event switch exhaustiveness)

**Interfaces:** Produces `chat.message-posted`, `SessionSubject` with `project`, `SubjectStatus` with `project`.

- [ ] **Step 1:** Update `catalog.test.ts`: list of 46 types ends with `chat.message-posted`; add "Chat message event" sample `{ type: "chat.message-posted", payload: { messageId: "msg-1", author: "user" } }` type-checks.
- [ ] **Step 2:** Run `bun test packages/contracts` → FAIL; add the payload and `EVENT_TYPE_KEYS` entry; → PASS.
- [ ] **Step 3:** Tests in `binding.test.ts`: "Worker binding with a project subject is refused" (role `main`, subject `{ kind: "project", id: p1 }` → `invalid-binding`); in `tool-calls.test.ts`: "Orchestrator calls in-process with a project subject" (tool for role `orchestrator`, handler receives binding). In `shared-read.test.ts`: "Status of a project subject".
- [ ] **Step 4:** Run `bun test packages/mcp` → FAIL; extend `SessionSubject`, `validateBinding`, `SubjectStatus`; → PASS.
- [ ] **Step 5:** `bun run check`; commit `feat(contracts,mcp): add chat.message-posted and project-subject bindings`.

---

## Task 2: In-unit routing writes — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/inputs/src/server/routing-log.ts`, `packages/inputs/src/index.ts`
- Create: `packages/inputs/src/server/routing-in-unit.test.ts`

**Interfaces:** Produces `recordInUnit`, `redirectInUnit` (Contracts).

- [ ] **Step 1:** Tests: `recordInUnit` inside `transact` that then throws stores nothing and publishes nothing; inside a committed `transact` stores the record and the caller's `publishAfterCommit` publishes one `message.routed`; `redirectInUnit` same, plus `routing-not-found` for an unknown message; validation identical to `record` (`invalid-routing`, `already-routed`).
- [ ] **Step 2:** Run `bun test packages/inputs` → FAIL.
- [ ] **Step 3:** Export `RoutingDeps` and `InputsUnit`; extract the body of `record`/`redirect` into the in-unit functions (they use `reposFor(deps.repos, unit)` and `unit.recordEvent`); `record`/`redirect` become `transact` + in-unit + `publishAfterCommit`. No type assertion; if one turns out to be needed, stop and ask the owner before adding a `lint/exceptions.json` entry.
- [ ] **Step 4:** Run `bun test packages/inputs` → PASS (existing routing tests unchanged).
- [ ] **Step 5:** `bun run check`; commit `feat(inputs): routing writes inside a caller transaction`.

---

## Task 3: Package, domain and storage — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/orchestrator/package.json` (dependencies `@livespec/contracts`, `@livespec/store`, `@livespec/references`, `@livespec/inputs`, `@livespec/mcp`, `kysely` 0.29.9, `valibot` 1.6.0), `packages/orchestrator/tsconfig.json` (copy `packages/inputs`), `src/index.ts`, `src/server/index.ts`, `src/testing/index.ts`
- Create: `src/domain/message.ts` (`validateUserPost`, `validateOrchestratorPost`, `MAX_TEXT = 20000`, `MAX_WIDGETS = 20`), `src/domain/attempt.ts` (`routingAttempt`, `chatInputKey`, `chatRequestId`), `src/domain/cursor.ts` (`encodeCursor(seq)`, `decodeCursor(text)`, `pageLimit(raw)` default 50, 1–100), `src/domain/texts.ts` (`relayText`, `noticeText`, `unavailableText(reason)`, `runFailedText`), `src/domain/errors.ts`
- Create: `src/store/migrations.ts` (`orchestratorMigrations`), `src/store/schema.ts`, `src/store/chat-repository.ts`
- Create: `src/testing/memory-repository.ts`, `src/testing/repository-contract.ts`
- Create: `tests/repo/orchestrator-entries.test.ts`, `tests/repo/orchestrator-guard.test.ts` (copy `inputs-guard.test.ts`; allow `@livespec/references` in domain; `@earendil-works/` only under `src/runtime/`, `src/testing/`)
- Test: `src/domain/*.test.ts`, `src/store/chat-repository.test.ts`, `src/store/migrations.test.ts`, `src/testing/memory-repository.test.ts`

**Interfaces:**
- Produces `ChatStore` (Contracts), with the conversation and own-request tables.
- Produces domain functions listed in Files.

- [ ] **Step 1:** Domain tests: "User message is stored with its chips" (references `change c1 v5`), "Invalid text is refused" (spaces; 20001 chars → `invalid-message`), widgets `chg:c1` → `invalid-message` issue `widgets.0`, "Attempt numbers" (1, 2, 3), cursor round trip and `%%%` → `invalid-cursor`, limit 0 → `invalid-page`, relay text contains ids and kind but not the report summary.
- [ ] **Step 2:** Run → FAIL; implement domain; → PASS.
- [ ] **Step 3:** Repository contract tests: "Sequence numbers are per project", same key returns same message, page newest-first with cursor ("Two pages": 30 messages, limit 20), refs and widgets kept in order, conversation mapping unique per project; "Migrations create the tables".
- [ ] **Step 4:** Run → FAIL; implement migrations, SQLite repository, memory repository; run the contract against both → PASS.
- [ ] **Step 5:** Entries and guard tests ("Entries resolve", "Guard holds") → PASS; `bun install`; `bun run check`; commit `feat(orchestrator): chat message domain and storage`.

---

## Task 4: Chat service — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `packages/orchestrator/src/server/ports.ts` (`ChangesPort`, `ShapingsPort`, `RequestsPort`, `ProjectsPort`, `ConversationPort`), `src/server/conversation-link.ts` (`createConversationLink`), `src/server/deps.ts`
- Create: `src/server/post.ts`, `src/server/forward.ts`, `src/server/thread.ts`, `src/server/hand-back.ts`, `src/server/fallback.ts` (`routeFallback`), `src/server/list.ts`, `src/server/project-status.ts`, `src/server/orchestrator-service.ts` (facade: each command wrapped in `traced(tracer, "orchestrator.<name>", { "project.id": p }, …)`)
- Create: `src/testing/fake-ports.ts` (in-memory `ChangesPort`, `ShapingsPort`, `RequestsPort`, `ProjectsPort`, recording `ConversationPort`)
- Test: `src/server/post.test.ts`, `forward.test.ts`, `thread.test.ts`, `hand-back.test.ts`, `fallback.test.ts`, `list.test.ts`, `project-status.test.ts`, `logs.test.ts`, `conversation-link.test.ts`

**Interfaces:** Consumes `recordInUnit`, `redirectInUnit`, `RoutingDeps`, `InputQueue.enqueue`, `RoutingLog.get/list`, `ChatStore`. Produces `OrchestratorService`, `ConversationLink`, and the internal `forward(deps, message: ChatMessage, changeId: ChangeId, routing: { reason: string; evidence: readonly string[]; mode: "record" | "redirect" }): Async<{ inputId?: InputId; record?: RoutingRecord }, OrchestratorErrorCode>` used by Task 5. Started change: `forward` enqueues and returns `{ inputId }`; the caller records or redirects with that Input. Not-started change: `forward` appends and records/redirects in one transaction and returns `{ record }`; the caller records nothing.

- [ ] **Step 1:** Post tests: "Same key returns the same message", "Post publishes one event" (incl. blank post publishes nothing), "A reply takes the thread of its parent", "Thread of another project is refused", thread differing from the reply target's → `invalid-message`; a top-level post calls `conversation.submitMessage(p, message, 1)`; spans `orchestrator.post-user-message` recorded with `error.code` on refusal.
- [ ] **Step 2:** → FAIL; implement `post.ts` and the facade; → PASS.
- [ ] **Step 3:** Forward tests: "Same message id in two projects", "Forwarded text is unchanged" (key `chat:p1:msg-4:1`), not-started change → note and record via `appendContextAndRoute`, "Replay of a context append" (one note, one record), refused routing in `appendContextAndRoute` leaves no note (fake mirrors the rollback), closed → `change-closed`, `ensureMainSession` refusal passthrough.
- [ ] **Step 4:** → FAIL; implement `forward.ts`; → PASS.
- [ ] **Step 5:** Thread tests: "Reply under a started change is forwarded verbatim", "Reply under a change not started amends its context", "Reply under a closed change goes to the orchestrator", Shaping thread → `message` source v1 + `shape`, "Thread reply after a restart" (`start()` routes pending thread replies once).
- [ ] **Step 6:** → FAIL; implement `thread.ts` and the thread part of `start()`; → PASS.
- [ ] **Step 7:** Hand-back tests: "Hand-back of a message not attached", "Handed-back message reaches the conversation again" (attempt 2), "Handed-back message after a restart" (`start()` submits marked messages at their attempt). Fallback tests: `routeFallback` records `reply` for an unrouted message and appends a `reply` redirect clearing the mark for a handed-back one.
- [ ] **Step 8:** → FAIL; implement `hand-back.ts`, `fallback.ts`, the submission part of `start()`; → PASS.
- [ ] **Step 9:** `ConversationLink` test: before `fill` a post stores the message and submits nothing; after `fill` and `start()` it is submitted once.
- [ ] **Step 10:** List and status tests: "Two pages", "Routing in the list equals the routing log", "Bad cursor and limit", "Fixed number of queries" (Kysely query-counting plugin on the test store; pages of 1 and 20 → ≤ 4), "Status of the project".
- [ ] **Step 11:** → FAIL; implement `list.ts`, `project-status.ts`; → PASS.
- [ ] **Step 12:** "Logs carry no text" (recording logger across post, forward, hand-back, fallback) → PASS; `bun run check`; commit `feat(orchestrator): chat service with forwarding, thread replies and list read`.

---

## Task 5: Orchestrator tools — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `packages/orchestrator/src/server/tools/route-message.ts` (schema, message checks, evidence check, routing-once, dispatch by decision), `src/server/tools/route-attach.ts`, `src/server/tools/route-shape.ts`, `src/server/tools/post-chat-message.ts`, `src/server/tools/run-user-command.ts`, `src/server/tools/request-scope-decision.ts` (also `chat.rememberOwnRequest`), `src/server/tools/index.ts` (`createOrchestratorTools`)
- Test: `src/server/tools/route-message.test.ts`, `route-attach.test.ts`, `route-shape.test.ts`, `post-chat-message.test.ts`, `run-user-command.test.ts`, `request-scope-decision.test.ts`, `registry.test.ts`

**Interfaces:** Consumes `forward`, `ChatStore`, `RoutingLog`, `recordInUnit`/`redirectInUnit` via the service, `ShapingsPort`, `RequestsPort`, `ChangesPort`. Produces `createOrchestratorTools`.

- [ ] **Step 1:** `route_message` tests via `createToolCalls` with an orchestrator binding (project subject): replay after the redirect is stored routes nothing twice (one redirect, one Input; mark derived from the attempt), "Tool call is audited", "Evidence must quote the message", "Orchestrator message cannot be routed", "Different second routing is refused", "Replay after a crash", "Replay after the Input but before the routing", "Handed-back message is routed elsewhere". → FAIL; implement `route-message.ts`; → PASS.
- [ ] **Step 2:** Attach tests: "Attach records the Input", "Closed change is refused", "Handed-back message is attached to another change" (key `chat:p1:msg-4:2`). Shape tests: "New Shaping from a message" (key `route:p1:msg-5`, source v1), "Add to an open Shaping", replayed `shape` adds no duplicate source, unknown Shaping target → `shaping-not-found`. → FAIL; implement `route-attach.ts`, `route-shape.ts`; → PASS.
- [ ] **Step 3:** `post_chat_message` tests: "Message with a widget in a thread", "Invalid widget is refused", "Replayed post stores once" (same binding `taskId`). `run_user_command`: "Pause asked by the user", "Command without a user message is refused", `set-priority` passes `priority`. → FAIL; implement; → PASS.
- [ ] **Step 4:** `request_scope_decision` tests: "Scope decision is opened once" (origin `build`, labels `Amend this change` / `Open a new change`, non-blocking, evidence includes `c1`, key `scope:p1:msg-8`, id remembered as own request), "Incomplete request is refused", `not-started`, `change-closed`, `change-not-found`. → FAIL; implement; → PASS.
- [ ] **Step 5:** Registry test: the four tools register in `createToolRegistry()` and are listed only for role `orchestrator`.
- [ ] **Step 6:** `bun run check`; commit `feat(orchestrator): route, post, command and scope-decision tools`.

---

## Task 6: Runtime core — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** Task 5

**Files:**
- Modify: `packages/orchestrator/package.json` (add `@earendil-works/pi-durable`, `@earendil-works/pi-ai`, `@earendil-works/chord`, `@earendil-works/pi-schema` at `1.8.0`, `@livespec/prompts`)
- Create: `src/runtime/auth.ts`, `src/runtime/model-source.ts`, `src/runtime/harness.ts` (storage, harness with `models: () => source.models()`, registry with one extension, `close` only), `src/runtime/runtime.ts` (`openOrchestratorRuntime`: composes harness, conversations, wake, relays and run watch into `OrchestratorRuntime & ConversationPort`), `src/runtime/conversations.ts` (per-project conversation, serial), `src/runtime/prompt.ts` (prompt section), `src/runtime/tool-bridge.ts` (registry tool → pi-durable tool), `src/runtime/extension.ts` (assembles prompt, tools, hooks)
- Create: `src/testing/faux-model-source.ts` (`fauxModelSource({ models: string[], script })`, built with `isolatedAuthContext`)
- Test: `src/runtime/auth.test.ts`, `harness.test.ts`, `tool-bridge.test.ts`, `prompt.test.ts`

**Interfaces:** Consumes `ToolRegistry.list("orchestrator")`, `ToolCalls.call`, `renderRolePrompt({ role: "orchestrator", coreSkillPath: "/livespec/skills/livespec-routing/SKILL.md" })`, `CORE_SKILLS`. Produces `OrchestratorModelSource`, `isolatedAuthContext`, `unavailableModelSource`, `openOrchestratorRuntime` (core), `conversationFor(projectId)`.

- [ ] **Step 1:** Auth tests: "Environment keys are ignored", "Provider without a stored credential has no auth" (`createModels({ authContext: isolatedAuthContext })` with `openaiProvider()`; `checkAuth("openai")` → `undefined`). Confirm the `createModels` option names against `@earendil-works/pi-ai/dist/models.d.ts` (`CreateModelsOptions.authContext`). → FAIL; implement; → PASS.
- [ ] **Step 2:** Harness tests: "Separate file", "Conversation survives a restart", "Concurrent first wakes", "Only livespec tools", "Prompt from role prompts" (section contains the skill text). → FAIL; implement `harness.ts`, `conversations.ts`, `prompt.ts`, `extension.ts`; → PASS.
- [ ] **Step 3:** Tool bridge test: a faux model call to `route_message` reaches `ToolCalls.call` with binding `{ sessionId: "orchestrator:p1", subject: { kind: "project", id: p1 }, role: "orchestrator", taskId: <pi-durable task id> }`; parameters equal the registry JSON Schema; `replay: "safe"`. → FAIL; implement `tool-bridge.ts`; → PASS.
- [ ] **Step 4:** `bun run check`; commit `feat(orchestrator): isolated pi-durable harness with livespec tools only`.

---

## Task 7: Runtime wake and unavailable model — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:**
- Create: `src/runtime/wake.ts` (`submitMessage`, `wakeProject`), `src/runtime/unavailable.ts`
- Modify: `src/runtime/runtime.ts` (expose `ConversationPort.submitMessage`)
- Test: `src/runtime/wake.test.ts`

**Interfaces:** Consumes `source.check`, `ChatStore.markSubmitted`, `OrchestratorService.postOrchestratorMessage`, `ProjectsPort.get`. Produces `ConversationPort.submitMessage`.

- [ ] **Step 1:** Tests: "Model and effort are configured", "Two projects with different models", "Model change applies at the next wake", "Idle conversation starts a run", "Busy conversation takes the message at the next round", "Pending message after a restart", "Removed project", "Message waits for an available model", "Unavailable message is not repeated", "App wiring before providers exist".
- [ ] **Step 2:** → FAIL; implement: `check` → on error post `unavailableText(reason)` with idempotency key `unavailable:<projectId>:<reason>:<k>`, where `k` counts successful wakes of the project so far (kept in the conversation mapping row), so one message per reason until a wake succeeds; on success increment `k` and `configure({ model, thinkingLevel: "low", maxTurns: 20 })` with harness setting `afterFailedRun: "continue"` and `submit({ type: "input", content, requestId: chatRequestId(p, id, n), whenBusy: "steer", entry: { kind: "livespec.chat-user", data: { messageId, attempt } } })`, then `markSubmitted`; → PASS.
- [ ] **Step 3:** `bun run check`; commit `feat(orchestrator): wake on user messages and report an unavailable model`.

---

## Task 7b: Separate pi-durable file — fix within group 7

**Covers:** 7.4
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:** Modify `src/runtime/harness.ts`, `runtime.ts`, `wake.ts` (remove `afterHarnessCommits`), `src/testing/runtime-kit.ts`, `src/runtime/harness.test.ts`, `src/runtime/wake.test.ts`.

- [ ] **Step 1:** Tests "Separate file" and "App writes during a run do not block" (store opened with `busyTimeoutMs` 5000 minimum is fine; assert no `SQLITE_BUSY` and bounded time while a faux run commits and the app writes concurrently) → FAIL on the shared file.
- [ ] **Step 2:** Rename the dep `storePath` → `piDbPath`; tests and kit use a separate temp file; remove `afterHarnessCommits` and its call sites; → PASS; `bun run check`; commit `fix(orchestrator): keep pi-durable in its own SQLite file`.

---

## Task 8: Runtime routing invariant — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Very Hard
**Blocked by:** Task 7

**Files:**
- Create: `src/runtime/routing-hooks.ts` (`onYield` nudge, `afterRun` → `hookTask(RouteFallback, …)`, `RouteFallback` `defineTask`), `src/runtime/run-watch.ts` (`watchDoc` on `pi.live` per conversation; `runFailure` → fallback `orchestrator run failed` + one failure message), `src/runtime/reconcile.ts` (`reconcile()` for restarts)
- Modify: `src/runtime/extension.ts` (install hooks and task), `src/runtime/runtime.ts` (start watchers, call `reconcile` on open)
- Test: `src/runtime/invariant.test.ts`, `src/runtime/tools-never-wait.test.ts`

**Interfaces:** Consumes `OrchestratorService.routeFallback`, `RoutingLog.list`, `ChatStore.isHandedBack`. Produces nothing new for later tasks.

- [ ] **Step 1:** Tests: "Model routes the message", "Model forgets to route" (one `livespec.route-nudge` continuation, then `reply` `not routed by the orchestrator`), "Run fails", run fails then the runtime is reopened → the reconcile routes the messages once, "Steered message behind a failed run is not failed" (it is answered by the next run), "Handed-back message left unrouted", "Turn limit".
- [ ] **Step 2:** → FAIL; implement: `onYield` reads `api.entries` from `run.first`, collects `livespec.chat-user` message ids and earlier nudges of the run, checks routing via the service, returns `{ kind: "continue", continue }` only when unrouted ids have no nudge; `afterRun` returns `{ tasks: [hookTask(RouteFallback, { projectId, messageIds })] }`; `RouteFallback` calls `routeFallback` per id then completes; the watcher handles `runFailure` using only the `livespec.chat-user` entries in the failed run's entry range (from `pi.live.run.first` remembered while the run is live, up to the failure), never messages steered or queued behind it; `reconcile` stores the last handled failure per conversation so it routes once; → PASS.
- [ ] **Step 3:** "Run ends after the tools return" (scripted model calls all eight tools; `harness.inspect()` shows no sleeping or waiting task) → PASS.
- [ ] **Step 4:** `bun run check`; commit `feat(orchestrator): every handled user message ends with one routing record`.

---

## Task 9: Runtime relays and notices — implements 9

**Covers:** 9.1, 9.2, 9.3
**Difficulty:** Normal
**Blocked by:** Task 7

**Files:**
- Create: `src/runtime/relays.ts` (`relay`, `notice`, composed in `runtime.ts`), `src/server/event-routing.ts` (pure mapping from `DomainEvent` to relay/notice/nothing, own-request filter via `ChatStore.isOwnRequest`)
- Test: `src/runtime/relays.test.ts`, `src/server/event-routing.test.ts`

**Interfaces:** Consumes `source.check`, `ChatStore.isOwnRequest`, conversations. Produces `ConversationPort.relay`, `ConversationPort.notice`, `subscribeOrchestratorEvents(bus, { chat, conversation, logger }): () => void` (deviation, Task 9: the own-request filter needs `ChatStore`).

- [ ] **Step 1:** Tests: "Request relay wakes the orchestrator", "Repeated relay", "Report relay", "Relay while unavailable", "Own scope decision is not relayed", "Notice does not wake", "Notice creates the conversation".
- [ ] **Step 2:** → FAIL; implement: relay → if `check` fails write a `livespec.notice` entry, else `submit({ type: "input", content: relayText, requestId })`; notice → `submit({ type: "write", entry: { kind: "livespec.notice", data } })`; → PASS.
- [ ] **Step 3:** `bun run check`; commit `feat(orchestrator): relays wake the orchestrator, notices do not`.

---

## Task 10: Composition root wiring — implements 10

**Covers:** 10.1, 10.2, 10.3
**Difficulty:** Normal
**Blocked by:** Task 8, Task 9

**Files:**
- Modify: `apps/web/package.json` (`@livespec/orchestrator: workspace:*`), `apps/web/src/lib/server/composition/tokens.ts` (`AppDatabase` += orchestrator tables, `OrchestratorToken`, `OrchestratorRuntimeToken`), the app migration module list (find with `grep -n "Migrations" apps/web/src/lib/server/composition/wire.ts`), `wire.ts` (call `bindOrchestrator`), `wire-mcp.ts` (registry gets the four tools; status reader composed by subject kind), the app start sequence that calls `startEffects` (call `startOrchestrator` after it)
- Create: `apps/web/src/lib/server/composition/wire-orchestrator.ts` (`bindOrchestrator`, `startOrchestrator`), `apps/web/src/lib/server/composition/orchestrator-adapters.ts` (`ChangesPort` from `ChangesService` + `appendContextInUnit` + `redirectInUnit`/`recordInUnit` in one `transact` on the app store with the rollback sentinel; `ShapingsPort`, `RequestsPort`, `ProjectsPort`)
- Test: `tests/web/composition/wire-orchestrator.test.ts`, `orchestrator-adapters.test.ts`

**Interfaces:** Consumes `createOrchestratorService`, `createConversationLink`, `createOrchestratorTools`, `openOrchestratorRuntime`, `unavailableModelSource`, `subscribeOrchestratorEvents`. Produces `OrchestratorToken`, `startOrchestrator`.

- [ ] **Step 1:** Adapter test on a real app test store: `appendContextAndRoute` with a refused routing leaves no note and publishes nothing; a valid one stores the note and the record and publishes `change.step-recorded` and `message.routed` after commit.
- [ ] **Step 2:** Wiring tests: resolving `ToolRegistryToken` lists the four orchestrator tools and does not open the harness; `startOrchestrator` opens it on `<dataDir>/orchestrator.db` (from `AppConfig.dataDir`) and a posted top-level message produces one `no-credential` unavailable message; "Dispose closes the runtime" (harness and storage closed, a later `change.merged` publish reaches no orchestrator handler).
- [ ] **Step 3:** → FAIL; implement `orchestrator-adapters.ts`, `wire-orchestrator.ts` (singletons with dispose: unsubscribe, `runtime.close()`), registry and status-reader composition; → PASS.
- [ ] **Step 4:** `bun run check`; commit `feat(web): wire the orchestrator into the composition root`.

---

## Scenario → test

### orchestrator
- Entries resolve → `tests/repo/orchestrator-entries.test.ts`
- Migrations create the tables → `packages/orchestrator/src/store/migrations.test.ts`
- Guard holds → `tests/repo/orchestrator-guard.test.ts` ("invariant holds on the repository")
- User message is stored with its chips → `src/domain/message.test.ts`
- Invalid text is refused → `src/domain/message.test.ts`
- Sequence numbers are per project → `src/testing/repository-contract.ts` (run by `src/store/chat-repository.test.ts`)
- Post publishes one event → `src/server/post.test.ts`
- Same key returns the same message → `src/server/post.test.ts`
- A reply takes the thread of its parent → `src/server/post.test.ts`
- Thread of another project is refused → `src/server/post.test.ts`
- Attempt numbers → `src/domain/attempt.test.ts`
- Same message id in two projects → `src/server/forward.test.ts`
- Forwarded text is unchanged → `src/server/forward.test.ts`
- Replay of a context append → `src/server/forward.test.ts`
- Reply under a started change is forwarded verbatim → `src/server/thread.test.ts`
- Reply under a change not started amends its context → `src/server/thread.test.ts`
- Reply under a closed change goes to the orchestrator → `src/server/thread.test.ts`
- Thread reply after a restart → `src/server/thread.test.ts`
- Conversation survives a restart → `src/runtime/harness.test.ts`
- Concurrent first wakes → `src/runtime/harness.test.ts`
- Separate file → `src/runtime/harness.test.ts`
- App writes during a run do not block → `src/runtime/harness.test.ts`
- Only livespec tools → `src/runtime/harness.test.ts`
- Prompt from role prompts → `src/runtime/harness.test.ts`
- Environment keys are ignored → `src/runtime/auth.test.ts`
- Provider without a stored credential has no auth → `src/runtime/auth.test.ts`
- Model and effort are configured → `src/runtime/wake.test.ts`
- Two projects with different models → `src/runtime/wake.test.ts`
- Removed project → `src/runtime/wake.test.ts`
- Turn limit → `src/runtime/invariant.test.ts`
- Model change applies at the next wake → `src/runtime/wake.test.ts`
- App wiring before providers exist → `src/runtime/wake.test.ts` and `tests/web/composition/wire-orchestrator.test.ts`
- Message waits for an available model → `src/runtime/wake.test.ts`
- Unavailable message is not repeated → `src/runtime/wake.test.ts`
- Idle conversation starts a run → `src/runtime/wake.test.ts`
- Busy conversation takes the message at the next round → `src/runtime/wake.test.ts`
- Pending message after a restart → `src/runtime/wake.test.ts`
- Handed-back message after a restart → `src/server/hand-back.test.ts`
- Request relay wakes the orchestrator → `src/runtime/relays.test.ts`
- Repeated relay → `src/runtime/relays.test.ts`
- Report relay → `src/runtime/relays.test.ts`
- Relay while unavailable → `src/runtime/relays.test.ts`
- Own scope decision is not relayed → `src/runtime/relays.test.ts`
- Notice does not wake → `src/runtime/relays.test.ts`
- Notice creates the conversation → `src/runtime/relays.test.ts`
- Model routes the message → `src/runtime/invariant.test.ts`
- Model forgets to route → `src/runtime/invariant.test.ts`
- Run fails → `src/runtime/invariant.test.ts`
- Handed-back message left unrouted → `src/runtime/invariant.test.ts`
- Tool call is audited → `src/server/tools/route-message.test.ts`
- Evidence must quote the message → `src/server/tools/route-message.test.ts`
- Orchestrator message cannot be routed → `src/server/tools/route-message.test.ts`
- Different second routing is refused → `src/server/tools/route-message.test.ts`
- Replay after a crash → `src/server/tools/route-message.test.ts`
- Replay after the Input but before the routing → `src/server/tools/route-attach.test.ts`
- Attach records the Input → `src/server/tools/route-attach.test.ts`
- Closed change is refused → `src/server/tools/route-attach.test.ts`
- New Shaping from a message → `src/server/tools/route-shape.test.ts`
- Add to an open Shaping → `src/server/tools/route-shape.test.ts`
- Pause asked by the user → `src/server/tools/run-user-command.test.ts`
- Command without a user message is refused → `src/server/tools/run-user-command.test.ts`
- Scope decision is opened once → `src/server/tools/request-scope-decision.test.ts`
- Incomplete request is refused → `src/server/tools/request-scope-decision.test.ts` ("Incomplete request is refused before any request exists")
- Message with a widget in a thread → `src/server/tools/post-chat-message.test.ts`
- Invalid widget is refused → `src/server/tools/post-chat-message.test.ts`
- Replayed post stores once → `src/server/tools/post-chat-message.test.ts`
- Status of the project → `src/server/project-status.test.ts`
- Hand-back of a message not attached → `src/server/hand-back.test.ts`
- Handed-back message is routed elsewhere → `src/server/tools/route-message.test.ts`
- Handed-back message is attached to another change → `src/server/tools/route-attach.test.ts`
- Handed-back message reaches the conversation again → `src/server/hand-back.test.ts`
- Run ends after the tools return → `src/runtime/tools-never-wait.test.ts` (Task 8)
- Two pages → `src/server/list.test.ts`
- Routing in the list equals the routing log → `src/server/list.test.ts`
- Bad cursor and limit → `src/server/list.test.ts`
- Fixed number of queries → `src/server/list.test.ts`
- Repositories pass the contract → `describeChatStoreContract` in `src/testing/repository-contract.ts`, run by `src/store/chat-repository.test.ts` ("chat store contract: sqlite") and `src/testing/memory-repository.test.ts`
- Logs carry no text → `src/server/logs.test.ts`
- Dispose closes the runtime → `tests/web/composition/wire-orchestrator.test.ts`

### domain-contracts (Domain event catalog)
- Catalog is closed and complete; Payloads carry their subjects; Chat message event → `packages/contracts/src/events/catalog.test.ts`
- Session activity event; Handlers switch exhaustively; Workflow outcome events; Input and routing events; Change lifecycle events; Request round events; Docs live signals; Shaping lifecycle events; Decider event with a tier move; Project removed event → existing tests in `packages/contracts/src/events/catalog.test.ts` (unchanged)

### mcp-server
- Orchestrator gets no token; Empty task id is refused (existing) and Worker binding with a project subject is refused → `packages/mcp/src/domain/binding.test.ts`
- Orchestrator calls in-process with a project subject → `packages/mcp/src/services/tool-calls.test.ts`
- Status of the bound subject; Status port error (existing) and Status of a project subject → `packages/mcp/src/tools/shared-read.test.ts`
