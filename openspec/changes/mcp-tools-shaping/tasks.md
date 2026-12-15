## 1. Strict tool arguments (mcp-server)

Blocked by: none

- [x] 1.1 Narrow `ToolArgs` in `packages/mcp/src/domain/tool.ts` to `v.StrictObjectSchema`, and make `register` in `packages/mcp/src/services/registry.ts` refuse any object node of the generated JSON Schema (properties, items, `anyOf`/`oneOf`/`allOf`) without `additionalProperties: false` (design D11)
- [x] 1.2 Tests in `packages/mcp/src/services/registry.test.ts` and `tool-calls.test.ts`: loose, plain and nested-plain object schemas throw `ToolRegistrationError`; a strict tool lists `additionalProperties: false`; an unknown key (`projectId`) answers `invalid` before the check

## 2. Shaping progress command (shaping)

Blocked by: none

- [x] 2.1 Add step kind `progress` to `ShapingStepKind` and to `STEP_KINDS` in `packages/shapings/src/store/rows.ts`, and a pure `decideRecordProgress(shaping, text, f)` (actor from `f.actor`) in `packages/shapings/src/domain/records.ts` (queued → `shaping-queued`, closed → `shaping-closed`, then text 1–200 chars one line after trim → else `invalid-shaping` at `text`; review allowed; no event) with domain tests
- [x] 2.2 Add `recordProgress(id, text, actor)` to `packages/shapings/src/server/commands.ts` and `shapings-service.ts` (span `shapings.recordProgress`, one transaction, Shapings version bump, no event)
- [x] 2.3 Service tests: progress during review, queued/closed/unknown refusals, multi-line refusal keeps the version, timeline order with `progress`, restart keeps the row, span with `error.code`; extend the "every command writes in one transaction" test with `recordProgress`

## 3. Acknowledgement line (inputs)

Blocked by: none

- [x] 3.1 Add migration `202612260000_inputs_ack_line` (nullable `ack_line` on `inputs`) in `packages/inputs/src/store/migrations.ts`; map it to optional `ackLine` on `Input` in `rows.ts`; repository method to find a session's oldest `delivered`/`read` instruction and to acknowledge with a line
- [x] 3.2 Add `acknowledgeNext(sessionId, line)` to `InputQueue` (`packages/inputs/src/server/acknowledge.ts`, `input-queue.ts`): `invalid-input` for a bad line, `nothing-to-acknowledge` when none, otherwise acknowledge as `acknowledge` does (transition, `input.state-changed`) in one transaction, span `inputs.acknowledge`
- [x] 3.3 Tests: next instruction acknowledged in order with lines, nothing to acknowledge, invalid lines, acknowledge-by-id stores no line (`get` and `list`), line survives a reopen, migration test covers the new column

## 4. Questions about a Shaping (requests)

Blocked by: none

- [x] 4.1 Allow kind `question` with a Shaping subject and no origin in `subjectProblem` (`packages/requests/src/domain/validate-request.ts`), other kinds unchanged (design D13)
- [x] 4.2 Tests: domain tests for a question about a Shaping and for Stuck and Define gate about a Shaping refused; a service test that the opened question is stored with asker and `request.opened` names the Shaping

## 5. Shaping agent tools (mcp-tools-shaping, package)

Blocked by: 1

- [ ] 5.1 Define the ports in `packages/mcp/src/shaping-ports.ts` (`ShapingStates`, `ShapingWrites`, `ShapingQuestions`, `ScoutSessions`, `MessageAcknowledgements`, plan Contracts) and export them from the root entry
- [ ] 5.2 In-memory fakes in `packages/mcp/src/testing/shaping-ports.ts`, exported from `@livespec/mcp/testing`
- [ ] 5.3 State check in `packages/mcp/src/tools/shaping-state.ts` (design D2) with tests for every reason and order, plus a repository test in `tests/repo` that feeds every Shaping stage to it and to `checkRecording` of `@livespec/shapings` and compares
- [ ] 5.4 `createShapingAgentTools(ports)` in `packages/mcp/src/tools/shaping-agent.ts`: the six tools with strict schemas, issue messages for `failed` (design D3), per-item `record_findings` (D5), brief mapping (D6), question mapping (D7), scout dispatch (D8), acknowledgement (D9), progress
- [ ] 5.5 Tests in `packages/mcp/src/tools/shaping-agent.test.ts` for every `mcp-tools-shaping` scenario at port level; extend `tests/repo/mcp-guard.test.ts` so the root entry imports no workflow package

## 6. Composition wiring (mcp-tools-shaping, app)

Blocked by: 2, 3, 4, 5

- [ ] 6.1 Adapters in `apps/web/src/lib/server/composition/shaping-agent-adapters.ts` over `ShapingsToken`, `RequestsToken`, `SessionPoolToken` + session repository + `IdGeneratorToken`, and `InputQueueToken`; `findingIssues` over `validateFindings`
- [ ] 6.2 Register the tools in `wire-mcp.ts`; replace `noShapingSignals` with a signals adapter over `RequestsService.listWaiting` filtered to Shaping subjects (`wire-shapings.ts`), keeping the override from `AppAdapters`
- [ ] 6.3 Tests in `tests/web/composition/wire.test.ts`: tools listed for `shaping`; findings and brief through the app make the Shaping `waiting-for-you`; a question makes only its Shaping `waiting-for-you`; a call writes one audit record without brief text; `report_progress` appears on `ShapingsToken.timeline`; `acknowledge_message` acknowledges through the real queue in order; `dispatch_subagent` opens a scout in the caller's directory and enqueues its task, and a missing caller answers `session-not-found`; logs hold no tool text
- [ ] 6.4 Run `bun run check`
