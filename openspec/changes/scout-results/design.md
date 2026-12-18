## Context

`dispatch_subagent` (`packages/mcp/src/tools/shaping-agent.ts`, adapter `scoutsOf` in `apps/web/src/lib/server/composition/shaping-agent-adapters.ts`) opens a `scout` pool session with task id `shaping:<id>:scout:<new id>` and enqueues the task as an `instruction`. Nothing records the dispatching session. The session pool keeps a task id across successors (`reopen.ts`). Sessions end through `endSession`, which publishes `session.ended` (`closed`, `exited`, `failed`). Work that must happen after a commit goes through the store outbox (`transact` → `enqueueEffect`, one `EffectDispatcher` bound in `wire-shapings.ts`), following the command atomicity rules (30-platform §7). `read_item` resolves references from the references index, which item sources fill inside the writing unit.

## Goals / Non-Goals

**Goals:**
- A survey aggregate with the lifecycle agreed in `brainstorm.md`, its storage and reads.
- The scout tools, served to role `scout`, bound to the scout's survey through its task id.
- Exactly one result Input per survey, after a restart too, reaching the dispatcher or its successor.

**Non-Goals:**
- Dispatch by the change main agent, and the other subagent tools (#40).
- UI for findings (#56). Prompt text changes.

## Decisions

### D1 Package `@livespec/scouts`, survey keyed by task id
- New workspace package, layout of `@livespec/reviews`: `domain/` (pure), `store/` (migration module `scouts`, tables `scout_survey` and `scout_finding`), `server/` (service, effect handlers, item source), `fakes`/`testing` entries.
- Survey id = the first scout session's id (a `SessionId`). `task_id` is unique, because successors keep the task id and the tools only see their binding's `taskId`.
- Why not on the pool session: brainstorm Alternative A. Why not a Shapings table: scouts serve changes too (#40).

### D2 Lifecycle as a union
- `SurveyState = { kind: "open" } | { kind: "submitted"; result; closedAt } | { kind: "abandoned"; closedAt }` (D4 of ddd-standards); one abandon cause today, so no reason field.
- Pure deciders: `recordFindings(survey, items)` → per-item results, or `survey-closed`; `submit(survey, result)` → transition, or `survey-closed` (`already submitted` / `abandoned`); `abandon(survey)` → transition, or no-op when the survey is closed.
- Each command runs in one `transact` unit (R1): it writes the survey, bumps its `version`, records `scouts.changed` and, on a terminal transition, enqueues the outbox effects (R4).

### D3 Finding and result shapes
- Finding: `{ text, files, evidence }`. `text` is 1 to 2000 characters and not blank. `files` is 1 to 20 `{ path, line? }`. `evidence` is 1 to 20 items of the `record_findings` evidence variant (`file` / `command` / `link`).
- Result: `summary`, 1 to 4000 characters and not blank. `openPoints`, 0 to 20 lines of 1 to 500 characters.
- Batch limit of 50 items, as `record_findings`. The tool schema checks types, lengths and counts (`invalid` for the whole call). The domain checks blanks and returns issues per item, so mixed batches store the valid items (the item-tool rule, 30-platform §2). The domain also checks lengths, for callers other than the tool.

### D4 Delivery through the outbox
- A terminal transition enqueues `scouts.deliver-result` with key `scout-result:<surveyId>`. A submit also enqueues `scouts.close-scout` with key `scout-close:<surveyId>`.
- `deliver-result` handler: resolves the target through the `ParentSessions` port, then enqueues one `signal` Input with idempotency key `scout-result:<surveyId>`. The outbox key and the Input key together give exactly one Input across retries and restarts.
- Target resolution: the latest session of the dispatching session's role on the survey's subject. When that session is `closed` (the subject closed, or it was stopped), or no session is found (including a missing dispatching row), there is no target: the handler logs and finishes (R10a). Otherwise the Input goes to that session, live or `failed`/`exited`: a later replacement moves its unread Inputs (`inputs` › *Unread Inputs move to a replacement session*). This covers a parent replaced by a new generation and a parent that failed before its replacement. It refines brainstorm's "latest live session".
- `close-scout` handler: closes every non-closed session of the survey's task through the pool. An already closed session counts as done. This also covers a crash between submit and close: the effect runs again after restart and closes the resumed scout.
- Input text: a fixed header naming the survey reference and its state, then the summary and open points (or "stopped without a result"), then the number of findings. Scout-written text sits in a data block with source `scout-result`, rendered with `renderDataBlock`, which `@livespec/prompts` now exports.
- Class `signal`: it wakes the parent, and `acknowledge_message` acknowledges only `instruction`s, which stay the user's messages.
- The scouts service wakes the dispatcher. The composition root wakes the effects dispatcher on `scouts.changed`, as it does on `reviews.changed`.

### D5 Abandon detection (R7)
- Composition root subscribes to `session.ended` (every reason). For a `scout` session it calls `scouts.reconcile(taskId)`. That abandons the open survey when the `ScoutSessions` port reports no session of the task in `pending`, `starting`, `idle` or `running`.
- Recovery for missed events: at app start, after the effects dispatcher starts and before the pool is built, `scouts.reconcileOpen()` runs `reconcile` for every open survey. The pool's recovery runs later, when the MCP origin is set; failures it causes arrive through the subscription, which already exists.
- Race fix in the pool (`session-pool` delta): `failAndReopen` stores the successor before it ends the `starting` session, and ends it even when `reopen` answers `unavailable`. Without that, `session.ended` would find no live session of the task. This is the only path that opens a successor for a subagent; launch failures, agent exits and failed resumes end the task.

### D6 Survey opened at dispatch (R5)
- `scoutsOf.start`: `pool.open` → `scouts.open({ id: scout session id, taskId, projectId, subject, dispatcher: caller, task })` → enqueue the task.
- If the survey cannot be stored, the scout session is closed and the failure is returned, as the current enqueue failure path does.
- `open` is idempotent by task id.

### D7 Tool ports and checks
- `createScoutTools(ports)` in `@livespec/mcp` with `ScoutAgentPorts = { surveys: ScoutSurveys }`, defined in `scout-ports.ts`, plus an in-memory fake in `@livespec/mcp/testing`.
- Its state check reads the survey by `binding.taskId` and refuses with the first applying reason:
  - `this session has no survey`
  - `the survey is submitted`
  - `the survey is closed` (abandoned)
- A refusal by the service after the check answers `failed` with the service code, as the Shaping tools do.
- The tools work for Shaping and change subjects alike.

### D8 Readable by reference
- Item source `scoutSurveyItemSource`, on `scouts.changed`, upserts kind `session`, id = survey id, version = survey version.
- Title: first line of the task. Text: the findings (text and files) and the result. State: the survey state.
- `read_item ref:session/<surveyId>@<v>` then answers the parent. Reusing kind `session` avoids a new reference kind (closed list, chips in the UI). No other source indexes `session` today.

### D9 App wiring
- The scout-specific wiring is specified in the `scout-results` requirements *Scout results in the app* and *Scout effects and reconcile in the app*. That wiring covers the tools, the subscription and the reconcile, as `mcp-tools-shaping` does for its tools.
- The `composition-root` *Composition root* requirement gets the four list edits it enumerates: migrations, item sources, effect handlers and dispatcher wake.
- `mcp-server` *MCP package* and `role-prompts` *Prompts package* get their entry-list edits.
- Startup order: the subscription is bound before `startEffects`, and `startScouts` (`reconcileOpen`) runs after `startEffects` and before `startSessions`. No effect handler can build the pool before the subscription exists. Sessions the recovery ends later reach the subscription.

## Risks / Trade-offs

- [Parent's latest session is `closed` while the subject is still open, for example a main session closed by interrupt] → the result is stored, not delivered, and logged. The parent can still find it through `search_project`/`read_item`. Accepted for now; #40 decides main-agent behaviour.
- [A survey stays `open` if a scout hangs without ending] → out of scope. The pool's own timeouts end it, and then reconcile abandons it.
- [`scouts.changed` adds a catalog type] → every exhaustive switch over events needs a case; the typecheck finds them.
- [Reusing reference kind `session` for surveys] → a future session item source must use another id space. The survey id is the first scout session id, so the meaning ("this scout's session") stays coherent.
