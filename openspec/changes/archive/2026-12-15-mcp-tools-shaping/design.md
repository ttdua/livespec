## Context

`@livespec/mcp` (#38) owns the tool registry, the session tokens, the dispatcher (`unavailable` → `invalid` → `refused` → handler) and the shared read tools, wired in `apps/web/src/lib/server/composition/wire-mcp.ts`. Its root entry must stay transport-free (no `kysely`, `bun:sqlite`, `@livespec/store`, MCP SDK), so tools reach other modules through structural ports (`StatusReader`, `ProjectForge`, `ReferenceReader`) bound by the composition root.

The writes the six tools need already exist, with gaps:

| Tool | Existing owner | Gap |
|---|---|---|
| `record_findings` | `ShapingsService.recordFindings` (all-or-nothing batch) | 30-platform §2 answers each item on its own |
| `submit_shaping_brief` | `ShapingsService.submitBrief` | brief key `amendments[].changeId` is a forbidden scope key |
| `ask_question` | `RequestsService.open` (kind `question`) | the requests rules refuse a question with a Shaping subject (`invalid-subject`) |
| `dispatch_subagent` | `SessionPool.open` + `enqueue` | the scout's working directory is the caller's, which the pool does not expose |
| `acknowledge_message` | `InputQueue.acknowledge(id)` | no line stored; the agent never sees input ids |
| `report_progress` | none | no timeline row |

`ToolArgs` still admits `v.object`/`v.looseObject` (carry-over from the `mcp-server` verify).

## Goals / Non-Goals

**Goals:**
- Six tools for role `shaping`, with one state check rule and results agents can act on.
- Strict tool arguments enforced at registration.
- `progress` timeline row, acknowledgement line, Shaping signals from open requests.

**Non-Goals:**
- Scout tools (`record_scout_findings`, `submit_scout_result`) and returning a scout's result to its dispatcher: `scout-results` #196. Until it lands, a scout started here has only the shared read tools.
- Persisting the Shaping review request and answering it (the composition keeps `statelessShapingReviews`): `shaping-review-requests` #195 (with the #165 decision); the review dialog is #53.
- A limit on concurrent scouts per Shaping; the session pool's slots already bound running sessions.
- Showing the acknowledgement line or progress rows in the UI (`ui-chat` #52, `ui-timelines` #56).

## Decisions

### D1. Tools in `@livespec/mcp`, one port bundle, adapters in the composition root
`packages/mcp/src/tools/shaping-agent.ts` exports `createShapingAgentTools(ports)`, the same pattern as `createSharedReadTools`. Ports (`packages/mcp/src/shaping-ports.ts`, exported from the root) speak plain data and `Result`: `ShapingStates.read(shapingId)`, `ShapingWrites.recordFindings / submitBrief / recordProgress`, `ShapingQuestions.ask`, `ScoutSessions.start`, `MessageAcknowledgements.acknowledgeNext`. Their in-memory fakes go to `@livespec/mcp/testing`. Adapters live in `apps/web/src/lib/server/composition/shaping-agent-adapters.ts` over `ShapingsToken`, `RequestsToken`, `SessionPoolToken`, the session repository and `InputQueueToken`.
Why not import `@livespec/shapings` from `@livespec/mcp`: its root entry carries the SQLite repository, which breaks the transport-free guard; ports keep `mcp` free of every workflow module, as `mcp-tools-change` will need too.

### D2. One state check for every Shaping tool
Each tool's `check` reads the bound Shaping through `ShapingStates` and refuses before the handler:
- subject not a Shaping → `this session is not bound to a Shaping`; unknown id → `the shaping was not found`;
- queued → `the shaping is queued`; approved or declined → `the shaping is closed`;
- in review → `the brief is in review`, for `record_findings`, `ask_question`, `submit_shaping_brief` and `dispatch_subagent` only.
`acknowledge_message` and `report_progress` pass while in review. The services still re-check inside their transaction; a race that slips past `check` comes back as `failed` with the service's code (`brief-in-review`, `shaping-closed`, …). The rule mirrors `checkRecording` of `@livespec/shapings`; a repository test feeds both the same stages so they cannot drift.

### D3. Failures carry their issues in the message
The dispatcher's `failed` result has a code and a message only. Tools whose service refuses with issues (`invalid-brief`, `invalid-shaping`, `incomplete-request`, `unresolved-evidence`) put them in the message as `path: message; …` (missing fields or unresolved references listed by name), so the agent can fix and resend. No change to the dispatcher contract.

### D4. Tool argument schemas check shape, services check content
Valibot schemas are strict at every depth, require every key the domain type requires, and check types, list bounds (findings 1–50, candidates 2–4, evidence 1–20) and single-line text bounds. Content rules (base-name pattern, `covers` inside the sources, dependency cycles, `noChangeReason` exactly when no change) stay in the Shapings and Requests validators, so they have one source. A missing required key or a wrong type is `invalid` from the schema; a key present with invalid content (blank text, bad base name, missing `noChangeReason`) is `failed` `invalid-brief` from the validator; neither stores anything. Tool-level single-line bounds give `invalid`; blank-after-trim text reaches the owning service, which refuses it with its own code.

### D5. `record_findings` answers per item
The tool asks `ShapingWrites.findingIssues(item)` for each finding (the composition binds it to `validateFindings([item])` of `@livespec/shapings`, a pure function, so the rules keep one source), sends the valid ones to `ShapingWrites.recordFindings` in one call (one transaction, one `findings-recorded` row), and returns `{ recorded: [index…], rejected: [{ index, issues }] }` with issue paths relative to the item (`rejected`, not `refused`, so it is not confused with the dispatcher outcome). All rejected → no write call, result still `ok`. A service refusal for the batch (state race) → `failed`.
Why not change `recordFindings` to partial acceptance: the merged `shaping` spec makes it all-or-nothing and tests it; per-item answering is a tool concern (30-platform §2).

### D6. Brief arguments mirror the brief, with `change` for amendments
`submit_shaping_brief` takes `{ decisions, changes, amendments, noChangeReason? }`. An amendment names its change with `change` (a change id) instead of `changeId`, which the registry refuses as a scope key; the adapter maps it back. `dependsOn` items are `{ proposed: index }` or `{ change: id }`, as in the brief. Result: `{ round, requestId }`.

### D7. `ask_question` opens a non-blocking question
Arguments: `question` (one line, ≤ 300), `whyNow`, `candidates` (2–4 of `{ label, consequence, recommended? }`), `evidence` (1–20 reference texts), `ifLater` (what happens until the user answers). The adapter opens `{ kind: "question", subject: { kind: "shaping", shapingId }, asker: sessionId, content: { ask, whyNow, evidence, options (ids `a`–`d` in order), ifNotAnswered: { blocking: false, onLater: ifLater } } }`. Reference texts are parsed with `parseReference`; a bad one is `failed` `invalid-reference` naming its index. No own-answer flag: a key containing "answer" is refused by the registry. Result: `{ requestId }`. The answer reaches the session as an `answer` Input (requests spec). This needs D13.

### D8. `dispatch_subagent` starts a scout in the caller's directory
Arguments: `{ task }` (1–4000 chars); there is no role argument (`role` is a forbidden key and the Shaping agent starts scouts only). The adapter reads the caller's session record (`cwd`, Shaping pin) from the session repository, opens a `scout` session for the same Shaping with `work: { kind: "scout" }`, the caller's `cwd` and pack, task id `shaping:<id>:scout:<id from the IdGenerator>`, then enqueues the task as one `instruction` Input with key `scout-task:<scout session id>`. Result: `{ sessionId }`. A caller record that is missing → `failed` `session-not-found`.

### D9. Acknowledgement: the session's oldest unacknowledged instruction
Agents receive Input text without ids, so `acknowledge_message({ line })` maps to `InputQueue.acknowledgeNext(sessionId, line)`: the oldest (by position) `instruction` of that session in state `delivered` or `read` becomes `acknowledged` with the line stored. None → `nothing-to-acknowledge`. The line (1–200 chars, one line) is a new nullable column `ack_line` on `inputs` (additive migration `inputs_ack_line`) and appears on `Input` reads as `ackLine`. `acknowledge(id)` keeps its behaviour and stores no line.

### D10. `progress` row without a new event
`recordProgress(id, text, actor)` validates text (1–200 chars, one line, else `invalid-shaping` at `text`), allows queued → `shaping-queued`, closed → `shaping-closed`, review allowed, appends a `progress` row with the text as detail and bumps the Shapings version in one transaction. It publishes no event: `shaping.step-recorded` lists a closed set of steps in the domain-contracts catalog, and live screens already follow the Shapings version. The row reuses the existing `detail` column; no migration, but the store's closed step-kind list (`packages/shapings/src/store/rows.ts`, `STEP_KINDS`) gains `progress`, or reads would reject the row.

### D11. Strict arguments at registration
`ToolArgs` narrows to `v.StrictObjectSchema`, and `register` also walks the generated JSON Schema (properties, items, unions) and refuses any `type: "object"` node without `additionalProperties: false`, so a nested `v.object` is caught at run time too (JS callers, casts).

### D12. Shaping signals from open requests
The composition replaces `noShapingSignals` with an adapter over `RequestsService.listWaiting(projectId)`: the Shaping ids of open requests with a Shaping subject that do not await a revision. One call per `listShapings`, as the shaping spec requires.

### D13. A question may be about a Shaping
`subjectProblem` (`packages/requests/src/domain/validate-request.ts`) accepts kind `question` with a Shaping subject and no origin; every other kind keeps its rule (gates and Stuck still need a change, the Shaping review a Shaping). A Shaping has no phase, so there is no origin to check. Why not a change subject or a new kind: the question is about the Shaping, and a new kind would need a catalog and UI change for the same dialog.

### D14. Laziness and cost
`shapingAgentPortsOf(r)` resolves the services inside each method, so building the tool registry starts neither the session pool nor the Shapings service. Each state check reads `ShapingsService.get`, which also asks the signals port once (one `listWaiting` query); accepted for an agent call rate, and the check stays one service read.

## Risks / Trade-offs

- [The review request stays stateless] → the brief is stored and the Shaping reads `waiting-for-you`, but no request row exists until #195; tracked there.
- [Scouts cannot report back] → `dispatch_subagent` starts a working scout whose result stays in its session activity until #196.
- [`check` and service guards could drift] → a repository test runs every stage through both (D2).
- [A per-item retry duplicates findings] → findings have no key; the agent is told in the result which indexes were stored, and the prompt asks to resend only refused ones.
- [A crash between opening the scout and enqueueing its task] → the scout session exists without a task; a retried call opens a new scout. Accepted: rare, costs one idle session, and joining the pool and the Input queue in one transaction is the subject of #165.
- [`acknowledgeNext` acknowledges a message the agent has not reached yet] → it picks only delivered or read Inputs, oldest first, which matches the order the agent received them.
