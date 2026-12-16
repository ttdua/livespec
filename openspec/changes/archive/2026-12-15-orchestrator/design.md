## Context

- `brainstorm.md` holds the agreed approach and the settled questions; this document records how it is built.
- pi-durable 1.8.0, pi-ai 1.8.0 and chord 1.8.0 are pinned in the workspace. The coexistence test (`packages/store/src/pi-durable-coexistence.test.ts`) proves sequential sharing of one file only; see D13.
- Routing records live in `@livespec/inputs` (`RoutingLog.record/redirect/list`), Inputs in `InputQueue.enqueue` (idempotent by key). The tool registry and dispatcher live in `@livespec/mcp` (`createToolRegistry`, `createToolCalls`, `createSharedReadTools`). The routing skill and role prompt come from `@livespec/prompts` (`CORE_SKILLS`, `renderRolePrompt`).
- Services the tools act on: `ChangesService` (`get`, `start`, `pause`, `resume`, `interrupt`, `setPriority`, `scopeOf`, `listChanges`), `ShapingsService` (`open` with idempotency key and `message` sources, `addSources`), `RequestsService.open` (kind `scope-decision`, idempotency key).
- No chat message storage exists anywhere; `ui-chat` (#52) reads what this change stores.

## Goals / Non-Goals

**Goals:**
- One durable orchestrator conversation per project, surviving restarts, with no tool beyond livespec's.
- Chat messages and their routing are consistent: every user message gets exactly one routing record; an `attach` reaches the change verbatim.
- The orchestrator never blocks: tools return at once; notices never start a run.
- A list read for the chat with a fixed number of store queries.

**Non-Goals:**
- Provider registry, credentials, custom providers (change `orchestrator-providers` (#194)).
- Chat remote functions, live queries and screens (`ui-chat`).
- Recording orchestrator usage into usage metrics.
- Main agent tools `acknowledge_message`, `report_progress`, `hand_back_message` (the `mcp-tools-*` changes); this change exposes the service methods they call.

## Decisions

### D1. Package layout and boundaries
`@livespec/orchestrator` with three entries, following `inputs`/`shapings`:
- root: pure domain (chat message validation, cursor encoding, wake decisions, relay text), service types, ports;
- `./server`: migrations (module `orchestrator`), SQLite repositories, the chat service, the pi-durable runtime (harness, extension, tools);
- `./testing`: in-memory fakes of its ports, a fake model source over pi-ai's `faux` provider, the repository contract suite.
The domain imports only `@livespec/contracts` and the browser-safe root of `@livespec/references` (chip extraction, reference parsing). pi-durable, pi-ai and chord are imported only under `src/runtime/` and `src/testing/`, behind the `OrchestratorRuntime` port, so the experimental dependency is wrapped (`00-overview.md` constraints).

### D2. Chat messages are application records, the conversation is the model's view
The chat table (`orchestrator_chat_messages`) is the source of truth for the UI and the routing log key (`messageId`). The pi-durable transcript is only what the model sees. A user message is stored first in our transaction, then submitted to the conversation with `requestId = chat:<projectId>:<messageId>:<n>` (pi-durable idempotency; `n` as in D9), so a crash between the two is repaired by re-submitting un-submitted messages at startup (`submitted_attempt` column: the attempt number last submitted; a message is pending when it is top-level or handed back and `submitted_attempt` is below its current attempt number). Text cap: 20000 characters per message (bounds one model input and one Input row); posting takes an idempotency key so a resent form stores one message. Alternative rejected: making the transcript the source of truth would tie the UI read to pi-durable's experimental storage format and make paging per project non-trivial.

### D3. One root conversation per project via `createConversation` + mapping table
pi-durable has one `root()` per storage; projects need one each. The runtime creates an `ownerless` conversation per project and stores its id in `orchestrator_conversations (project_id, conversation_id)`, created idempotently under a per-project serial lock. Alternative rejected: one storage file per project, which breaks "one SQLite file" (D2 of the overview).

### D4. Isolation from the machine's pi
The harness gets its own `Models` from `OrchestratorModelSource` (D6), built with `createModels({ credentials, authContext })` where `authContext.env` always resolves `undefined` and `fileExists` always `false`, so no environment key or `~/.aws`-style file is read. The registry holds only the `livespec-orchestrator` extension; `settings.extensions` is exactly that one, and every conversation is configured with `tools` set to the eight livespec tools. No `env` factory is passed, so even a stray built-in file tool would fail. A test asserts the resolved agent's tool names equal the eight and that no name is `bash`, `read`, `write` or `edit`.

### D5. Tools: one registry, two transports
The four orchestrator tools are `@livespec/mcp` tools with `roles: ["orchestrator"]`, registered in the app's `ToolRegistry` beside the shared read tools. The pi-durable extension builds one pi-durable tool per registry tool listed for role `orchestrator`, whose `execute` calls `ToolCalls.call(binding, name, args)`, so validation, state checks, tracing and audit are the same as for MCP. The binding for the orchestrator is `{ sessionId: orchestrator:<projectId>, projectId, subject: { kind: "project", id: projectId }, role: "orchestrator", taskId: <pi-durable tool task id> }`, which needs the `mcp-server` binding change (project subject for the orchestrator; token issuing still refuses it and a project subject). The task id is stable across a replay of the same call, so `post_chat_message` uses it as its idempotency key. `get_status` for a project subject is answered by the orchestrator's `ProjectStatusReader` (open requests, open changes and Shapings), composed with the existing reader in the composition root by subject kind. Valibot schemas are exported as JSON Schema by the registry already; the pi-durable tool takes that JSON Schema as `parameters`. pi-durable validates arguments against `parameters` before `execute()` (`prepareArguments` runs before validation and cannot bypass it), so a schema-invalid call never reaches `ToolCalls.call` and is not audited; accepted, because a permissive schema would hide the argument schema from the model. Tools are `replay: "safe"` because every one is idempotent by key (below). The system prompt is `renderRolePrompt({ role: "orchestrator", coreSkillPath: "/livespec/skills/livespec-routing/SKILL.md" })` plus a section holding the `livespec-routing` skill text itself, because the orchestrator has no read tool.

### D6. `OrchestratorModelSource` port
```
models(): Models                       // one app-wide, isolated Models; the harness calls it at each use
check(ref: ModelRef): Promise<Result<{ provider: string; modelId: string }, DomainError<"model-unavailable">>>
```
pi-durable takes one `models` per harness (`Models | () => Models`), not one per conversation, so the source exposes one `Models` holding every orchestrator provider, and `check` answers per project model before a wake; the conversation is then configured with `{ provider, modelId }`.
`details.reason` is `not-in-pool`, `unknown-provider` or `no-credential`. The package exports `isolatedAuthContext` (env → `undefined`, fileExists → `false`); real sources must build `Models` with it. The `./testing` fake holds a pi-ai `Models` with `faux` providers (scripted answers) for any number of model ids. The app wires `unavailableModelSource` (always `no-credential`) until `orchestrator-providers` (#194) lands. Alternative rejected: reading pi-ai's built-in catalog plus env keys now, which violates the isolation decision.

### D7. Waking, relays and notices
- **User message (top level):** stored, then submitted as `input` with `whenBusy: "steer"` (joins a running run at the next tool round) and an `entry` of kind `livespec.chat-user` holding the message id, so the model sees `content` = the message text plus its id and chips.
- **Relay:** a change event the user must see (`request.opened`, `change.merged`, `change.abandoned`, or a `ready`/`blocked`/`failed` report passed to `OrchestratorService.relay(projectId, { reportId, changeId, kind, summary })` by the future main-agent tool) is submitted as an `input` (wakes) with `requestId = relay:<eventId>` or `relay:<projectId>:<reportId>`. While the model is unavailable, relays are written as notices instead (they never wake later), so they are not lost and do not start a failing run. A `request.opened` for a request the orchestrator itself opened is not relayed: `request_scope_decision` stores the request id in `orchestrator_own_requests`, because `RequestView` does not expose idempotency keys.
- **Failed delivery:** the `EventBus` isolates a failing handler and reports it once without retrying, so a relay or notice that fails to reach the conversation is logged at error level (ids and error name) and kept in `orchestrator_undelivered_events`, then delivered again at the next `start()` or the next successful delivery.
- **Notice:** `change.started`, `change.phase-entered`, `change.paused`, `change.resumed`, `shaping.opened`, `shaping.approved`, `project.settings-changed` are submitted as `write` entries of kind `livespec.notice` (never start a run; seen at the next run).
- Before each wake the runtime calls `OrchestratorModelSource.check(project.orchestratorModel)`; on error it posts one `orchestrator-unavailable` chat message (deduplicated while the reason is unchanged: at most one per reason until a wake succeeds) and leaves the user messages un-submitted, which the next wake submits. The wake list is the set of un-submitted user messages, in order.
- `thinkingLevel: "low"` and `maxTurns: 20` are configured on each conversation; `settings.afterFailedRun: "continue"`.

### D8. Every user message gets exactly one routing record
- Top-level: the model must call `route_message`. An `onYield` hook reads the run's entries (`api.entries` from `run.first`), finds the `livespec.chat-user` messages and any earlier nudge entry of the run; for unrouted messages with no nudge yet it returns `{ kind: "continue", continue: "Route message <id> with route_message." }` (the continuation itself is the nudge marker, so the second yield does not nudge again). An `afterRun` hook returns a `hookTask(RouteFallback, { projectId, messageIds })`, a `defineTask` whose phase routes unrouted messages `reply` (`not routed by the orchestrator`) through the chat service. A failed run never reaches `afterRun`; a run watcher (`harness.watchDoc` on `pi.live` per conversation) sees `runFailure` and routes the run's unrouted submitted messages `reply` (`orchestrator run failed`) and posts one failure message. `start()` reconciles after a restart: for every conversation whose `pi.live.runFailure` is set and that has submitted unrouted messages, it applies the same fallback. Because `afterFailedRun: "continue"` starts the next run at once and replaces `runFailure`, a crash before the fallback finishes would lose that signal; so reconcile also routes `reply` (`orchestrator run failed`) every top-level user message that is submitted, unrouted (or handed back and not re-routed) and whose conversation is idle — an idle conversation has no run left that could route it. A nudged run restarts its turn count, so one run can take up to twice `maxTurns` rounds (bounded by one nudge per message). While the model is unavailable, messages stay pending and unrouted; the invariant applies once a message is handled.
- Thread replies: `postUserMessage` with a `thread` (change) forwards (D9) and records `attach` itself and never submits to the conversation; a refused forward (closed change, session refusal) falls back to top-level. A Shaping thread adds a `message` source (version `1`) and records `shape`.
- Replays: `route_message` with the same decision and target as the current routing answers `ok` with the stored record, so a pi-durable replay after a crash between the routing commit and the tool result succeeds.
- Unrouted = no routing record, or marked handed back. The `onYield` nudge and both fallbacks (`not routed by the orchestrator`, `orchestrator run failed`) apply to both; for a handed-back message the fallback is a `reply` redirect that clears the mark.
- Hand-back: `handBack(messageId, reason)` (called by the future main tool) marks the message with `handed_back_attempt` = its current attempt number (marked while equal, so the redirect itself clears it atomically) and submits it to the conversation as a top-level message with the reason. `route_message` on a message that is handed back and not yet re-routed appends a redirect instead of a record (which clears the mark); on any other already-routed message it is refused with `already-routed`.

### D9. `attach` forwards verbatim
`route_message` with `attach` reads the change; refuses `change-not-found`, `change-closed` and a change of another project; for a started change it calls `ensureMainSession` and enqueues an `instruction` Input to the main session with text = the stored message text unchanged and key `chat:<projectId>:<messageId>:<n>`, where `n` is the message's routing attempt number: 1 with no record, else 1 + the number of stored routing entries (record + redirects). Input keys are unique store-wide and message ids are per project, and a handed-back message re-attached elsewhere needs a fresh key; for a not-started change it appends the text verbatim to the change's context and records the routing in one store transaction (the adapter throws a sentinel on any refused routing so `transact` rolls the append back, then maps it to the error, and publishes the combined events after commit): `appendContextInUnit` from `@livespec/changes` plus new in-unit `recordInUnit` and `redirectInUnit` exported by `@livespec/inputs` (the same rules and events as `RoutingLog.record`/`redirect`, run on the caller's unit), so a replay cannot append the note twice. This adds an export to `inputs`; its spec requirements do not change. Then it records the routing with the input id. A `plan-approved` change with a correction is the skill's job (`request_scope_decision`), not a tool refusal, because the class is the agent's judgement (`20-agents.md` "Code or agent").

### D10. `shape`, `command`, `request_scope_decision`
- `shape` opens a Shaping with key `route:<projectId>:<messageId>` and one `message` source (version `1`), or, given a Shaping target, adds the source to that open Shaping.
- `run_user_command` takes `messageId`, `action` (`start`, `pause`, `resume`, `interrupt`, `set-priority`) and a change reference, checks that the cited message is a user message of the project, and calls the change service with actor `user`. Opening a screen is a UI concern left to chat widgets; there is no `open` action.
- `request_scope_decision` takes `ask`, `whyNow`, `amendCost`, `newChangeCost`, reads the origin from the change (started only), and opens a `scope-decision` request with options `amend` and `new-change` (costs as consequences), a fixed if-not-answered text, evidence = the change reference plus the message's chips (there is no chat-message reference kind), key `scope:<projectId>:<messageId>`. The requests service's `incomplete-request` and evidence refusals pass through.
- "Similar topic never attaches" is the routing skill's rule (agent judgement); code only checks that the attach target is a change of the project and that every evidence quote occurs in the message.
- Every tool takes `messageId` and refuses a message that is not a user message of the bound project with `message-not-found`.

### D11. List read with fixed queries
`listMessages(projectId, { cursor?, limit })` (default 50, max 100) reads one page ordered by `(seq desc)` with a keyset cursor (opaque base64url of `seq`), one batch query for references and widgets (one table `orchestrator_chat_refs` with a `role` column `chip` or `widget`), and `RoutingLog.list` (at most two queries): four store queries whatever the page size. `invalid-page` for a limit outside 1–100. Each entry has the message, its references and widgets and its routing record (`undefined` for orchestrator messages). A `chat.message-posted` event (messageId) is published after each stored message, so a `query.live` can follow (`ui-chat`).

### D12. Lifetime
No construction cycle: the service depends on a `ConversationLink` (late-bound `ConversationPort`; before it is filled, submissions are no-ops and messages stay pending until `start()` submits them); the tool registry and tool calls resolve without the harness. An app start step `startOrchestrator(scope)` (next to `startEffects`) opens the runtime, fills the link, then runs `service.start()`. The composition root binds `OrchestratorToken` as an app-scoped singleton; the start step opens the harness (`openNodeSqliteStorage(join(dataDir, "orchestrator.db"), { prefix: "pi_" })`), `harness.resume()`, re-submit pending top-level messages and route pending thread replies; close the harness then the storage on dispose. Event subscriptions (relays and notices) are registered in the same binding and released on dispose. Tests open it on a `createTestStore` file with the faux model.

### D13. pi-durable gets its own SQLite file
Found in apply (Task 7): pi-durable (`node:sqlite`) holds `BEGIN IMMEDIATE` across the awaits of a commit, while the app store (`bun:sqlite`) waits for the lock synchronously on the same thread, so an app write during a harness commit blocks the thread until `busy_timeout` and fails with `SQLITE_BUSY`; the reverse direction blocks too. A yield heuristic covered only some call sites, and tool calls and hooks write app tables inside harness phases. Decision (user, 2026-12-15): pi-durable uses `<dataDir>/orchestrator.db` (prefix `pi_` kept). No join or transaction spans both files: conversations, messages, routing and requests are linked by ids stored in app tables. Cost: one more file to back up. Alternatives rejected: a process-wide write mutex around both drivers (every transaction of both sides must be wrapped; easy to miss) and keeping the yield heuristic (unsafe for Tasks 8–9). `afterHarnessCommits` is removed.

## Risks / Trade-offs

- [pi-durable is experimental and its API may change] → All pi-durable code under `src/runtime/` behind `OrchestratorRuntime`; versions pinned; a contract test runs the runtime against the faux provider.
- [Two SQLite drivers on one thread] → Separate files (D13); no cross-file transaction is needed because every link is an id stored on the app side.
- [Model never calls `route_message`] → `onYield` nudge once, then the application records `reply` (D8); the invariant is code, not prompt.
- [Until `orchestrator-providers` (#194) merges, the orchestrator cannot answer] → Every user message is still stored and thread replies still reach changes; top-level messages show one "orchestrator unavailable" message. Accepted by the user.
- [Relays may flood the chat] → Only the event list in D7 wakes; the skill tells the model to post only when the user must act or can use a result.
- [Two transports for one tool] → Both go through `ToolCalls.call`; no orchestrator logic in the pi-durable tool wrapper.

## Migration Plan

The orchestrator's pi-durable tables live in `<dataDir>/orchestrator.db`, created on first open. New app tables only (`orchestrator_chat_messages`, `orchestrator_chat_refs`, `orchestrator_conversations`, `orchestrator_own_requests`) under migration module `orchestrator`; pi-durable creates its own `pi_` tables on first open. Rollback: drop the module's tables and the `pi_` tables; nothing else references them.

## Open Questions

- None blocking. The real `OrchestratorModelSource` arrives with `orchestrator-providers` (#194).
