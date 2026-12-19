## 1. Contracts: `scouts.changed` event

Blocked by: none

- [x] 1.1 Add `scouts.changed` (`surveyId: SessionId`, `version: number`) to the domain event catalog and `EVENT_TYPES` in `packages/contracts/src/events/catalog.ts`; update `catalog.test.ts` (49 types, sample scenario)
- [x] 1.2 Handle the new type in every exhaustive switch the typecheck reports (for example `packages/orchestrator/src/server/event-routing.ts`, `packages/usage/src/store/facts-projector.ts`), as a no-op

## 2. Session pool: successor stored before a starting session fails

Blocked by: none

- [x] 2.1 Test in `packages/session-pool/src/server/resume.test.ts` (or the recovery test file): a `session.ended` listener of a recovered `starting` session sees the pending successor with the same task id
- [x] 2.2 Test: a `starting` session whose successor cannot be stored is still `failed` with `session.ended` reason `failed`
- [x] 2.3 Reorder `failAndReopen` in `packages/session-pool/src/server/recovery.ts` to `reopen` first, then `endSession` whatever `reopen` answers; keep the existing recovery tests green

## 3. Prompts: export the data block renderer

Blocked by: none

- [x] 3.1 Export `renderDataBlock` from `packages/prompts/src/index.ts`, with a test in `tests/repo/prompts-entries.test.ts` (source `scout-result`, closing tag escaped)

## 4. Scouts package `@livespec/scouts`

Blocked by: 1, 3

- [x] 4.1 Scaffold `packages/scouts` from `packages/sample` (entries `.`, `./fakes`, `./testing`), register it in the root `package.json`; add `tests/repo/scouts-entries.test.ts` and `tests/repo/scouts-guard.test.ts` (pure domain)
- [x] 4.2 Domain: survey types (state union), scout finding and result validation, deciders `recordFindings`, `submit`, `abandon`, with tests
- [x] 4.3 Store: migration module `scouts` (`scout_survey` with unique `task_id`, `scout_finding`), row mapping, repository with a contract suite in `./testing`, run against SQLite and the fake
- [x] 4.4 Service: `open`, `recordFindings`, `submit`, `reconcile`, `reconcileOpen`, reads (`byTask`, `byId`, `listBySubject`), one `transact` unit per command, `scouts.changed` after commit, outbox effects on terminal transitions; ports `ScoutTaskSessions`, `ParentSessions`, `ResultInputs` with fakes
- [x] 4.5 Effect handlers `scouts.deliver-result` and `scouts.close-scout`, and the result Input text (header, data block, abandoned line)
- [x] 4.6 Item source `scoutSurveyItemSource` (kind `session`) on `scouts.changed`

## 5. MCP scout tools

Blocked by: none

- [x] 5.1 Ports `ScoutAgentPorts` / `ScoutSurveys` in `packages/mcp/src/scout-ports.ts`, with an in-memory fake in `packages/mcp/src/testing/scout-ports.ts`
- [x] 5.2 `createScoutTools` in `packages/mcp/src/tools/scout.ts`: state check, `record_scout_findings`, `submit_scout_result`, with tests in `scout.test.ts`; export them from the root entry; extend `tests/repo/mcp-guard.test.ts` so the root entry does not import `@livespec/scouts`
- [x] 5.3 Record the opened survey (dispatching session = caller) in the scout sessions fake of `packages/mcp/src/testing/shaping-ports.ts`, and cover the dispatch scenarios in `shaping-agent.test.ts`

## 6. App wiring

Blocked by: 1, 2, 4, 5

- [x] 6.1 Migrate with `scoutsMigrations` after `reviewsMigrations` in `compose.ts`; bind `ScoutsToken` (new `wire-scouts.ts` and `scouts-adapters.ts`) with the scout sessions, parent sessions and Input adapters
- [x] 6.2 Open the survey in `scoutsOf.start` (`shaping-agent-adapters.ts`) and close the scout when that fails; register the scout tools in `wire-mcp.ts`
- [x] 6.3 Add the scouts effect handlers to the dispatcher in `wire-shapings.ts`, wake it on `scouts.changed`, attach the survey item source in `wire.ts`
- [x] 6.4 Subscribe to `session.ended` for scout sessions when the scouts service is bound, before `startEffects` (so before pool recovery), and run `reconcileOpen` at start in `startScouts`, after `startEffects` and before `startSessions`
- [x] 6.5 App tests in `tests/web/composition/wire.test.ts` and `compose.test.ts`: loop, restart, abandoned, start repair, tool listing, `scouts` migrations in "Container from AppConfig"; run `bun run check`
