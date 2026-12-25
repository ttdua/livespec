## 1. Recently closed changes read

Blocked by: none

- [x] 1.1 `packages/changes`: `ChangeRepository.closedSince(projectId, since)`, filtered and ordered in SQL, in `store/change-repository.ts` and `tests/fakes/repository.ts`, covered by the repository contract
- [x] 1.2 `ChangesService.listClosedSince(projectId, since)` in `server/reads.ts` and `server/changes-service.ts`, traced like `listOpenChanges`, with a query-count test

## 2. Prompt texts

Blocked by: none

- [x] 2.1 `packages/prompts`: the protocol line on `project-status` (`role/protocol.ts`), the orchestrator's channels (`role/roles.ts`) and the routing skill on unclear messages, typed answers and shortened texts (`core-skills/routing.ts`)
- [x] 2.2 `PROMPT_SET_VERSION` 5 with its recorded fingerprint
- [x] 2.3 The tool table of `docs/design/workbench/30-platform.md` lists `ask_clarification`

## 3. Pure rules: budgets, selection and questions

Blocked by: none

- [x] 3.1 `domain/context-budget.ts`: shares, `estimateTokens`, `densityOf`, `shorten`, `compactionFor`
- [x] 3.2 `domain/recent-conversation.ts`: turns and size limit
- [x] 3.3 `domain/status-snapshot.ts`: which open and closed items fit
- [x] 3.4 `domain/clarification.ts`: redirect targets as choices, equality, the open rule

## 4. Questions in the store and their settlement

Blocked by: 3

- [x] 4.1 Migration `202701080000_orchestrator_clarifications`, table types, `ChatMessage.question` and `ChatMessage.clarifiedAttempt`
- [x] 4.2 `ChatStore` question methods in SQLite and memory, covered by the repository contract
- [x] 4.3 `server/ask-question.ts`, `claim.ts`, `complete-claim.ts` and `answer-question.ts`; `server/message-lock.ts` around every operation that routes a message
- [x] 4.4 `redirectMessage` settles an open question; `answerQuestion` and `askClarification` on the service

## 5. Orchestrator tools and chat list

Blocked by: 4

- [x] 5.1 Tool `ask_clarification`; the tool lists in tests name nine tools
- [x] 5.2 `route_message` with `answeredBy`
- [x] 5.3 `listMessages` entries carry `waiting` and `question` within four store queries

## 6. Facts for the context

Blocked by: 1, 4

- [x] 6.1 `openedAt` on `OpenUnit` and `WaitingRequest`, `ChangesPort.listClosedSince`, adapters in `apps/web`; `get_status` output unchanged
- [x] 6.2 `server/context-facts.ts`: `statusSnapshot` and `conversationFacts` on the service

## 7. Fresh context at a wake

Blocked by: 5, 6

- [x] 7.1 `runtime/model-limits.ts` and compaction thresholds set at each wake
- [x] 7.2 `runtime/context-sections.ts`: the text of each part within its share
- [x] 7.3 `runtime/notices.ts` and `runtime/wake-context.ts`: unseen notices and the context entry
- [x] 7.4 `runtime/wake.ts` opens the context before the first input of an idle conversation and shortens inputs

## 8. Limits inside a run

Blocked by: 2, 7

- [ ] 8.1 `runtime/result-limit.ts`: `afterTool` hook that shortens tool results and error texts
- [ ] 8.2 `runtime/compaction-hook.ts`: summary from records, never a model call
- [ ] 8.3 Long-run tests: 1 000 messages, backlog, size of the system part

## 9. Questions in the chat

Blocked by: 5

- [ ] 9.1 Views, routing line, redirect options and labels in `features/chat/domain`
- [ ] 9.2 `answerQuestion` remote command, service and optimistic update
- [ ] 9.3 `QuestionChoices.svelte` in the message item
- [ ] 9.4 Fixture support for questions and `mergeAfter`
- [ ] 9.5 Journeys and technical checks with their recorded cache

## 10. Whole-change gate

Blocked by: 1, 2, 3, 4, 5, 6, 7, 8, 9

- [ ] 10.1 `task check` passes, and both browser groups replay
