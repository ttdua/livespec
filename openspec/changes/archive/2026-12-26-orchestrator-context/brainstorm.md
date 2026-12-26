## Design Summary

**Why.** The orchestrator routes messages from records, yet today it works from a transcript that only grows. On a small model that ends in failed runs; on a large one it costs more with every message, and old status in the transcript misleads it. Each wake should start from what the records say now, at a size set by the model and not by the project's history.

Items marked *(proposed)* were filled in while writing this file and were not discussed before. Everything else was agreed or comes from issue #261.

### A wake starts a fresh context

When the conversation is idle, a wake opens a new context. It holds, in this order:

1. The system part: role prompt, routing skill, tools.
2. Open clarification questions, each with its original message and choices.
3. The recent conversation, word for word from the chat store.
4. The project status snapshot at wake time.
5. Notices that no run has seen yet.
6. The input of the wake.

- Earlier entries stay in storage, but the model no longer sees them.
- A user message that arrives during a run joins that run, as today. No new context is opened under a working run.
- A relay that queues behind a run starts the next run in the same context. That context is still bounded by compaction *(proposed)*.

### Every part is bounded

| Part | Limit | When it does not fit |
|---|---|---|
| Recent conversation | 10 % of the context window and 20 turns | Older messages are left out whole. If the newest message alone is too large, it is shortened and marked *(proposed)*. |
| Status snapshot | 10 % of the context window *(proposed)* | Closed changes go first, then the oldest open items. A line says how many are missing and points to `get_status`. |
| Open questions | The 10 newest *(proposed)* | A line says how many more are open. |

- A turn is one user message and the orchestrator messages after it *(proposed)*.
- The recent conversation includes thread messages, marked with their thread, because the user sees one chat *(proposed)*. A message that is part of the wake's input is not repeated.
- The snapshot lists open changes, open Shapings, open requests, and changes closed in the last 14 days with id, name and outcome.

### Compaction inside a long run

- The summary is written from records and never by a model call. It holds the open questions, the recent conversation, and the messages of the run that are not routed yet.
- It never holds project status. The model reads status again with `get_status`.
- Thresholds follow the model:
  - background compaction starts from about 50 % of the window;
  - about 25 % of the window is kept as recent context;
  - the room reserved for the answer is `maxTokens` plus a margin, at most 40 % of the window.

### Clarification questions

When no decision fits with confidence, the orchestrator asks one question with 2 to 4 choices. Each choice is one of: send to a change, open a Shaping with a title, add to an open Shaping, or just answer.

```text
You           also limit the login endpoint
              → waiting for your choice

Orchestrator  Where should this go?
              [ Add to per-ip-cap ]  [ Open a Shaping ]  [ Just answer ]
```

- Asking records the message as `reply`, so it still has exactly one routing record. Nothing else happens until the user answers.
- **Button:** the choice routes the original message through the existing user redirect. The model is not involved, except that `Just answer` hands it the message to answer.
- **Typed answer:** the orchestrator may route the original message once more while its question is open. It must name the later user message that answers and quote it, so it cannot settle its own question *(proposed)*. The typed message gets its own `reply` record.
- **Redirect menu:** redirecting the original message also closes its question.
- A question has no expiry. A message has at most one open question *(proposed)*.
- If a choice is refused, for example because the change was merged, the reason is shown and the question stays open with its other choices *(proposed)*.
- After a question is closed its buttons are disabled and the chosen one is marked. A second, different pick is refused *(proposed)*.
- A message handed back by a change can be asked about in the same way *(proposed)*.

### Goals

- The size of a request does not grow with chat history, at 1 message or at 1 000.
- A model with a 32k window handles 1 000 messages without a run failing for compaction.
- Unclear messages are settled by the user, and the open question survives a restart.

### Non-goals

- Standing user instructions (#260) and chat paging (#262).
- Memory that the model writes on its own.
- Deleting old transcript entries from storage.

### What would make this a failure

- A user message, notice or open question is lost because a new context was opened.
- The model acts on a shortened list as if it were complete.

### Specified requirements this change alters

| Capability | Requirement | Change |
|---|---|---|
| `orchestrator` | Only livespec tools; Tools never wait | A ninth tool, `ask_clarification` |
| `orchestrator` | Routing once | One more routing is allowed while the message's question is open and a user message answers it |
| `orchestrator` | Notices | Unseen notices are carried into the new context |
| `orchestrator` | Waking on user messages; Relays | An idle conversation starts its run in a fresh context |
| `orchestrator` | Orchestrator model and effort | Compaction thresholds follow the model |
| `orchestrator` | User redirect | It also closes an open question |
| `ui-chat` | Routing line; Widgets; Chat remote functions | `waiting for your choice`, the choice buttons, and sending a pick |
| `role-prompts` | Shared protocol | It asks every role to call `get_status` at each turn; a status snapshot supplied with the turn now counts as that call |
| `role-prompts` | Core livespec skills | The routing skill covers unclear messages and typed answers |

These requirements stay as they are and limit the solution:

- Every handled user message has one routing record.
- The chat list read runs at most four store queries.
- Project status runs a fixed number of queries whatever the number of closed changes.
- Logs carry ids and codes only.

## Alternatives Considered

### Alternative A: Fresh context at each idle wake

- **Approach**: Start a new context from records at the wake, and use record-based compaction only inside a long run.
- **Pros**:
  - Old status and old chat leave the model's view at every wake.
  - The thresholds are measured on what the model really receives.
  - A trial on the installed pi-durable showed that the model saw only the new context and that the older entries stayed in storage.
- **Cons**:
  - Unseen notices must be carried over explicitly.
  - The provider's prompt cache is reused only for the system part.
- **Why chosen**: See Agreed Approach.

### Alternative B: Replace the messages of every request

- **Approach**: Keep the transcript growing and swap in a built context just before each request is sent.
- **Pros**: The transcript is left alone, and the context can be refreshed on every tool round.
- **Cons**: Compaction thresholds are still computed from the hidden, growing transcript. The tool calls of the current run would have to be merged back by hand.
- **Why not chosen**: Compaction would start for reasons unrelated to the real request size, which is the failure this change removes.

### Alternative C: Change only the compaction summary

- **Approach**: Keep the transcript and supply a summary from records when compaction happens.
- **Pros**: Smallest change.
- **Cons**: Between compactions the context still grows up to the threshold and still holds old status.
- **Why not chosen**: It meets the "no model call" goal but not the correct-routing and flat-cost goals.

## Agreed Approach

Alternative A, with C's record-based summary used inside a long run. It is the only option in which the context the model sees, the size that is measured and the state in the records agree at the start of every wake.

## Key Decisions

- **Buttons and typed answers both settle a question.** Buttons only would leave the question open whenever the user simply types the answer. The price is a narrow exception to "Routing once".
- **The answer reserve is capped at 40 % of the window.** The issue asks for at least `maxTokens`. In the installed pi-ai catalog 187 of 1 666 models list a `maxTokens` at or above their context window, so the uncapped rule would leave no room for input.
- **The question is a record, and asking routes the message `reply`.** The one-routing-record rule then holds while the user decides, also across a restart.
- **Status is never summarised.** It is either fresh in the snapshot or read again with `get_status`.
- **Shortened lists say so.** The model is told what is missing and how to read it.

## Open Questions

None that need the user. Left to `design.md`:

- How a backlog of long unhandled messages, for example after the model was unavailable, is handed over on a 32k window.
- How the chat list shows question state within its four-query budget.
- How tokens are estimated when a message is not in English.
