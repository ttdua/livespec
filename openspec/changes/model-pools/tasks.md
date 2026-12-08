## 1. Decider contract: cache-breaking trait

Blocked by: none

- [x] 1.1 In `packages/contracts/src/ports/decider/port.ts`, replace `ModelScoring.effortChangeKeepsCache: boolean | "unknown"` with `effortChangeBreaksCache?: boolean`
- [x] 1.2 In `validateModelScoring` (`packages/contracts/src/ports/decider/validate.ts`), accept an absent value or a boolean, reject any other value (including `"unknown"`) with `invalid-answer`, and omit the key when absent; update `validate.test.ts` first
- [x] 1.3 Update the decider contract suite (`packages/contracts/src/testing/decider.ts`), adding the "Scoring carries the cache-breaking trait" scenario; run `bun test packages/contracts`

## 2. Model pools package and pure domain

Blocked by: 1

- [x] 2.1 Scaffold `packages/model-pools` from `packages/sample` as `@livespec/model-pools` (entries `.`, `./server`, `./fakes`, `./testing`, each with its index file), with every dependency it will need (`@livespec/contracts`, `@livespec/store`, `kysely`, `@agentclientprotocol/sdk`, `@earendil-works/pi-ai`); add the repo guard test `tests/repo/model-pools-guard.test.ts` (`src/domain` imports no `kysely`, `@agentclientprotocol/sdk`, `@earendil-works/pi-ai`) and the entries test `tests/repo/model-pools-entries.test.ts`
- [x] 2.2 Domain values (`src/domain/values.ts`): `WorkerAgent`, `SkillDelivery`, `CheckResult`, `WorkerModel`, `ModelCost`, `TraitSource`, `ScoreSource`, `OrchestratorModel`, `PI_AI_AGENT_ID`
- [x] 2.3 Agent and model validation with field-path issues (`src/domain/validate-agent.ts`, `src/domain/validate-model-edit.ts`): `invalid-agent` (id, reserved `pi-ai`, command, delivery, limit) and `invalid-model` (tier, scores 0..1 per `Scored`, costs ≥ 0, limit ≥ 1)
- [x] 2.4 Cache-trait seed rule and known-losing provider list (`src/domain/cache-trait.ts`) as a pure function over a registry entry
- [x] 2.5 Rediscovery merge (`src/domain/rediscover.ts`): new models disabled and seeded, kept models get new levels only, missing models unavailable, returning models available
- [x] 2.6 Source precedence (`src/domain/sources.ts`): apply a user edit, a decider scoring (never over `user`), a measured loss (always), a seed (only over `seed`)
- [x] 2.7 Offered efforts and blended cost (`src/domain/offer.ts`)

## 3. Pools store and repository

Blocked by: 2

- [x] 3.1 `poolsMigrations` (`src/store/migrations.ts`, `src/store/schema.ts`): `pool_orchestrator_models`, `pool_agents`, `pool_models` (primary key `agent_id, model_id`, JSON columns for scores, cost and levels); migration test
- [x] 3.2 `PoolsRepository` port (`src/server/ports.ts`) and the in-memory repository (`src/fakes/repository.ts`)
- [x] 3.3 SQLite repository (`src/store/pools-repository.ts`) whose reads throw on a corrupt row, naming the agent/model id
- [x] 3.4 Repository contract suite (`src/testing/repository-contract.ts`) run against both implementations

## 4. Agent probe and pi registry adapters

Blocked by: 2

- [x] 4.1 Define the `AgentProbe` port in `src/adapters/ports.ts` (the `ModelRegistry` type is in the domain)
- [x] 4.2 Fake ACP agent fixture (`test/fixtures/fake-acp-agent.ts`), a stdio script driven by a JSON scenario argument: models with levels, close capability, hang on `initialize`, no model option; it records the received methods to a file
- [x] 4.3 ACP probe adapter (`src/adapters/acp-probe/`: process lifecycle, protocol session, error mapping): spawn, `initialize`, `session/new` in a fresh temp dir, per-model `set_config_option`, `session/close`, kill; map failures to `start-failed`, `timeout`, `protocol-error`; tests against the fixture for each "Agent start check" and "Check outcome" scenario
- [x] 4.4 pi registry adapter (`src/adapters/pi-registry.ts`) over `@earendil-works/pi-ai/providers/all` built-ins; test "Seed against pi's real catalog"
- [x] 4.5 Scripted probe and static registry fakes (`src/fakes/probe.ts`, `src/fakes/registry.ts`), exported from `./fakes`

## 5. Slot ledger

Blocked by: 2

- [ ] 5.1 `SessionLimits` port and `SlotLedger` (`src/server/slot-ledger.ts`): acquire in order agent, model, shaping, total, with the `user-wake` reserve, `invalid-role` for `orchestrator`, idempotent acquire and release; tests for every "Slot limits" and "Slot ledger" scenario

## 6. Model pools service

Blocked by: 3, 4, 5

- [ ] 6.1 `createModelPools(deps)` (`src/server/model-pools.ts`, composing area modules in `src/server/pools/`, mutations serialised): orchestrator pool add, list and remove with registry check
- [ ] 6.2 Worker agents: add, edit, list; `checkAgent` stores the result and applies rediscovery on success only
- [ ] 6.3 Model edits, decider scoring, measured cache loss; `candidates({ role, frontierAllowed })` through the ledger
- [ ] 6.4 Spans `pools.<command>` with `agent.id` and `error.code` (reuse the `traced` pattern); service tests with fakes and a recording tracer, plus one end-to-end test with the SQLite repository and the fake ACP agent covering the three acceptance criteria

## 7. Composition root wiring

Blocked by: 1, 6

- [ ] 7.1 Add `PoolsTables` to `AppDatabase` and `ModelPoolsToken` in `apps/web/src/lib/server/composition/tokens.ts`; add `@livespec/model-pools` to `apps/web/package.json`
- [ ] 7.2 `composeApp` adds `poolsMigrations`; `wireApp` binds the service with the store, the ACP probe, the pi registry, a singleton ledger with `SessionLimits` from `AppSettingsToken`, the `Clock`, the `Logger` and the `Tracer`; fakes are injectable through `AppAdapters`
- [ ] 7.3 Update `tests/web/composition/compose.test.ts` and `wire.test.ts`: pools migrations applied, token resolves, scenario "Model pools service uses the app store and limits"
- [ ] 7.4 Update the design docs to the inverted trait `effort-change-breaks-cache` (default unset): `docs/design/workbench/01-workflow.md` (Pools and deciders), `20-agents.md` (Effort change and prompt cache rules), `scripts/design/briefs.ts` (the briefs source) and `04-change-briefs.md` hand-edited to match `briefs.ts`
- [ ] 7.5 Run `bun run check`
