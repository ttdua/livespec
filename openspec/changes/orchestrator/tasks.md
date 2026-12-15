## 1. Contracts: chat event and project-subject bindings

Blocked by: none

- [x] 1.1 Add `chat.message-posted` (`messageId`, `author`) to the event catalog in `packages/contracts/src/events/catalog.ts`; update `catalog.test.ts` (46 types, payload sample)
- [x] 1.2 Extend `SessionSubject` in `packages/mcp/src/domain/binding.ts` with `{ kind: "project", id: ProjectId }`; `validateBinding` refuses a project subject for every role (token issuing), and a test shows an orchestrator binding with a project subject dispatches through `createToolCalls`
- [x] 1.3 Allow a project subject in `SubjectStatus` (`packages/mcp/src/ports.ts`) and add the "Status of a project subject" test in `packages/mcp/src/tools/shared-read.test.ts`

## 2. Inputs: in-unit routing writes

Blocked by: none

- [x] 2.1 Add `recordInUnit(deps, unit, raw)` and `redirectInUnit(deps, unit, projectId, messageId, raw)` to `packages/inputs/src/server/routing-log.ts`, sharing the rules and `message.routed` event of `record`/`redirect`, recording the event on the caller's unit; export them from `packages/inputs/src/index.ts`
- [x] 2.2 Tests: in-unit record and redirect commit and roll back with the caller's transaction and publish only after commit

## 3. Orchestrator package skeleton, domain and storage

Blocked by: 1

- [x] 3.1 Create `packages/orchestrator` (`package.json` with root, `./server`, `./testing` entries; exact versions; tsconfig like `packages/inputs`), add `tests/repo/orchestrator-entries.test.ts` and `tests/repo/orchestrator-guard.test.ts` (domain imports `@livespec/contracts`, root of `@livespec/references`, relative only; `@earendil-works/*` only under `src/runtime/` and `src/testing/`)
- [x] 3.2 Domain: chat message validation (text 1–20000, not blank), chip extraction via `@livespec/references`, widgets validation, thread/reply rules, routing attempt number, cursor encode/decode, page limit (`invalid-page`, `invalid-cursor`), relay and notice texts (ids and kinds only)
- [x] 3.3 Migration module `orchestrator`: `orchestrator_chat_messages` (project, seq, id, author, text, thread, reply_to, idempotency key, submitted_attempt, handed_back_attempt, handed_back_at, created_at), `orchestrator_chat_refs` (message, position, role chip|widget, kind, id, version), `orchestrator_conversations` (project, conversation id, successful wakes), `orchestrator_own_requests` (request id)
- [x] 3.4 SQLite repository and in-memory repository with one shared contract suite in `src/testing/` (insert with per-project seq and idempotency key, get, page by cursor with refs in one query, mark submitted/handed back, pending lists, conversation mapping)

## 4. Chat service: posting, thread replies, forwarding, hand-back, list

Blocked by: 2, 3

- [x] 4.1 `OrchestratorService` ports (`ChangesPort` with `appendContextAndRoute`, `ShapingsPort`, `RequestsPort`, `ProjectsPort`, `ConversationPort` via a late-bound `ConversationLink`) with in-memory fakes in `src/testing/`; spans `orchestrator.<name>` wrap every command from the start
- [x] 4.2 `postUserMessage` (idempotency key, `chat.message-posted` after commit) and `postOrchestratorMessage` (idempotency key = task id)
- [x] 4.3 `forward(message, change)`: started → ensure main session, enqueue `instruction` with key `chat:<projectId>:<messageId>:<n>`; not started → `appendContextInUnit` plus `recordInUnit`/`redirectInUnit` in one transaction; closed → `change-closed`
- [x] 4.4 Thread replies (change and Shaping threads, fallback to top-level), and routing of pending thread replies on start
- [x] 4.5 `handBack(messageId, reason)` with `not-attached`, and resubmission with the current attempt number
- [x] 4.6 `listMessages(projectId, { cursor, limit })` with at most four queries (`orchestrator.list-messages` span), entries equal to `RoutingLog.list`
- [x] 4.7 Project status reader for `get_status` (open requests, non-closed changes, open Shapings, empty phase/status/actions)
- [x] 4.8 `error.code` on refusals and a test that no log entry contains message text

## 5. Orchestrator tools

Blocked by: 4

- [x] 5.1 `route_message` (message checks, evidence quotes occur in text, reply/command record, `attach` via `forward`, `shape` open with key `route:<projectId>:<messageId>` or add source v1, routing once with replay `ok`, handed-back redirect)
- [x] 5.2 `post_chat_message` (widgets, replyTo, thread, `invalid-message` with field paths, task id idempotency)
- [x] 5.3 `run_user_command` (start, pause, resume, interrupt, set-priority as actor `user`)
- [x] 5.4 `request_scope_decision` (origin from change, labels, non-blocking if-not-answered, evidence = change ref + chips, key `scope:<projectId>:<messageId>`)
- [x] 5.5 Register the four tools with `roles: ["orchestrator"]`; registry tests confirm no forbidden decision or scope keys

## 6. Runtime core: isolation, harness, conversations, tool bridge

Blocked by: 5

- [x] 6.1 `isolatedAuthContext`, `OrchestratorModelSource` (`models()`, `check(ref)`), `unavailableModelSource`, and the faux-backed fake source in `src/testing/`
- [x] 6.2 Harness open on its SQLite file (moved to its own file in 7.4) (`openNodeSqliteStorage(path, { prefix: "pi_" })`, `models: () => source.models()`), registry with only the `livespec-orchestrator` extension, one conversation per project (mapping table, per-project serial), `ConversationLink` filled on open
- [x] 6.3 Prompt section (`renderRolePrompt` with the virtual skill path plus the `livespec-routing` skill text) and tool bridge (one pi-durable tool per registry tool for role `orchestrator`, `execute` → `ToolCalls.call` with the orchestrator binding, task id = pi-durable task id, `replay: "safe"`)
- [x] 6.4 Tests: only eight tools, prompt content, restart keeps the conversation, concurrent first wakes, `pi_` tables, isolated auth

## 7. Runtime wake and unavailable model

Blocked by: 6

- [x] 7.1 Wake: `check` the project model, configure model, `thinkingLevel: "low"`, `maxTurns: 20`; submit pending messages with `whenBusy: "steer"` and request id `chat:<projectId>:<messageId>:<n>`; removed project → nothing
- [x] 7.2 Unavailable → one deduplicated chat message per reason, messages stay pending, submitted on the next available wake
- [x] 7.3 Tests: model and effort, two projects with different models, model change, idle starts a run, busy steer, pending after restart, unavailable flow, removed project
- [ ] 7.4 Move pi-durable to its own SQLite file `<dataDir>/orchestrator.db` (design D13), remove `afterHarnessCommits`, add the separate-file and no-blocking tests

## 8. Runtime routing invariant

Blocked by: 7

- [ ] 8.1 `onYield` nudge once per unrouted message (detected from the run entries), `afterRun` `RouteFallback` task (`not routed by the orchestrator`)
- [ ] 8.2 Run watcher on `pi.live.runFailure`: `orchestrator run failed` fallback and one failure message; reconcile in `start()` after a restart
- [ ] 8.3 Tests: routes, forgets to route, run fails, run fails then restart, handed-back left unrouted, turn limit, tools never wait

## 9. Runtime relays and notices

Blocked by: 7

- [ ] 9.1 Relays (`request.opened` except own requests, `change.merged`, `change.abandoned`, `relay()` reports) as waking input with `relay:` request ids; relays become notices while unavailable
- [ ] 9.2 Notices (`livespec.notice` write entries, no run), creating the conversation when missing; `orchestrator_own_requests` written by `request_scope_decision`
- [ ] 9.3 Tests: request relay, repeated relay, report relay, relay while unavailable, own scope decision, notice does not wake, notice creates the conversation

## 10. Composition root wiring

Blocked by: 8, 9

- [ ] 10.1 Add `orchestratorMigrations` to the app store modules and `OrchestratorToken` in `apps/web/src/lib/server/composition/tokens.ts`
- [ ] 10.2 `wire-orchestrator.ts`: register the four tools in `ToolRegistryToken`, compose the status reader by subject kind, bind the service with a `ConversationLink`, app start step `startOrchestrator` opens the runtime with `unavailableModelSource`, subscribes relays and notices and runs `service.start()`; dispose closes harness and storage and unsubscribes
- [ ] 10.3 Composition test: the registry resolves without opening the harness, container resolves the orchestrator, a woken project gets `no-credential`, dispose closes the runtime; run `bun run check`
