# Shaping Agent Tools Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`mcp-tools-shaping`, `mcp-server`, `shaping`, `inputs`, `requests`) and `design.md`.

**Goal:** Give Shaping sessions their six livespec MCP tools, backed by the Shapings, Requests, session pool and Input queue services, with strict tool arguments.

**Architecture:** Tools live in `@livespec/mcp` behind structural ports (design D1) so the root entry stays transport-free; the composition root binds the ports to the real services. Two merged capabilities grow a small command each: `shapings.recordProgress` (a `progress` timeline row) and `inputs.acknowledgeNext` (an acknowledgement line stored with the Input). The registry refuses non-strict argument schemas.

**Tech Stack:** Bun, TypeScript, Valibot 1.6 + `@valibot/to-json-schema`, Kysely on SQLite, `bun:test`.

## Global Constraints

- Bun only; exact versions; no new dependency.
- Follow `coding-standards`, `ddd-standards`; domain modules stay pure (repository guards in `tests/repo/*-guard.test.ts`).
- `@livespec/mcp` root entry imports no `kysely`, `bun:sqlite`, `@livespec/store`, MCP SDK, and (new) no `@livespec/shapings`, `@livespec/requests`, `@livespec/inputs`, `@livespec/session-pool`.
- No tool argument key may be a scope word (`projectId`, `changeId`, `shapingId`, `sessionId`, `role`, `taskId`, …) or contain `answer`/`approve`/`approval`/`outcome` (mcp-server spec).
- Logs carry ids and codes only, never brief, finding, question, progress or acknowledgement text.
- Lint suppressions need an approved `lint/exceptions.json` entry; ask first.
- `exactOptionalPropertyTypes` is on: optional schema keys use `v.exactOptional`, and optional fields are omitted, never set to `undefined` (for example the scout's `pack` when the caller has none).
- No user-facing UI scenario in this change, so no journey; the `waiting-for-you` status is covered by wire tests.
- Approved at the brainstorm and final gates (AGENTS.md stop rules): the `inputs` migration `202612260000_inputs_ack_line`, the new MCP tool surface, and the `requests` subject rule for questions about a Shaping.

## Review Focus

- A Shaping agent passing an unknown key (for example `projectId`) to a tool must get `invalid`, never reach another project → Task 1 test `unknown key is invalid` plus Task 5 `rejects scope keys` (every tool called with an extra `projectId`).
- A Shaping that becomes closed between the state check and the write must not get a write → Task 5 `State changed after the check` and Task 2 service refusal tests.
- Whitespace-only text (`"   "`) for progress or acknowledgement must be refused by the owning service, not stored blank → Task 2 domain test (`"   "` → `invalid-shaping`), Task 3 `Invalid acknowledgement line`, Task 5 `Invalid line`.
- An agent acknowledging when only an `answer` Input was delivered must not acknowledge the answer → Task 3 `Next instruction acknowledged with a line` (answer stays unchanged).
- A question about a change in the same project must not mark any Shaping `waiting-for-you` → Task 6 `Pending question shows waiting for you`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ToolArgs` (`packages/mcp/src/domain/tool.ts`) | modified | `v.StrictObjectSchema<v.ObjectEntries, v.ErrorMessage<v.StrictObjectIssue> \| undefined>` | yes |
| `ToolRegistrationError` reason for loose schemas | modified | `reason` = `args must refuse unknown keys at <json path>` (path `""` for top level, e.g. `properties.items.items`) | yes |
| `ShapingStepKind` (`packages/shapings/src/domain/shaping.ts`) | modified | adds `"progress"` | yes |
| `decideRecordProgress` (`packages/shapings/src/domain/records.ts`) | new | `(shaping: Shaping, text: string, f: Facts) => Decision` (actor from `f.actor`; no events) | yes (root export) |
| `STEP_KINDS` (`packages/shapings/src/store/rows.ts`) | modified | adds `"progress"` | no |
| `subjectProblem` (`packages/requests/src/domain/validate-request.ts`) | modified | `question` + Shaping subject → `undefined` (no origin needed) | no |
| `ShapingsService.recordProgress` | new | `(id: ShapingId, text: string, actor: Actor) => Async<Shaping, ShapingErrorCode>` | yes |
| `Input.ackLine` (`packages/inputs/src/domain/values.ts`) | modified | `readonly ackLine?: string` | yes |
| `InputErrorCode` | modified | adds `"nothing-to-acknowledge"` | yes |
| `InputRepository.oldestUnacknowledged` | new | `(s: SessionId) => Promise<Input \| undefined>` (instruction, state `delivered` or `read`, lowest position) | no |
| `InputRepository.acknowledge` | modified | `(id: InputId, at: Date, line?: string) => Promise<void>` (sets `ack_line` when given) | no |
| `InputQueue.acknowledgeNext` | new | `(s: SessionId, line: string) => Async<Input, "invalid-input" \| "nothing-to-acknowledge">` | yes |
| migration `202612260000_inputs_ack_line` | new | `alter table inputs add column ack_line text` | yes (file format) |
| `ShapingStateView` (`packages/mcp/src/shaping-ports.ts`) | new | `{ stage: "queued" \| "active" \| "approved" \| "declined"; inReview: boolean }` | yes |
| `ShapingStates` | new | `{ read(id: ShapingId): Promise<ShapingStateView \| undefined> }` | yes |
| `FindingInput` | new | `{ claim: string; status: "confirmed" \| "refuted" \| "unclear"; evidence: readonly ({ kind: "file"; path: string; line: number } \| { kind: "command"; command: string; output: string } \| { kind: "link"; url: string })[] }` | yes |
| `BriefInput` | new | `{ decisions: readonly string[]; changes: readonly { base: string; intent: string; scope: string; outOfScope: string; affected: readonly string[]; constraints: readonly string[]; openQuestions: readonly string[]; priority?: Priority; dependsOn: readonly ({ proposed: number } \| { change: string })[]; tags: readonly string[]; covers: readonly number[] }[]; amendments: readonly { changeId: string; note: string; covers: readonly number[] }[]; noChangeReason?: string }` (the service's raw brief shape) | yes |
| `PortIssue` | new | `{ path: string; message: string }` | yes |
| `PortError` | new | `DomainError<string>` whose `details` may hold `issues: readonly PortIssue[]`, `missing: readonly string[]` or `references: readonly string[]` | yes |
| `ShapingWrites` | new | `{ findingIssues(item: FindingInput): readonly PortIssue[]; recordFindings(id: ShapingId, items: readonly FindingInput[]): Async<void, string>; submitBrief(id: ShapingId, brief: BriefInput): Async<{ round: number; requestId: string }, string>; recordProgress(id: ShapingId, text: string): Async<void, string> }` (writes act as `agent`) | yes |
| `QuestionInput` | new | `{ shapingId: ShapingId; projectId: ProjectId; asker: SessionId; ask: string; whyNow: string; options: readonly { id: string; label: string; consequence: string; recommended: boolean }[]; evidence: readonly Reference[]; onLater: string }` | yes |
| `ShapingQuestions` | new | `{ ask(q: QuestionInput): Async<{ requestId: string }, string> }` (non-blocking `question`, key absent) | yes |
| `ScoutSessions` | new | `{ start(r: { caller: SessionId; projectId: ProjectId; shapingId: ShapingId; task: string }): Async<{ sessionId: SessionId }, string> }` | yes |
| `MessageAcknowledgements` | new | `{ acknowledgeNext(s: SessionId, line: string): Async<{ inputId: string }, string> }` | yes |
| `ShapingAgentPorts` | new | `{ states: ShapingStates; writes: ShapingWrites; questions: ShapingQuestions; scouts: ScoutSessions; acknowledgements: MessageAcknowledgements }` | yes |
| `createShapingAgentTools` | new | `(ports: ShapingAgentPorts) => readonly AnyTool[]` | yes |
| `checkShapingState` (`packages/mcp/src/tools/shaping-state.ts`) | new | `(states: ShapingStates, binding: SessionBinding, opts: { allowInReview: boolean }) => Promise<Result<ShapingId, { message: string }>>` | yes (root export) |
| `createInMemoryShapingAgentPorts` (`@livespec/mcp/testing`) | new | `() => ShapingAgentPorts & { setState(id, view): void; calls: { findings: FindingInput[][]; briefs: BriefInput[]; progress: string[]; questions: QuestionInput[]; scouts: ScoutStart[]; acks: { session: SessionId; line: string }[] }; refuseNext(port: "findings" \| "brief" \| "progress" \| "question" \| "scout" \| "ack", error: PortError): void }` | yes |
| Tool argument schemas | new | see Task 5, step 3 | yes (MCP surface) |
| `ScoutStart`, `FindingEvidenceInput`, `ProposedChangeInput`, `AmendmentInput`, `QuestionOptionInput` | new (apply deviation, internal) | named aliases of the inline shapes above, structure unchanged; `ScoutStart` = the `ScoutSessions.start` argument. Reason: readability and typed fake recordings (`calls.scouts`) | yes (exported names) |
| `shapingAgentPortsOf` (`apps/web/src/lib/server/composition/shaping-agent-adapters.ts`) | new | `(r: Resolver) => ShapingAgentPorts` | no |
| `openRequestShapingSignals` (same file) | new | `(requests: Pick<RequestsService, "listWaiting">) => ShapingSignals` | no |

---

## Task 1: Strict tool arguments — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/mcp/src/domain/tool.ts`, `packages/mcp/src/services/registry.ts`
- Test: `packages/mcp/src/services/registry.test.ts`, `packages/mcp/src/services/tool-calls.test.ts`

**Interfaces:**
- Produces: `ToolArgs` (strict only), registration reason `args must refuse unknown keys at <path>`.

- [ ] **Step 1: Write failing tests** (red: the loose, plain and nested-plain cases; `Unknown key is invalid` and the `additionalProperties` expectation may already pass with today's strict fixtures and stay as regression tests) in `registry.test.ts`, `describe("Registration checks")`: `Loose argument schemas are refused` — `v.looseObject({ text: v.string() })`, `v.object({ text: v.string() })` (cast through `as unknown as ToolArgs`) and `v.strictObject({ items: v.array(v.object({ text: v.string() })) })` each throw `ToolRegistrationError` with `tool` set and `reason` starting `args must refuse unknown keys`, and `list("main")` stays empty; `Valid tool is registered` now expects `additionalProperties: false`. In `tool-calls.test.ts`: `Unknown key is invalid` — `{ text: "a", projectId: "p2" }` → `outcome: "invalid"`, an issue whose message or path names `projectId`, check and handler spies not called.
- [ ] **Step 2: Run** `bun test packages/mcp/src/services` → FAIL.
- [ ] **Step 3: Implement**: narrow `ToolArgs`; in `validate`, walk the JSON Schema (`properties`, `items`, `anyOf`, `oneOf`, `allOf`, `additionalProperties` when an object) and refuse the first node with `type: "object"` whose `additionalProperties !== false`.
- [ ] **Step 4: Run** `bun test packages/mcp && bun run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(mcp): refuse tool argument schemas that accept unknown keys`.

---

## Task 2: Shaping progress command — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/shapings/src/domain/shaping.ts`, `packages/shapings/src/domain/records.ts`, `packages/shapings/src/store/rows.ts`, `packages/shapings/src/index.ts`, `packages/shapings/src/server/commands.ts`, `packages/shapings/src/server/shapings-service.ts`
- Test: `packages/shapings/src/domain/lifecycle.test.ts` (or a new `records.test.ts`), `packages/shapings/src/server/commands.test.ts`, the existing atomicity test (`failOn` suite) and tracing test in `packages/shapings/src/server/`

**Interfaces:**
- Produces: `ShapingsService.recordProgress(id, text, actor)`; `decideRecordProgress(shaping, text, f)`.

- [ ] **Step 1: Write failing domain tests**: active → one step `{ kind: "progress", detail: "surveyed the rate limiter", actor: "agent" }`, `events: []`; in review → allowed; queued → `shaping-queued`; declined → `shaping-closed`; `"   "`, `"a\nb"` and 201 chars → `invalid-shaping` with `details.issues[0].path === "text"`; the stored detail is trimmed.
- [ ] **Step 2: Run** `bun test packages/shapings/src/domain` → FAIL.
- [ ] **Step 3: Implement** `"progress"` in `ShapingStepKind` and `decideRecordProgress` in `records.ts` (state checks before text validation; `advance(shaping, f, {})`; `makeStep(next, "progress", f, trimmed)`, actor from `f.actor`; no event). Add `"progress"` to `STEP_KINDS` in `store/rows.ts`. Export the decider from `index.ts`.
- [ ] **Step 4: Write failing service tests** in `commands.test.ts`: `Progress during review` (timeline last row `progress`, actor `agent`, version +1, bus received nothing); `Progress on a queued or closed Shaping`; `Progress on an unknown Shaping` → `shaping-not-found`; `Multi-line progress` keeps `shapingsVersion`; `Rows in order` with a progress entry between finding and brief; `Restart keeps the Shaping` extended with a progress row (fails today in `rows.ts` with an unknown step kind); add `recordProgress` to the `Every command writes in one transaction` table; `Progress command is traced` → span `shapings.recordProgress` with `shaping.id` and `error.code` `shaping-queued`.
- [ ] **Step 5: Implement** `recordProgress` in `commands.ts` via `runCommand` and wire it in `shapings-service.ts` with `command("recordProgress", id, …)`.
- [ ] **Step 6: Run** `bun test packages/shapings tests/repo/shapings-guard.test.ts tests/repo/shapings-entries.test.ts && bun run typecheck` → PASS.
- [ ] **Step 7: Commit** `feat(shapings): record agent progress as a timeline row`.

---

## Task 3: Acknowledgement line — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/inputs/src/store/migrations.ts`, `packages/inputs/src/store/schema.ts`, `packages/inputs/src/store/rows.ts`, `packages/inputs/src/store/input-repository.ts`, `packages/inputs/src/domain/values.ts`, `packages/inputs/src/domain/rules.ts`, `packages/inputs/src/server/acknowledge.ts`, `packages/inputs/src/server/input-queue.ts`
- Test: `packages/inputs/src/store/migrations.test.ts`, `packages/inputs/src/store/input-repository.test.ts`, `packages/inputs/src/server/input-queue.test.ts`

**Interfaces:**
- Produces: `InputQueue.acknowledgeNext(sessionId, line)`; `Input.ackLine?`.

- [ ] **Step 1: Write failing tests**: migration test expects column `ack_line` (nullable) and migration name `202612260000_inputs_ack_line`; repository `oldestUnacknowledged` returns the lowest-position `instruction` in `delivered`/`read`, skipping answers, queued and acknowledged; `acknowledge(id, at, "on it")` stores the line and `find` returns `ackLine: "on it"`; queue tests `Next instruction acknowledged with a line`, `Nothing left to acknowledge`, `Invalid acknowledgement line` (`"  "`, 201 chars, `"a\nb"` → `invalid-input`, state unchanged), `Acknowledging by id stores no line` (`get` and `list` have no `ackLine` key), `Line survives a restart` (reopen the test store).
- [ ] **Step 2: Run** `bun test packages/inputs` → FAIL.
- [ ] **Step 3: Implement**: additive migration; row mapping sets `ackLine` only when non-null; a pure `validateAckLine(raw): Result<string, DomainError<"invalid-input">>` in `rules.ts` (trim, 1–200, no `\r`/`\n`); `acknowledgeNext` in `acknowledge.ts`: validate, then in one `transact`: `oldestUnacknowledged` → none → `nothing-to-acknowledge`; else `inputs.acknowledge(id, now, line)` and record `inputStateChanged(…, "acknowledged")`; publish after commit; trace as `inputs.acknowledge` with `session.id`.
- [ ] **Step 4: Run** `bun test packages/inputs tests/repo/inputs-guard.test.ts tests/repo/inputs-entries.test.ts && bun run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(inputs): acknowledge a session's next instruction with a line`.

---

## Task 4: Questions about a Shaping — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/requests/src/domain/validate-request.ts`
- Test: `packages/requests/src/validate/validate-request.test.ts`, `packages/requests/src/server/commands.test.ts`

**Interfaces:**
- Produces: `RequestsService.open` accepts `{ kind: "question", subject: { kind: "shaping", shapingId }, asker, content }` without origin.

- [ ] **Step 1: Write failing tests**: `validateNewRequest` of a question about Shaping `s-1` without origin is ok; a `stuck` and a `define-gate` about a Shaping are `invalid-subject`; service test `Question about a Shaping`: opened with asker `sess-4`, stored open, `request.opened` payload has `shapingId` `s-1` (already mapped by `domain/open.ts`; the existing test `a shaping subject publishes the shaping id` covers the event).
- [ ] **Step 2: Run** `bun test packages/requests` → FAIL.
- [ ] **Step 3: Implement** in `subjectProblem`: when `subj.kind === "shaping"`, return `undefined` for `question` as for `shaping-review`, keep the message for every other kind.
- [ ] **Step 4: Run** `bun test packages/requests tests/repo/requests-guard.test.ts && bun run typecheck` → PASS.
- [ ] **Step 5: Commit** `feat(requests): allow questions about a Shaping`.

---

## Task 5: Shaping agent tools in `@livespec/mcp` — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/mcp/src/shaping-ports.ts`, `packages/mcp/src/tools/shaping-state.ts`, `packages/mcp/src/tools/shaping-agent.ts`, `packages/mcp/src/testing/shaping-ports.ts`, `tests/repo/shaping-state-parity.test.ts`
- Modify: `packages/mcp/src/index.ts`, `packages/mcp/src/testing/index.ts`, `tests/repo/mcp-guard.test.ts`, `tests/repo/mcp-entries.test.ts`
- Test: `packages/mcp/src/tools/shaping-state.test.ts`, `packages/mcp/src/tools/shaping-agent.test.ts`

**Interfaces:**
- Consumes: `ToolArgs` strict (Task 1); `parseReference` from `@livespec/references`.
- Produces: every contract from `ShapingStateView` to `createInMemoryShapingAgentPorts`.

- [ ] **Step 1: Ports and fakes.** Write `shaping-ports.ts` and `testing/shaping-ports.ts` exactly per Contracts; the fake's `findingIssues` returns `[{ path: "claim", message: "must not be blank" }]` for a blank claim and `[]` otherwise, and its `submitBrief` refuses with `invalid-brief` / `details.issues` `[{ path: "noChangeReason", … }]` when there is no change, no amendment and no reason; its `ask` refuses `incomplete-request` (`details.missing: ["options"]`) when two options are recommended. Export from the root and `./testing`. Write `packages/mcp/src/testing/shaping-ports.test.ts` first for those rule-mirroring refusals (red), then the fakes; a comment names the real rule each mirrors.
- [ ] **Step 2: State check — failing tests** in `shaping-state.test.ts` for each reason in order: change binding → `this session is not bound to a Shaping`; unknown id → `the shaping was not found`; queued → `the shaping is queued`; approved and declined → `the shaping is closed`; active in review with `allowInReview: false` → `the brief is in review`, with `true` → ok. Then implement `checkShapingState`. Write `tests/repo/shaping-state-parity.test.ts`: for each stage (queued, active, active in review, approved, declined) build a `Shaping` literal in the test (the shapings testkit is not exported), map it to `ShapingStateView`, and assert `checkShapingState(…, { allowInReview: false })` is ok exactly when `checkRecording` is ok.
- [ ] **Step 3: Tool schemas — written together with Step 4's tests, tool by tool (test red → schema + handler → green)** (all `v.strictObject` at every depth; optional keys `v.exactOptional`; text = `v.pipe(v.string(), v.maxLength(n))`, one-line = plus `v.regex(/^[^\r\n]*$/)`):
  - `record_findings`: `{ findings: array(1..50) of { claim: string≤2000, status: picklist, evidence: array(1..20) of variant("kind", [ { kind:"file", path: string≤500, line: integer≥1 }, { kind:"command", command: string≤2000, output: string≤20000 }, { kind:"link", url: string≤2000 } ]) } }`
  - `submit_shaping_brief`: `{ decisions: array≤50 of string≤2000, changes: array≤20 of { base: string≤41, intent, scope, outOfScope: string≤4000, affected, constraints, openQuestions, tags: array≤50 of string≤500, priority?: picklist(PRIORITIES), dependsOn: array≤20 of union([ {proposed: integer≥0}, {change: string≤200} ]), covers: array≤50 of integer≥1 }, amendments: array≤20 of { change: string≤200, note: string≤4000, covers }, noChangeReason?: string≤2000 }`
  - `ask_question`: `{ question: one-line string 1..300, whyNow: string≤2000, candidates: array(2..4) of { label: string≤200, consequence: string≤1000, recommended?: boolean }, evidence: array(1..20) of string≤400, ifLater: string≤1000 }`
  - `dispatch_subagent`: `{ task: string 1..4000 }`
  - `acknowledge_message`: `{ line: one-line string 1..200 }`
  - `report_progress`: `{ text: one-line string 1..200 }`
- [ ] **Step 4: Failing tool tests** in `shaping-agent.test.ts`, registering `createSharedReadTools` (with testing fakes) plus `createShapingAgentTools(fakePorts)` on a fresh registry and calling through `createToolCalls` (recording audit log). One `test` per scenario of `specs/mcp-tools-shaping/spec.md` at port level (names in the Scenario → test list), plus `rejects scope keys`: every tool called with valid args plus `projectId` → `invalid`.
- [ ] **Step 5: Implement** `createShapingAgentTools` in `tools/shaping-agent.ts`: each tool's `check` is `checkShapingState(ports.states, ctx.binding, { allowInReview })` mapped to `{ message }`; handlers per design D3–D9: `failed` messages built by `issueMessage(error)` = `error.message` followed by `: ` and `path: message` pairs joined by `; ` (from `details.issues`), or the `missing` / `references` lists; `record_findings` partitions by `findingIssues` and calls `recordFindings` only when some are valid; `submit_shaping_brief` maps `change` → `changeId`; `ask_question` parses references (first failure → `failed` `invalid-reference`, message `evidence.<i>: …`), maps candidates to options `a`–`d`, `recommended` default `false`; `dispatch_subagent` passes `caller: binding.sessionId`; `acknowledge_message` returns `{ inputId }`; `report_progress` returns `{}`. Keep each tool in its own small function; no function over ~40 lines.
- [ ] **Step 6: Guards**: in `mcp-guard.test.ts` add `@livespec/shapings`, `@livespec/requests`, `@livespec/inputs`, `@livespec/session-pool` and their subpaths (`startsWith("<pkg>/")`) to `forbiddenInRoot`, with a "reports" case like the existing ones for a fixture file importing `@livespec/shapings/fakes`; in `mcp-entries.test.ts` assert `createShapingAgentTools` and `createInMemoryShapingAgentPorts` resolve.
- [ ] **Step 7: Run** `bun test packages/mcp tests/repo/mcp-guard.test.ts tests/repo/mcp-entries.test.ts tests/repo/shaping-state-parity.test.ts && bun run typecheck && bun run lint` → PASS.
- [ ] **Step 8: Commit** `feat(mcp): Shaping agent tools behind ports`.

---

## Task 6: Composition wiring — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** Task 2, Task 3, Task 4, Task 5

**Files:**
- Create: `apps/web/src/lib/server/composition/shaping-agent-adapters.ts`
- Modify: `apps/web/src/lib/server/composition/wire-mcp.ts`, `apps/web/src/lib/server/composition/wire-shapings.ts`, `apps/web/src/lib/server/composition/wire.ts` (adapter override types only if needed)
- Test: `tests/web/composition/wire.test.ts`

**Interfaces:**
- Consumes: `ShapingsService.recordProgress` (Task 2), `InputQueue.acknowledgeNext` (Task 3), questions about a Shaping (Task 4), `createShapingAgentTools` and ports (Task 5), `validateFindings` from `@livespec/shapings`, `RequestsService.open/listWaiting`, `SessionPool.open/enqueue`, `sqliteSessionRepository(store).find`, `IdGeneratorToken`.
- Produces: `shapingAgentPortsOf(r)`, `openRequestShapingSignals(requests)`.

- [ ] **Step 1: Failing tests** in `wire.test.ts` `describe("Shaping agent tools in the app")`, using the existing `wire(ts.db)` helper and a token-less binding `{ role: "shaping", subject: { kind: "shaping", id }, … }` called through `ToolCallsToken`: `Shaping session lists its tools in the app` (ten names for `shaping`, four for `main`); `Findings and brief through the app` (open a Shaping from issue #12 via `ShapingsToken`, call both tools, then `ShapingsToken.get` shows one finding, one `findings-recorded` row, status `waiting-for-you`); `Pending question shows waiting for you` (ask with a reference to an indexed item; also open a question about a change of the same project via `RequestsToken`; `listShapings` shows only the asked Shaping `waiting-for-you`); `Tool calls are audited without their arguments` (one `mcp_tool_calls` row for `submit_shaping_brief`, no column holds the brief's intent text); `Progress through the app` (`report_progress` then `ShapingsToken.timeline` ends with `progress`); `Acknowledge through the app` (enqueue two instructions to the Shaping session via `InputQueueToken` and mark them delivered with `InputDeliveryToken.deliver(sessionId, { wake: true })` over the scripted port, call `acknowledge_message` twice, the first gets the first line); `Scout through the app` (with `AppAdapters.agentSessions` set to the scripted ACP sessions as in `sessions.test.ts`, the caller opened with `SessionPoolToken.open({ role: "shaping", subject: { kind: "shaping", id }, cwd: "/w", work: { kind: "shaping" }, generation: 1, taskId: "shaping:<id>", projectId })` and its id used as the binding's `sessionId`: `dispatch_subagent` returns a session whose record has role `scout`, the caller's `cwd`, the Shaping subject, and one queued instruction holding the task; a caller id with no record → `failed` `session-not-found`); `No tool text in logs` (a capturing logger sees none of the brief intent, finding claim, question, progress or acknowledgement texts used above).
- [ ] **Step 2: Run** `bun test tests/web/composition/wire.test.ts` → FAIL.
- [ ] **Step 3: Implement adapters**: `states.read` maps `ShapingsService.get` to `ShapingStateView` (`not-found` → `undefined`); `writes.findingIssues(item)` = `validateFindings([item])` issues with the `findings.0.` prefix stripped; `writes.*` call the service with actor `agent` and pass refusals through; `submitBrief` returns `{ round, requestId }` from the stored stage; `questions.ask` builds the requests `open` input of design D7 with `projectId` and `asker`; `scouts.start` reads the caller record (missing → `session-not-found`), opens `{ role: "scout", subject: { kind: "shaping", id }, cwd, pack (omitted when the caller has none), work: { kind: "scout" }, taskId: "shaping:<id>:scout:<ids.next('session')>" }`, then `pool.enqueue(scout, { projectId, class: "instruction", text: task, idempotencyKey: "scout-task:<scout id>" })`; `acknowledgements.acknowledgeNext` returns `{ inputId }`; `openRequestShapingSignals` returns the set of `subject.shapingId` of `listWaiting(projectId)` rows whose subject kind is `shaping`.
- [ ] **Step 4: Wire**: in `bindMcp` register `createShapingAgentTools(shapingAgentPortsOf(r))` after the shared read tools; `shapingAgentPortsOf` resolves `ShapingsToken`, `RequestsToken`, `SessionPoolToken` and `InputQueueToken` inside each port method, never in the factory, so building the registry starts no service (design D14). In `bindShapings` use `a.shapingSignals ?? openRequestShapingSignals(r.resolve(RequestsToken))`, resolved inside the Shapings singleton factory.
- [ ] **Step 5: Run** `bun test tests/web/composition && bun run check` → PASS.
- [ ] **Step 6: Commit** `feat(web): wire the Shaping agent tools and open-request signals`.

---

## Scenario → test

**mcp-server**
- Duplicate name is refused → `packages/mcp/src/services/registry.test.ts` › `duplicate registration is refused and keeps the first tool`
- Invalid name or roles are refused → `registry.test.ts` › `invalid registrations are refused`
- Loose argument schemas are refused → `registry.test.ts` › `Loose argument schemas are refused`
- Unknown key is invalid → `packages/mcp/src/services/tool-calls.test.ts` › `unknown key is invalid`
- Valid tool is registered → `registry.test.ts` › `lists tools for a role with a JSON Schema`
- Entries resolve → `tests/repo/mcp-entries.test.ts`

**shaping**
- Progress during review → `packages/shapings/src/server/commands.test.ts` › `progress during review`
- Progress on a queued or closed Shaping → `commands.test.ts` › same name
- Progress on an unknown Shaping → `commands.test.ts` › same name
- Multi-line progress → `commands.test.ts` › same name
- Unknown Shaping / Blank decline reason / Blank change-request note → existing `commands.test.ts` tests
- Rows in order → `commands.test.ts` › `rows in order` (extended)
- Restart keeps the Shaping / Rollback publishes nothing → existing persistence tests (restart extended with a progress row)
- Every command writes in one transaction → existing atomicity test, `recordProgress` added
- Refused command is traced → existing tracing test
- Progress command is traced → `commands.test.ts` › `progress command is traced`

**requests**
- Plan gate outside a plan phase is refused / Change subject without origin is refused / Question about a unit → existing `validate-request.test.ts` and `commands.test.ts` tests
- Question about a Shaping → `packages/requests/src/server/commands.test.ts` › `Question about a Shaping is stored open with its shaping id and no origin`
- Other kinds about a Shaping are refused → `packages/requests/src/validate/validate-request.test.ts` › `stuck and define gate about a shaping are invalid-subject`

**inputs**
- Instruction acknowledged after delivery / Answer cannot be acknowledged / Queued instruction cannot be acknowledged / Unknown input cannot be acknowledged → existing `input-queue.test.ts` tests
- Next instruction acknowledged with a line → `input-queue.test.ts` › same name
- Nothing left to acknowledge → `input-queue.test.ts` › same name
- Line survives a restart → `input-queue.test.ts` › same name
- Invalid acknowledgement line → `input-queue.test.ts` › same name
- Acknowledging by id stores no line → `input-queue.test.ts` › same name

**mcp-tools-shaping** (`packages/mcp/src/tools/shaping-agent.test.ts` unless noted)
- Only Shaping sessions see the tools → `Only Shaping sessions see the tools`
- Another role cannot call them → `Another role cannot call them`
- Root entry stays free of workflow packages → `tests/repo/mcp-guard.test.ts`
- Findings refused during review → `Findings refused during review`
- Progress allowed during review → `Progress allowed during review`
- Every tool refused on a queued Shaping → `Every tool refused on a queued Shaping`
- Every tool refused on a closed Shaping → `Every tool refused on a closed Shaping`
- Session bound to a change → `Session bound to a change`
- State changed after the check → `State changed after the check`
- Mixed batch / Every finding rejected / Malformed arguments → same names
- Brief opens the review / Missing required key / Missing no-change reason / Amendment maps to the change → same names
- Question opened for the Shaping / Too few candidates / Two recommended candidates / Unresolved evidence → same names
- Scout started with its task / Caller session missing / No role can be chosen → same names (port level); real adapter in `wire.test.ts` › `Scout through the app`
- Acknowledge the user's message / Invalid line / Nothing to acknowledge → same names (port level); real queue in `wire.test.ts` › `Acknowledge through the app`
- Progress on the timeline → `Progress on the timeline` (port level) and `tests/web/composition/wire.test.ts` › `Progress through the app`
- Tool calls are audited without their arguments → `tests/web/composition/wire.test.ts` › same name
- Shaping session lists its tools in the app → `wire.test.ts` › same name
- Findings and brief through the app → `wire.test.ts` › same name
- Pending question shows waiting for you → `wire.test.ts` › same name
