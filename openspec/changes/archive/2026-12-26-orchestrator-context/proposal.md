## Why

The orchestrator routes from records, but its model works from a transcript that only grows. On a 32k model a run can fail because compaction keeps more than the window allows. On a 1M model every request gets more expensive with history. Compaction also costs a model call and mostly summarises project status, which is stale as soon as a change moves on. Each wake should instead start from what the records say now, at a size set by the model. The same records can then hold a question to the user, which today has no place to live while it waits for an answer.

## What Changes

**Context of a wake**
- From: one transcript per project, sent whole until a model-written summary replaces part of it
- To: an idle conversation starts each run in a fresh context built from records: open questions, recent conversation, project status and unseen notices, each with a size limit
- Reason: correct routing and flat cost on any context window
- Impact: non-breaking; older entries stay in storage

**Compaction**
- From: fixed token counts and a model-written summary
- To: thresholds from the model's own limits and a summary built from records without a model call
- Reason: small models fail and large ones overspend with fixed counts
- Impact: non-breaking

**Unclear messages**
- From: the orchestrator replies, and the user has to find the redirect menu
- To: it asks one question with 2 to 4 choices as buttons; a pick or a typed answer routes the original message
- Reason: the approved chat design (`docs/design/workbench/20-agents.md`, *Unclear*)
- Impact: new tool `ask_clarification`; one narrow exception to "Routing once"

**Size limits on what a run reads**
- From: a tool result of up to 50 KB on every model
- To: tool results and long user messages are shortened to a share of the context window, with a marker
- Reason: a few parallel tool results alone can exceed a 32k window
- Impact: only what the model sees; stored and forwarded text is unchanged

## Capabilities

### New Capabilities

None. The behaviour belongs to capabilities that exist.

### Modified Capabilities

- `orchestrator`: fresh context per wake, size limits, record-based compaction, clarification questions, a ninth tool, user redirects while a question is open, and questions in the chat list
- `ui-chat`: choice buttons under a question, `waiting for your choice` on the routing line, and the remote function that sends a pick
- `role-prompts`: a project status supplied with the turn counts as the `get_status` call; the routing skill covers unclear messages and typed answers
- `change-lifecycle`: a read of the changes closed since a given time

No scenario of an existing requirement is dropped.

## Impact

- **`packages/orchestrator`**: domain (budgets, questions), store (one migration), server (tool, settlement, status snapshot), runtime (wake context, compaction hook, tool bridge)
- **`packages/changes`**: one repository read and one service read
- **`packages/prompts`**: protocol and routing skill texts, prompt set version 5
- **`apps/web`**: chat feature, composition adapters, dev fixture
- **Docs**: tool table in `docs/design/workbench/30-platform.md`
- **Dependencies**: none added. `@earendil-works/pi-durable` stays at 1.8.0
- **Follow-up**: #260 (`orchestrator-notes`) adds its notes as another part of the wake context
