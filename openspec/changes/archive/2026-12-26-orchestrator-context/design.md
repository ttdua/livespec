## Context

`brainstorm.md` holds the agreed behaviour and the alternatives. This document records how it is built.

Current state, from the code:

- `createWake` (`runtime/wake.ts`) configures the model and submits each pending message as an input. It holds a lock per project, which relays and notices also take (`wakeWith`, `withConversation`).
- `openOrchestratorHarness` passes no compaction settings, so pi-durable's defaults apply.
- `bridgeTool` (`runtime/tool-bridge.ts`) returns the whole tool result; pi-durable cuts it at 50 KB.
- Whether a message is handed back is derived: its mark holds an attempt number and counts only while that number is the message's current routing attempt (`isHandedBack`).
- `routed_attempt` on the message row is a marker that can lag behind the routing log but never lead it.
- `listMessages` uses all four store queries its budget allows.

Checked on the installed pi-durable 1.8.0 with throwaway scripts:

| Question | Result |
|---|---|
| Does an entry written with `head: "self"` hide older entries? | Yes. The model saw only the new entry and the input, and storage kept the old entries. |
| Does a `beforeCompact` summary avoid the model call? | Yes, 0 summary calls in a run of 16 requests. |
| What if the hook throws? | pi-durable falls back to a **model-written summary** (3 calls in the same run). |
| How large can one tool result be? | About 50 KB, which is about 15 000 estimated tokens. |

Constraints: `src/domain/` is pure and imports only `@livespec/contracts` and `@livespec/references`; only `src/runtime/` imports pi-durable; modules do not read each other's tables; logs carry ids, counts and codes only.

## Goals / Non-Goals

**Goals:**
- On a context window of 32 000 tokens or more, every request stays at or below the model's blocking threshold, unless one single model message is larger than 10 % of the window, or a later text is denser than the texts of the wake (D4).
- No compaction makes a model call, also when a store read fails.
- A question needs no separate "close" write that could be lost in a crash.

**Non-Goals:**
- Guaranteed limits below 32 000 tokens. The system prompt and tool schemas alone take a large share there. The same shares apply, without a promise.
- Notes (#260) and chat paging (#262).
- Pruning `orchestrator.db`.

## Decisions

### D1. The fresh context is one `head: "self"` entry written at the wake

Under the wake lock, before the first input is submitted, `openWakeContext` builds the text and writes one entry of kind `livespec.wake-context`. The write happens in a commit that first reads `LiveDoc`: when a run is active it writes nothing and the input joins that run.

- The entry and the input are two commits, because pi-durable allows one admission per commit. A crash between them leaves an unused context, and the next wake writes a new one.
- A run can end between the check and the submission of an input that was to join it. That input then starts a run in the old context, which is still bounded by compaction. The window is a few milliseconds, and closing it would need the entry and the input in one commit.
- When the records cannot be read, the wake fails before anything is submitted. The messages stay pending for the next wake or start, as with any other store failure.
- A background compaction still in flight settles as `stale`, because its cut lies before the new head.
- `Conversation.reset()` was not used: when the conversation is busy it queues and ends the current run, and its entry carries no data.

### D2. Unseen notices are found in the transcript

A notice is unseen until a request that held it was answered. The raw history is read backwards to the newest wake-context entry, because a compaction can hide that entry from the active context but never removes it. A request held a notice when, at that point, the notice entry was still in the active context, or the wake-context entry or the compaction summary before the request showed it.

- The wake-context entry stores in `data` which notices it showed and which it left out. The ones left out lead the next context.
- A compaction summary cannot store data of its own. Each notice line therefore carries its event id, and a notice whose id is missing from the summary text stays unseen.
- A notice can also wait in pi-durable's inbox while the conversation is idle, for example after an aborted run. The context reads the inbox first and the history after it, and shows a notice found in both once.
- Notices take the wake lock, so none can land between the read and the write.

### D3. Budgets are shares of the context window, in one pure module

`domain/context-budget.ts` owns every number:

| Part | Share of the window |
|---|---|
| Open questions | 5 % |
| Recent conversation | 10 %, and at most 20 turns |
| Project status | 10 % |
| Unseen notices | 5 % |
| One user message as input | 10 % |
| One tool result | 10 % |
| All results of one tool round | 15 % |
| Compaction summary, all parts | 20 % |

Why the shares hold, in percent of a 32 000-token window. The system prompt and tool schemas are 3 649 tokens with the ninth tool and the new skill text, and a test keeps them at or below 12 % (3 840). `K` is the recent context that a compaction keeps (D5).

| Request | Largest sum | Limit |
|---|---|---|
| Nothing to cut yet | system 12 + context parts 30 + entries below `K` | 42 + `K` |
| After a cut | system 12 + summary 20 + `K` + the entry that crosses `K`, 10 | 42 + `K` |
| After a cut before the last round | system 12 + summary 20 + model message 10 + round 15 | 57 |

The blocking threshold is at least 60 %, and `K` is always at least 45 % below it, so all three fit. The rows bound a request right after a compaction. Before one, a request may grow up to the threshold itself; the largest one measured with a backlog was 19 157 of 19 200. The one thing the application does not control is the length of a single model message, hence the exception in the goal.

- Tool results are shortened in an `afterTool` hook, which also sees the error results pi-durable writes itself. The text of those is in `diagnostics`, so the hook shortens output and diagnostics within one budget. It divides the round share by the number of calls in the round, read from `LiveDoc.tools`.
- pi-durable places queued user messages one per tool round, so a backlog adds one input at a time and compaction runs in between.
- A shortened text keeps its start and its end around a marker with the number of characters left out. Forwarding reads the chat store, so a change still receives the full text.

### D4. Token estimate

`estimateTokens` counts one token per 3.5 ASCII characters and one per other character. pi-ai's estimate uses 3.5 for all text, which is too low for Vietnamese or Chinese. The estimate is never below pi-ai's, so a budget that fits here also fits there. After the first answer pi-durable uses the provider's measured usage.

pi-durable itself keeps using 3.5 characters per token for what it keeps in a compaction and for messages newer than the last answer. With Chinese text that is too low by a factor of up to 3.5. `densityOf` compares the two estimates for every part of the wake and takes the highest ratio, and D5 corrects both effects with it. The ratio is measured once, at the wake. A run that starts with ASCII text and then reads much Chinese text can exceed the estimate; pi-durable then compacts and retries once when the provider rejects the request.

### D5. Thresholds are set on the conversation by the wake

`compactionFor({ contextWindow, maxTokens }, density)` returns, with `density` 1 for ASCII text:

- `reserveTokens` = the smaller of `maxTokens` + 5 % of the window + 25 % × (1 − 1 / density), and 40 % of the window. The 25 % is one tool round and one input, the most that can be newer than the last answer.
- `keepRecentTokens` = the smaller of 25 % of the window, and the blocking threshold less 45 % of the window. It is below 25 % only for models whose answer room is above 30 %, and never below 15 %. The result is divided by the density.
- `backgroundTokens` = what places the background start at 50 % of the window

The wake already configures the model there, so both change together. The issue names `modelOverrides`; the conversation's own setting has the same effect without rebuilding harness settings whenever a provider is edited. A model that lists no window is treated as 32 000.

### D6. The compaction hook always answers

`beforeCompact` builds the summary in this order: unrouted messages of the run that are being replaced (at most 10 %), unseen notices (5 %), open questions (5 %), and the recent conversation in what is left of 20 %. It never throws and never declines:

- When a read fails it logs the error code and returns a fixed text. The text says that records could not be read and tells the model to call `get_status`.
- Unrouted messages use the text of their transcript entry, which already includes the hand-back reason.

### D7. A question is a chat message plus a row, and its state is derived

- Table `orchestrator_clarifications`, key `(project_id, message_id, attempt)`: the question's chat message id, the choices as JSON, and the settlement: `settled_target` (JSON), `settled_by` (`user` or `orchestrator`) and `settled_done`.
- Column `clarified_attempt` on the message row: the routing attempt the message has once its `reply` is stored.

A question is **open** while the message's routing attempt equals `clarified_attempt`, its current decision is `reply`, and the message is not marked handed back at that attempt. Every way to settle it stores a redirect, also `Just answer`, so the attempt rises, the question closes and a `message.routed` event refreshes every open tab. No separate "close" write exists that a crash could lose.

Order of writes when asking: the question message and its row in one transaction, then the `reply` record.
- A crash in between is repaired by the replay. If the run is lost instead, the existing fallback records `reply`, and the question opens.
- Asking again while the question is open returns it, and so does asking again for the attempt it was stored for.
- The question publishes `chat.message-posted` like every other message, so usage, timelines and forge copies see it.

The question is posted without a thread, so an answer typed in the chat reaches the orchestrator and not a change.

### D8. One settlement path

`redirectMessage` is the only way a user changes a routing, so it also settles questions:

1. It looks for an open question of the message.
2. It claims the question by storing `settled_target`.
3. It redirects, always storing a redirect. A refusal releases the claim, and the question stays open. `store-failed` is not a refusal and keeps the claim. Success sets `settled_done`.

**One message at a time.** Asking, routing, redirecting, picking and the fallback of one message run under one in-memory lock per message, and each reads the state again inside it. The application runs as a single instance, so a lock in memory is enough. This settles a double click, two tabs, a pick beside a typed answer, and `route_message` beside `ask_clarification` in one tool round without a rule for each pair.

**A claim is a commitment.** When a redirect throws or the process stops, the claim stays. Whatever takes the lock next first completes it, and `start()` completes every claim that is left, before it submits pending messages. Releasing it instead could send the message to two places, because a started change receives its Input before the redirect is stored. All keys use the routing attempt, so completing adds nothing twice. The Input key also names the change: when a completed pick is refused because its change closed, the next choice goes to another change at the same attempt, and must not be taken for a replay. It names the change and not the session, because a change can get a new main session. The key of a new Shaping holds a hash of the title for the same reason. In both cases the first target may keep what it got before the stop: the message can then be a source of Shaping `A`, which the user can decline. A claim whose redirect is already stored is marked done, with one exception: `Just answer` stores its redirect before the hand-back mark and the submission, so completing it runs that step again. Only the call that sets the mark submits; when the mark is already there, the message is a pending submission and the next wake or start submits it. At start each claim is completed on its own; a failing one is logged and does not stop the others or the start.

- A typed answer (D9) is completed the same way. Its capability tags and named issues are not stored with the claim, so a Shaping opened by such a repair has no tags, and the message keeps the issues of its current record.
- A typed `reply` is completed without submitting the message again.

`answerQuestion(projectId, questionId, choice)` looks at the row first. A settled question answers the same choice with the stored record and refuses any other, so a late repeat cannot move a message that was redirected since. The chosen button is the choice equal to `settled_target`.

### D9. A typed answer needs proof

`route_message` gains the optional `answeredBy`: a user message of the project posted after the question. With it, the evidence must quote that message. Without it, a message with an open question is refused with `already-routed`, whatever the decision. `command` is refused with it, because a command is not one of the targets a redirect knows. A typed `reply` stores a redirect and is not submitted again, because the running turn answers it. The orchestrator therefore cannot settle its own question.

### D10. The chat list stays at four queries

The page query joins the question row and the hand-back mark of the message asked about. The ids of the messages asked about are added to the one `routing.list` call the list makes today, so whether a question is open comes from the routing log and not from a marker that can lag. A waiting user message is recognised by its own `clarified_attempt`, also when its question is on another page.

### D11. Status snapshot

`statusSnapshot(projectId)` in the service takes the time from the `Clock`, reads the open items like `projectStatus` and adds `ChangesPort.listClosedSince`. `OpenUnit` and `WaitingRequest` gain `openedAt`, so the oldest items can be dropped first; `get_status` does not return it. `@livespec/changes` gains `listClosedSince`, filtered in SQL.

`get_status` does not list closed changes. The line about missing items therefore names `get_status` for open items and `search_project` for closed ones.

### D12. Units

| File in `packages/orchestrator/src` | Responsibility |
|---|---|
| `domain/context-budget.ts` | shares, thresholds, estimate, shortening |
| `domain/recent-conversation.ts` | which messages of a page fit |
| `domain/status-snapshot.ts` | which status items fit |
| `domain/clarification.ts` | choice types, equality, open rule |
| `server/message-lock.ts` | one operation per message at a time |
| `server/claim.ts` | claim, finish or release around a given route |
| `server/ask-question.ts` | validate and store a question |
| `server/complete-claim.ts` | complete what a stop or a store failure left |
| `server/answer-question.ts` | turn a pick into a redirect |
| `server/settled-message.ts` | take the lock and complete a claim before an operation |
| `server/apply-redirect.ts` | send a message to a target and store the redirect |
| `server/store-routing.ts` | store a record or a redirect |
| `server/named-issues.ts` | check named issues against the message |
| `store/question-repository.ts` | the question methods of `ChatStore` |
| `store/message-queries.ts` | message queries both repositories share |
| `server/context-facts.ts` | read status, questions and conversation |
| `runtime/context-sections.ts` | turn selected facts into text blocks |
| `runtime/notices.ts` | find unseen notices |
| `runtime/wake-context.ts` | write the context entry |
| `runtime/result-limit.ts` | shorten tool results |
| `runtime/compaction-hook.ts` | summary from records |

Questions, conversation and status are wrapped with `renderDataBlock`, so the shared protocol treats titles and issue text in them as data.

## Additions to the approved brainstorm

Four points were not in `brainstorm.md` and follow from the 32k goal. They need the reviewer's explicit agreement:

1. User messages, tool results and rounds are shortened for the model (D3).
2. Open questions and unseen notices each take at most 5 % of the window (D3).
3. Recent context after a compaction is below 25 % for models with a large maximum output and for text that is not ASCII (D5).
4. A compaction summary also carries the unseen notices it replaces (D6).

## Risks / Trade-offs

- [The prompt cache is reused only for the system part] → the context is small and bounded, so the cost per wake is flat.
- [A compaction drops the run's tool history, so the model could repeat a command] → its chat messages are in the summary, and repeating a pause or start is refused or changes nothing. Not solved further here.
- [Asking about a handed-back message removes its issue links to the old change] → intended: it is a new routing, and the choice carries the named issues.
- [The estimate is high for some languages] → less history is shown, never too much.
- [A very large tool result is shortened on small models] → the marker tells the model to narrow the read with `read_item` or `search_project`.
- [A pi-durable upgrade changes the fallback for a failing hook] → a test asserts that a failing store read leads to no summary request.
- [A compaction can drop the relay that started a run, because a relay is no chat message and no part of the summary carries it] → the model can finish what it began from its recent context and read `get_status`, but no longer sees which event woke it.
- [A run ends after 20 tool rounds, and a backlog joins one run] → specified before this change and not altered. Messages the model did not reach get the fallback `reply`. In a test with two rounds per message, 10 of 20 were reached.

## Migration Plan

1. Migration `202701080000_orchestrator_clarifications` adds the table, the column and a partial index on open questions. It sorts after the latest migration, `202701070000_shipping_create_shipments`.
2. No data is rewritten. The first wake after the upgrade writes a fresh context, so a long old transcript leaves the model's view at once.
3. Rollback: the previous code ignores the table and the column, and reads the wake-context entry as an ordinary head entry.

## Open Questions

None.
