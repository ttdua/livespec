# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `orchestrator`
**Iteration**: `2`
**Applied at**: `2026-12-15 20:10`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review by `superspec.task-reviewer` with the `requesting-code-review` rubric)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.orchestrator`
- **Worktree branch**: `orchestrator`
- **Feature branch**: `change/orchestrator`
- **Base branch**: `main`

---

## Commits

- **Range**: `f345c153..cfbca269` (this receipt commit follows)
- **Count**: `35` (including 2 lane merges and the tasks.md tick commits)

---

## Tasks

- **Completed**: `39 of 39` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- Domain event / bindings (Task 1): `packages/usage/src/store/facts-projector.ts` gained one case for `chat.message-posted` (event switch exhaustiveness); no contract shape change.
- `recordInUnit` / `redirectInUnit` (Task 2, public): unchanged shape; `InputsUnit` re-exported from `routing-log.ts` (no `index.ts` edit needed).
- `ChatStore` (Task 3, internal): `recordWake` and `wakes` column; `conversationOf` returns `{ conversationId, wakes }`; `pendingThreadReplies` returns all thread user messages (service filters routed); refs PK `(project_id, message_id, role, position)`; `markSubmitted` only raises; insert lookup inside the transaction.
- Ports (Task 4, internal): narrowed return shapes (`OpenUnit`, `WaitingRequest`); `ConversationPort.submitMessage` owner of `markSubmitted` is the runtime; workspace deps `@livespec/changes`, `@livespec/requests`, `@livespec/shapings` for types.
- Tools (Task 5): `createOrchestratorTools(deps: OrchestratorDeps)`; tool results are small JSON views; `domain/target.ts` parses change/Shaping references; ports `ForwardRouting` renamed `RoutingStep`.
- Runtime core (Task 6, internal): `fauxModelSource` returns `{ source, faux, unavailable }`; `ProjectDoc` conversation document; `./server` re-exports the runtime; schema-invalid tool calls are refused by pi-durable before dispatch and are not audited (spec "Tool bindings" and design D5 clarified).
- pi-durable file (Task 7b, user decision): pi-durable uses its own file `<dataDir>/orchestrator.db` (design D13); runtime dep `storePath` → `piDbPath`; `afterHarnessCommits` removed; `recordWake` after the first admitted submit.
- Routing invariant (Task 8, internal): nudge via `hookTask(RouteNudge)` writing `livespec.route-nudge`; failed-run messages from `runFailure.inputs`; watcher uses `observeDoc`; reconcile also routes orphaned submitted messages on idle conversations (design D8 ruling); `ChatStore.submittedMessages`.
- Relays (Task 9): `subscribeOrchestratorEvents(bus, { chat, conversation, logger })`; `ConversationPort.relay(p, { requestId, text, notice })`, `notice(p, { eventId, type, ids })`; second migration `orchestrator_pending_scope_decisions` and three `ChatStore` methods for the race-free own scope-decision filter (plan Contracts updated).
- Wiring (Task 10): migrations renamed to `202612260000_orchestrator_create_tables` / `202612260001_orchestrator_pending_scope_decisions` (unreleased names sorted before already-applied migrations); runtime holder `{ open(); close() }`; exported `OrchestratorDepsToken`; optional `AppAdapters.orchestratorDbPath`; tests under `tests/web/composition/`.
- Final fixes: per-file epoch in `ProjectDoc`; keys `orch:<epoch>:<conv>:<task>` and `run-failed:<epoch>:<conv>:<task>`; `submittedMessages` includes submitted thread replies; `ChatStore.clearPendingScopeDecisions` called in `service.start()`; `MODEL_UNAVAILABLE_REASONS` as-const array.

---

- Iteration 2 (deferred review items, user decision): `ChatStore` gains `rememberUndelivered`, `undelivered`, `forgetUndelivered`, `recordRedeliveryFailure`; `markHandedBack` is conditional and stores the reason; `pendingSubmissions` includes handed-back thread replies; `ShapingsPort.holdsMessage(projectId, shapingId, messageId)`; migrations `202612260002_orchestrator_hand_back_reason` and `202612260003_orchestrator_undelivered_events` (with `attempts`); failure message key `run-failed:<projectId>:<oldest unrouted messageId>` shared by the run watch and the orphan sweep (epoch dropped from this key).

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `orchestrator--task-1` | `f345c153..e3c51a6c` | approved | `e22b20c2` |
| 2 | `orchestrator--task-2` | `f345c153..e9c29282` | approved | `dfdcc0bf` |
| 3 | sequential | `8eb98753..12eb6e7e` | approved after 1 fix round | — |
| 4 | sequential | `8da1cc55..3fa02fb2` | approved | — |
| 5 | sequential | `7623f433..c26f9241` | approved | — |
| 6 | sequential | `818cf3e3..1adf2d33` | approved | — |
| 7 | sequential | `71da736a..7337d394` (incl. 7b `ee49d923..7337d394`) | approved | — |
| 8 | sequential | `70c91b20..cebddd74` | approved after 1 fix round | — |
| 9 | sequential | `3a9469b9..bde942b2` | approved | — |
| 10 | sequential | `409e7f4f..3724a6ac` | approved | — |
| final | sequential | `3815a60b..b66aacc2` | final review Needs fixes → fix wave approved | — |
| iter 2 | sequential | `36aa3924..cfbca269` | Needs fixes → fix approved | — |

---

## Next step

Run `/opsx-verify`. Scale and package-seam debts are tracked in #210 (`orchestrator-hardening`); providers in #194.
