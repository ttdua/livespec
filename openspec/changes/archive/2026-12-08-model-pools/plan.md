# Model Pools Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (model-pools, domain-contracts, composition-root) and `design.md`.

**Goal:** Build the orchestrator and worker pools with ACP model discovery, pi-registry cache-trait seeding, per-model attributes with source precedence, an in-memory slot ledger and a candidate listing, and align `DeciderPort.scoreModel` with `effort-change-breaks-cache`.

**Architecture:** A new package `@livespec/model-pools` with these parts:
- `domain/`: pure values, validation, seeding, rediscovery and precedence.
- `store/`: `pools` migrations and the SQLite repository.
- `server/`: ports, the slot ledger and the service.
- `adapters/`: the ACP probe over `@agentclientprotocol/sdk`, and the pi registry over pi-ai built-ins.
- `fakes/` and `testing/`.

`@livespec/contracts` changes one field. The web composition root migrates the `pools` set and binds the service.

**Tech Stack:** Bun, TypeScript (strict), Kysely 0.29.9 on `bun:sqlite`, `@agentclientprotocol/sdk` 2.13.0, `@earendil-works/pi-ai` 1.8.0, `bun:test`.

## Global Constraints

- **Bun and packages.** Bun only. Pin exact versions. Every `package.json` has `"license": "SEE LICENSE IN LICENSE.md"`, `"private": true` and `"type": "module"`.
- **Dependencies.** The only new third-party dependencies are `@agentclientprotocol/sdk` `2.13.0` and its required peer `zod` `4.6.7`, both in `packages/model-pools`. The SDK parses every ACP message with generated `zod/v4` schemas (no Standard Schema hook), so `zod` is declared explicitly. Our code does not import `zod`. Our validation keeps the domain `IssueCollector` pattern, with no schema library (user decision 2026-12-08). `@earendil-works/pi-ai` uses `1.8.0`, the version `packages/store` pins. `kysely` uses `0.29.9`.
- **Domain purity.** `src/domain/` imports only `@livespec/contracts` and relative domain files. It contains no `Date.now()`, `new Date()`, `Math.random()`, `Bun.` or `process.`.
- **Package boundaries.** `packages/*` never import `@livespec/di`. No module reads `process.env`; the probe child inherits the environment through `Bun.spawn` defaults. `@livespec/model-pools` does not import `@livespec/projects`.
- **Migrations.** The migration name is `202612100000_pools_create_tables`, module `pools`.
- **Errors.** Business outcomes are `Result` with `DomainError`. Only defects throw, for example a corrupt stored row.
- **Constants.**
  - Reserved orchestrator agent id: `pi-ai`.
  - Known-losing providers: `anthropic`, `openai`, `openai-codex`, `google`, `google-vertex`, `github-copilot`.
  - Default probe timeout: `30_000` ms.
  - Blended cost: `(3 × input + output) / 4`.
- **Gate.** `bun run check` passes at the end of every task.

## Review Focus

1. **Agent writes non-protocol text to stdout.** For example, a banner before JSON.
   - Expected: the probe reports `protocol-error` and does not hang or throw.
   - Test (Task 4): fixture mode `"garbage-stdout"` with `timeoutMs 500` yields `protocol-error`, and never an unhandled rejection.
2. **Model ids with `/`, `:` or spaces.** For example, `openrouter/meta/llama-4:free`.
   - Expected: they round-trip through SQLite as the `model_id` key, and the registry lookup splits on the first `/` only.
   - Tests: a Task 3 contract test stores and reads `openrouter/meta/llama-4:free`. A Task 2 test confirms that `rediscover` passes the whole id to `lookup`. A Task 4 test confirms that the registries split on the first `/`, using `openrouter/meta/llama-4:free` and the real `vercel-ai-gateway/alibaba/qwen-3-14b`.
3. **The agent exits during the check.** It crashes after `initialize`.
   - Expected: `protocol-error`, not a 30 s wait.
   - Test (Task 4): fixture mode `"exit-after-initialize"` gives `protocol-error` within 2 s.
4. **App limits lowered below the slots already held.** For example, `totalSessions` is changed from 8 to 1 while 3 slots are held.
   - Expected: existing slots are kept and new `work` acquires are refused naming `total`. A held session can still re-acquire, because acquire is idempotent.
   - Test (Task 5): `limits lowered below held slots`.
5. **The same model advertised twice by one agent.**
   - Expected: it is stored once.
   - Test (Task 2): `rediscover` with duplicate ids gives one model.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ModelScoring` | modified (`@livespec/contracts`) | `{ readonly tier: ModelTier; readonly scores: Readonly<Record<Scored, number>>; readonly effortChangeBreaksCache?: boolean; readonly reason: string }` (replaces `effortChangeKeepsCache: boolean \| "unknown"`) | yes |
| `validateModelScoring` | modified | signature unchanged; `effortChangeBreaksCache` absent → omitted from the value, boolean → kept, anything else → `invalid-answer` with message `effortChangeBreaksCache must be a boolean when present` | yes |
| `PI_AI_AGENT_ID` | new | `idOf("agent", "pi-ai")` | yes |
| `SKILL_DELIVERIES`, `SkillDelivery` | new | `["flag", "project-dir", "inline"] as const` | yes |
| `CheckFailureCode` | new | `"start-failed" \| "timeout" \| "protocol-error"` | yes |
| `CheckResult` | new | `{ readonly ok: true; readonly at: Date } \| { readonly ok: false; readonly at: Date; readonly code: CheckFailureCode; readonly message: string }` | yes |
| `WorkerAgent` | new | `Readonly<{ id: AgentId; command: string; args: readonly string[]; skillDelivery: SkillDelivery; sessionLimit: number; enabled: boolean; lastCheck?: CheckResult }>` | yes |
| `NewAgentInput` | new | `{ id: string; command: string; args?: readonly string[]; skillDelivery: string; sessionLimit: number; enabled?: boolean }` (raw input, validated) | yes |
| `AgentPatch` | new | `{ command?: string; args?: readonly string[]; skillDelivery?: string; sessionLimit?: number; enabled?: boolean }` | yes |
| `ModelCost` | new | `Readonly<{ input?: number; output?: number; cacheRead?: number; cacheWrite?: number }>` (USD per million tokens) | yes |
| `TraitSource`, `ScoreSource` | new | `"seed" \| "decider" \| "measured" \| "user"`; `"decider" \| "user"` | yes |
| `WorkerModel` | new | `Readonly<{ ref: ModelRef; enabled: boolean; available: boolean; thinkingLevels: readonly string[]; tier?: ModelTier; tierSource?: ScoreSource; scores?: Readonly<Partial<Record<Scored, number>>>; scoresSource?: ScoreSource; cost: ModelCost; breaksCache?: boolean; breaksCacheSource?: TraitSource; sessionLimit?: number }>` | yes |
| `ModelPatch` | new | `{ tier?: ModelTier \| null; scores?: Partial<Record<Scored, number>>; cost?: ModelCost; breaksCache?: boolean \| null; sessionLimit?: number \| null; enabled?: boolean }` (`null` clears; `scores` merge per key) | yes |
| `OrchestratorModel` | new | `Readonly<{ ref: ModelRef; notes: string }>` (`ref.agentId === PI_AI_AGENT_ID`, `ref.modelId` = `provider/id`) | yes |
| `PoolIssue`, `InvalidAgent`, `InvalidModel` | new | `{ path: string; message: string }`; `DomainError<"invalid-agent"> & { details: { issues: readonly PoolIssue[] } }`; same for `"invalid-model"` | yes |
| `RegistryEntry` | new | `Readonly<{ provider: string; id: string; cost?: ModelCost; supportsMidConvoEffort?: boolean }>` | yes |
| `ModelRegistry` | new (port) | `{ lookup(providerSlashId: string): RegistryEntry \| undefined }` — splits on the first `/` | yes |
| `ProbeReport` | new | `Readonly<{ models: readonly { id: string; thinkingLevels: readonly string[] }[] }>` | yes |
| `AgentProbe` | new (port, `src/adapters/ports.ts`) | `{ check(agent: WorkerAgent, options?: { timeoutMs?: number }): Async<ProbeReport, CheckFailureCode> }` | yes |
| `KNOWN_LOSING_PROVIDERS` | new | `readonly string[]` with the six providers from Global Constraints | yes |
| `seedTrait` | new | `(entry: RegistryEntry \| undefined) => { breaksCache?: boolean; breaksCacheSource?: "seed" }` | yes |
| `rediscover` | new | `(current: readonly WorkerModel[], agentId: AgentId, report: ProbeReport, registry: ModelRegistry) => readonly WorkerModel[]` (dedupes report ids) | yes |
| `applyUserEdit` | new | `(m: WorkerModel, patch: ModelPatch) => Result<WorkerModel, InvalidModel>` | yes |
| `applyScoring` | new | `(m: WorkerModel, s: ModelScoring) => WorkerModel` | yes |
| `applyMeasuredLoss` | new | `(m: WorkerModel) => WorkerModel` | yes |
| `applySeed` | new | `(m: WorkerModel, seed: ReturnType<typeof seedTrait>) => WorkerModel` | yes |
| `offeredEfforts` | new | `(levels: readonly string[]) => readonly Effort[]` | yes |
| `blendedCost` | new | `(c: ModelCost) => number \| undefined` | yes |
| `validateNewAgent`, `validateAgentPatch` | new | `(raw: NewAgentInput) => Result<WorkerAgent, InvalidAgent>`; `(agent: WorkerAgent, patch: AgentPatch) => Result<WorkerAgent, InvalidAgent>` | yes |
| `PoolsTables` | new | `pool_orchestrator_models { model_id text pk; notes text not null }`; `pool_agents { id text pk; command text; args text /*JSON*/; skill_delivery text; session_limit integer; enabled integer; last_check text /*JSON or null*/ }`; `pool_models { agent_id text references pool_agents(id); model_id text; data text /*JSON of WorkerModel minus ref*/; primary key (agent_id, model_id) }` | yes |
| `poolsMigrations` | new | `ModuleMigrations` `{ module: "pools", migrations: { "202612100000_pools_create_tables": … } }` | yes |
| `PoolsRepository` | new (port) | `{ listOrchestrator(): Promise<readonly OrchestratorModel[]>; insertOrchestrator(m: OrchestratorModel): Promise<Result<void, DomainError<"model-exists">>>; removeOrchestrator(modelId: string): Promise<boolean>; listAgents(): Promise<readonly WorkerAgent[]>; findAgent(id: AgentId): Promise<WorkerAgent \| undefined>; insertAgent(a: WorkerAgent): Promise<Result<void, DomainError<"agent-exists">>>; saveAgent(a: WorkerAgent): Promise<void>; listModels(agentId?: AgentId): Promise<readonly WorkerModel[]>; findModel(ref: ModelRef): Promise<WorkerModel \| undefined>; saveModels(models: readonly WorkerModel[]): Promise<void> }` (upsert by ref) | yes |
| `sqlitePoolsRepository` | new | `(db: Kysely<PoolsTables>) => PoolsRepository`; corrupt row read throws `Error` whose message contains the agent and model id | yes |
| `InMemoryPoolsRepository` | new (`./fakes`) | `class implements PoolsRepository` (structured clones) | yes |
| `SlotPurpose` | new | `"work" \| "user-wake"` | yes |
| `SessionLimits` | new (port) | `() => Promise<{ totalSessions: number; shapingSessions: number }>` | yes |
| `SlotRequest` | new | `Readonly<{ sessionId: SessionId; model: ModelRef; role: SessionRole; purpose: SlotPurpose }>` | yes |
| `SlotLimitKind` | new | `"agent" \| "model" \| "shaping" \| "total"` | yes |
| `SlotLedger` | new | `{ acquire(r: SlotRequest): Async<SlotRequest, "no-free-slot" \| "invalid-role">` (returns the held slot; a held session id returns its existing slot before any limit check, even if the request names another model); release(id: SessionId): void; wouldFit(r: Omit<SlotRequest, "sessionId">): Promise<boolean>; held(): readonly SlotRequest[] }`; `no-free-slot` details `{ limit: SlotLimitKind }` | yes |
| `createSlotLedger` | new | `(deps: { limits: SessionLimits; agentLimit(id: AgentId): Promise<number \| undefined>; modelLimit(ref: ModelRef): Promise<number \| undefined> }) => SlotLedger` (read at each acquire; unknown agent → `no-free-slot` with `limit: "agent"`; acquires are serialised through one promise chain so concurrent calls cannot overbook) | yes |
| `ModelPools` | new | `{ listOrchestrator(); addOrchestratorModel(modelId: string, notes?: string): Async<OrchestratorModel, "unknown-model" \| "model-exists">; removeOrchestratorModel(modelId: string): Promise<void>; listAgents(); addAgent(input: NewAgentInput): Async<WorkerAgent, "invalid-agent" \| "agent-exists">; editAgent(id: AgentId, patch: AgentPatch): Async<WorkerAgent, "invalid-agent" \| "agent-not-found">; checkAgent(id: AgentId): Async<CheckResult, "agent-not-found">; listModels(agentId?: AgentId); editModel(ref: ModelRef, patch: ModelPatch): Async<WorkerModel, "invalid-model" \| "model-not-found">; applyScoring(ref: ModelRef, s: ModelScoring): Async<WorkerModel, "model-not-found">; reportCacheLoss(ref: ModelRef): Async<WorkerModel, "model-not-found">; candidates(q: { role: SessionRole; frontierAllowed: boolean }): Promise<readonly ModelCandidate[]>; offeredEfforts(ref: ModelRef): Promise<readonly Effort[]>; readonly slots: SlotLedger }` | yes |
| `createModelPools` | new | `(deps: { repo: PoolsRepository; probe: AgentProbe; registry: ModelRegistry; limits: SessionLimits; clock: Clock; logger: Logger; tracer: Tracer; probeTimeoutMs?: number }) => ModelPools` (synchronous; its ledger reads agent and model limits from `repo` at each acquire) | yes |
| Span names | new | `pools.add-orchestrator-model`, `pools.remove-orchestrator-model`, `pools.add-agent`, `pools.edit-agent`, `pools.check-agent`, `pools.edit-model`, `pools.apply-scoring`, `pools.report-cache-loss`; attributes `agent.id`, `error.code` | yes |
| `createAcpProbe` | new (`./server`) | `() => AgentProbe` | yes |
| `piModelRegistry` | new (`./server`) | `() => ModelRegistry` over `getBuiltinProviders`/`getBuiltinModels` from `@earendil-works/pi-ai/providers/all` | yes |
| `ScriptedAgentProbe`, `StaticModelRegistry` | new (`./fakes`) | `new ScriptedAgentProbe(map: Record<string, Result<ProbeReport, DomainError<CheckFailureCode>>>)` keyed by agent id; `new StaticModelRegistry(entries: readonly RegistryEntry[])` | yes |
| Fake ACP agent | new (file format) | `packages/model-pools/test/fixtures/fake-acp-agent.ts`, run as `bun <path> <scenario.json>`; scenario `{ mode?: "normal" \| "hang-initialize" \| "hang-set-config" \| "no-model-option" \| "garbage-stdout" \| "exit-after-initialize"; models: { id: string; levels: string[] }[]; close?: boolean; record: string }`; appends `{"pid":n}` then one JSON line per received method to `record` | no |
| `AppDatabase` | modified (web) | `… & PoolsTables` | no |
| `ModelPoolsToken` | new (web) | `token<ModelPools>("ModelPools")` | no |
| `AppAdapters` | modified (web) | adds `agentProbe?: AgentProbe` (default `createAcpProbe()`) and `modelRegistry?: ModelRegistry` (default `piModelRegistry()`) | no |

---

## Task 1: Decider contract: cache-breaking trait — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/decider/port.ts:87`, `packages/contracts/src/ports/decider/validate.ts:100-105`, `packages/contracts/src/ports/decider/validate.test.ts:51,121-153`, `packages/contracts/src/testing/decider.ts:83,159,178-180` (the fakes do not name the field)

**Interfaces:**
- Produces: `ModelScoring`, `validateModelScoring` (Contracts).

- [ ] **Step 1: Update `validate.test.ts`.**
  - `const scoring` no longer has the trait.
  - `effortChangeBreaksCache: true` and `false` are `ok` and keep the value.
  - The trait absent is `ok`, and `"effortChangeBreaksCache" in value` is `false`.
  - `"unknown"` and `"maybe"` are `invalid-answer`.
  - Replace the old `effortChangeKeepsCache` cases.
- [ ] **Step 2: Update the contract suite in `testing/decider.ts`.**
  - `scoringAnswer()` has no trait.
  - The test "scoring carries the cache-breaking trait" answers `{ effortChangeBreaksCache: true }`, expects `true`, then answers without the field and expects `undefined`.
  - The out-of-set test uses `effortChangeBreaksCache: "unknown"`.
- [ ] **Step 3: Run** `bun test packages/contracts`. Expected: FAIL.
- [ ] **Step 4: Implement** the `ModelScoring` shape in `port.ts` and the validation in `validate.ts`, with the message from Contracts.
- [ ] **Step 5: Run** `bun test packages/contracts`, then `bun run check`. Expected: PASS. `rg effortChangeKeepsCache packages apps` returns nothing.
- [ ] **Step 6: Commit** `feat(contracts): carry effort-change-breaks-cache on model scoring`.

---

## Task 2: Model pools package and pure domain — implements 2

**Covers:** 2.1–2.7
**Difficulty:** Normal
**Blocked by:** Task 1 (`applyScoring` uses the new `ModelScoring`, and the typecheck gate needs it)

**Files:**
- Create:
  - `packages/model-pools/package.json`
  - `src/index.ts`, `src/server/index.ts`, `src/fakes/index.ts`, `src/testing/index.ts` (entry stubs; later tasks only append exports)
  - `src/domain/{values,issues,validate-agent,validate-model-edit,cache-trait,rediscover,sources,offer}.ts`, with a `*.test.ts` beside each
  - `tests/repo/model-pools-guard.test.ts`, `tests/repo/model-pools-entries.test.ts`
- Modify: `bun.lock`

**Interfaces:**
- Produces: every domain contract (`PI_AI_AGENT_ID` … `validateAgentPatch`), `RegistryEntry`, `ModelRegistry`, `ProbeReport` and `CheckFailureCode`, exported from the root entry `src/index.ts`. The root entry never exports the store, the server or the adapters; those go in `./server` (`src/server/index.ts`).

- [ ] **Step 1: Scaffold the package.**
  - Copy `packages/sample` and name it `@livespec/model-pools`.
  - Exports:
    - `.` → `./src/index.ts`
    - `./server` → `./src/server/index.ts`
    - `./fakes` → `./src/fakes/index.ts`
    - `./testing` → `./src/testing/index.ts`
  - Dependencies:
    - `@livespec/contracts` and `@livespec/store` (`workspace:*`)
    - `kysely` `0.29.9`
    - `@agentclientprotocol/sdk` `2.13.0`
    - `@earendil-works/pi-ai` `1.8.0`
  - Run `bun install`. Only this task touches `package.json` and `bun.lock` in the package.
  - Write `tests/repo/model-pools-guard.test.ts` modelled on `projects-guard.test.ts`. It checks two things, which together cover the scenario "Domain stays pure":
    - domain files import only `@livespec/contracts` or relative paths, and contain no impure calls;
    - `src/index.ts` (the root entry) imports nothing from `kysely`, `@agentclientprotocol/sdk`, `@earendil-works/pi-ai` or `./server`.
  - Write `tests/repo/model-pools-entries.test.ts` modelled on `projects-entries.test.ts`. Each entry is importable; later tasks add the assertions for their exports.
- [ ] **Step 2: Write the failing domain tests.**
  - `validate-agent.test.ts`
    - "reserved id": `pi-ai` → issues include `id`.
    - "invalid fields": `command ""`, `skillDelivery "copy"`, `sessionLimit 0` → paths `command`, `skillDelivery`, `sessionLimit`.
    - "valid agent": defaults are `args []` and `enabled true`.
    - `validateAgentPatch` with `sessionLimit 4` and `args ["--verbose"]`.
  - `validate-model-edit.test.ts`
    - `scores.frontend 1.2` → `invalid-model` at the path `scores.frontend`.
    - Cost `-1` → path `cost.input`.
    - `sessionLimit 0` → path `sessionLimit`.
    - A tier, scores or trait edit records the source `user`.
    - `null` clears the field, and clearing `tier` or `breaksCache` also clears its source.
    - `scores` merge per key, and `cost` replaces the whole cost.
  - `cache-trait.test.ts`
    - `supportsMidConvoEffort: true` → `false` with `"seed"`.
    - `anthropic` without the flag → `true`.
    - `openrouter` without the flag → unset.
    - `undefined` → `{}`.
  - `rediscover.test.ts`
    - A new model is disabled and available, with no tier or scores. Cost and trait come from the registry, and the levels are stored.
    - A kept model keeps its tier `deep`, its enabled flag, a user cost and a seed trait, and only its levels change.
    - A missing model gets `available false` and keeps everything else.
    - A returning model becomes `available true`.
    - Duplicate ids in the report give one model (Review Focus 5).
    - `rediscover` passes the whole model id to `lookup`: an inline recording stub sees `openrouter/meta/llama-4:free` (Review Focus 2; the split itself is tested in Task 4).
    - The result is the full list: models of other agents are returned unchanged.
    - Scenario "Discovered model defaults" with `local/qwen`.
  - `sources.test.ts`
    - Scoring fills an unscored model, with `decider` sources.
    - Scoring does not override the `user` tier `deep`.
    - Scoring without a trait leaves the trait unchanged.
    - Measured loss turns `false/user` into `true/measured`.
    - `applySeed` does not replace `false/decider`.
  - `offer.test.ts`
    - Levels `off, minimal, high, low, xhigh` → `low, high, xhigh`.
    - `blendedCost({input:3, output:15})` is `6`; it is `undefined` when output is missing.
- [ ] **Step 3: Run** `bun test packages/model-pools tests/repo/model-pools-guard.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement the domain files** with the Contracts signatures.
  - `issues.ts` mirrors `projects/src/domain/issues.ts`, using codes `invalid-agent` and `invalid-model`.
  - `rediscover(current, agentId, report, registry)` takes every stored model and returns the full list. It matches by `modelId` under `agentId`, and keeps models of other agents untouched.
  - Put the `ModelRegistry` type and the `ProbeReport` type in `src/domain/values.ts`, because `rediscover` needs them.
- [ ] **Step 5: Run** the same tests, then `bun run check`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(model-pools): pool domain values, validation, seeding and precedence`.

---

## Task 3: Pools store and repository — implements 3

**Covers:** 3.1–3.4
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create:
  - `packages/model-pools/src/store/{schema,migrations,pools-repository,index}.ts`
  - `src/server/ports.ts` (`PoolsRepository` only)
  - `src/store/rows.ts`
  - `src/fakes/repository.ts`
  - `src/testing/repository-contract.ts`
- Modify: `src/server/index.ts`, `src/fakes/index.ts`, `src/testing/index.ts`, `tests/repo/model-pools-entries.test.ts` (append exports and their entry assertions)
- Tests:
  - `src/store/migrations.test.ts`
  - `src/store/pools-repository.test.ts`
  - `src/fakes/repository.test.ts`

**Interfaces:**
- Consumes: the domain types (Task 2).
- Produces: `PoolsTables`, `poolsMigrations`, `PoolsRepository`, `sqlitePoolsRepository` and `InMemoryPoolsRepository`, plus `poolsRepositoryContract(make: () => Promise<{ repo: PoolsRepository; dispose(): Promise<void> }>)` from `./testing`.

- [ ] **Step 1: Write the failing tests.**
  - The migration test, on `createTestStore({ modules: [poolsMigrations] })`, checks that the three tables exist.
  - The contract suite covers:
    - orchestrator insert, list and remove; a duplicate gives `model-exists`;
    - agent insert, find and save (including `lastCheck`, with `Date` round-tripped); a duplicate gives `agent-exists`;
    - `saveModels` upserts, and `listModels(agentId)` filters;
    - `openrouter/meta/llama-4:free` round-trips (Review Focus 2).
  - The SQLite-only tests:
    - Overwrite `pool_models.data` with `{"tier":"huge"}`; `listModels` must throw a message that contains `pi` and the model id.
    - The same happens for a score of `2` and for a `breaksCacheSource` of `"guess"`.
    - Overwrite `pool_agents.skill_delivery` with `copy`; `listAgents` must throw a message that contains the agent id.
- [ ] **Step 2: Run** `bun test packages/model-pools/src/store packages/model-pools/src/fakes`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Write the migration SQL as in the Contracts `PoolsTables` row.
  - The repository serialises `Date` as ISO text in JSON.
  - Reads validate fully through `parseStoredModel` and `parseStoredAgent` in `src/store/rows.ts`. These reuse the domain value sets and ranges, so values are checked as well as the shape.
- [ ] **Step 4: Run** the tests, then `bun run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(model-pools): pools migrations and repositories`.

---

## Task 4: Agent probe and pi registry adapters — implements 4

**Covers:** 4.1–4.5
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create:
  - `src/adapters/ports.ts` (`AgentProbe`)
  - `src/adapters/acp-probe/{process,session,map-error,index}.ts`
  - `src/adapters/pi-registry.ts`
  - `src/fakes/{probe,registry}.ts`
  - `test/fixtures/fake-acp-agent.ts`, `test/fixtures/paths.ts`
- Modify: `src/server/index.ts`, `src/fakes/index.ts`, `tests/repo/model-pools-entries.test.ts` (append exports and their entry assertions)
- Tests:
  - `src/adapters/acp-probe/acp-probe.test.ts`
  - `src/adapters/pi-registry.test.ts`
  - `src/fakes/probe.test.ts`, `src/fakes/registry.test.ts`

**Interfaces:**
- Consumes: `WorkerAgent`, `ProbeReport`, `RegistryEntry`, `CheckFailureCode` (Task 2).
- Produces:
  - `AgentProbe`, declared in `src/adapters/ports.ts`. The server imports it from there.
  - `createAcpProbe` and `piModelRegistry` (`./server`).
  - `ScriptedAgentProbe` and `StaticModelRegistry` (`./fakes`).
  - `fakeAgentCommand(scenario)` from `test/fixtures/paths.ts`. It returns `{ command: process.execPath, args: [<absolute fixture path from import.meta.dir>, <absolute scenario path>] }`, and Task 6 uses it.

- [ ] **Step 1: SDK smoke test.** In `acp-probe.test.ts`, assert that `client`, `agent`, `ndJsonStream` and `PROTOCOL_VERSION === 1` are exported from `@agentclientprotocol/sdk`. The SDK 2.13.0 API is `client()` / `agent()` returning `ClientApp` / `AgentApp`, with `.connect(stream)` returning a connection whose `.agent.request(method, params)` / `.client` sends requests. There is no `ClientSideConnection` class.
- [ ] **Step 2: Write the fixture** `test/fixtures/fake-acp-agent.ts`.
  - It uses `agent().onRequest(...)` with `ndJsonStream` over `Bun.stdout` / `Bun.stdin`, following the scenario format in Contracts.
  - The `model` option has category `model`. The `thinkingLevel` option has category `thought_level` and holds the levels of the currently selected model.
  - `set_config_option` on `model` switches the current model.
  - `agentCapabilities.sessionCapabilities.close` is advertised only when `close` is true.
- [ ] **Step 3: Write the failing tests in `acp-probe.test.ts`.** Each test gets its own temp dir for the scenario and record files.
  - "Models are discovered from a fake ACP agent": two models with their levels.
  - "Probe session is closed": the record contains `session/close` before the process ends.
  - "Command that cannot start": command `/nonexistent/acp` → `start-failed`, and the message contains `/nonexistent/acp`.
  - "Agent that never answers": `hang-initialize` with `timeoutMs 200` → `timeout`. Then `process.kill(pid, 0)` throws, read from the recorded pid.
  - "Agent that hangs after the session is opened": `hang-set-config` behaves the same way.
  - "Agent without a model option": `protocol-error`, and the message contains `no model option`.
  - Review Focus 1: `garbage-stdout` with `timeoutMs 500` → `protocol-error`, with no unhandled rejection.
    - The fixture prints a non-JSON line and then stays silent.
    - The SDK's parse error on that line must surface as `protocol-error`. If the SDK drops unparsable lines silently, the probe also fails on the first stdout line that is not JSON.
  - Review Focus 3: `exit-after-initialize` → `protocol-error` within 2000 ms.
  - Every test builds the command with `fakeAgentCommand`, which uses absolute paths, because the probe runs in a fresh temp dir.
- [ ] **Step 4: Write the failing tests in `pi-registry.test.ts` and `fakes/registry.test.ts`.**
  - For "Seed against pi's real catalog", `seedTrait(piModelRegistry().lookup("anthropic/claude-opus-5"))` gives `breaksCache false`, and `google/gemini-4-neon` gives `true`.
  - `lookup("acme/none")` is `undefined`.
  - The first-`/` split works on a real slash id: `lookup("vercel-ai-gateway/alibaba/qwen-3-14b")` is defined with provider `vercel-ai-gateway`. `StaticModelRegistry` behaves the same for `openrouter/meta/llama-4:free` (Review Focus 2).
- [ ] **Step 5: Run** `bun test packages/model-pools/src/adapters`. Expected: FAIL.
- [ ] **Step 6: Implement `createAcpProbe`** in three files plus the composing `index.ts`.
  - `process.ts` handles the process lifecycle:
    - Spawn with `Bun.spawn([command, ...args], { stdin: "pipe", stdout: "pipe", stderr: "pipe", cwd })`, where `cwd` comes from `mkdtemp`.
    - Adapt the `FileSink` stdin to a `WritableStream<Uint8Array>`.
    - Drain stderr into a bounded buffer of 4 KiB, used in failure messages.
    - Kill the process and remove the temp dir in `finally`.
  - `session.ts` runs the protocol: `client().connect(ndJsonStream(...))`, then `initialize` with `protocolVersion: PROTOCOL_VERSION` and `clientCapabilities: {}`, then `session/new`, then per-model `session/set_config_option`, then `session/close` when the agent advertises it.
    - The client refuses every agent→client request and ignores `session/update`.
  - `map-error.ts` maps failures to the codes: a spawn throw (ENOENT) is `start-failed`; JSON-RPC errors, process exit and unparsable output are `protocol-error`.
  - `index.ts` races the whole sequence against `timeoutMs` (default `30_000`) and against the process `exited` promise.
- [ ] **Step 7: Implement `piModelRegistry`** as a lazily built `Map` keyed by `provider/id`. Cost fields are copied without `tiers`.
- [ ] **Step 8: Implement the fakes.** `ScriptedAgentProbe` returns the scripted result per agent id and records calls. `StaticModelRegistry` looks up by `provider/id`.
- [ ] **Step 9: Run** the tests, then `bun run check`. Expected: PASS.
- [ ] **Step 10: Commit** `feat(model-pools): ACP probe and pi registry adapters`.

---

## Task 5: Slot ledger — implements 5

**Covers:** 5.1
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/model-pools/src/server/slot-ledger.ts`, `src/server/slot-ledger.test.ts`.
- Modify: `src/server/index.ts`, `tests/repo/model-pools-entries.test.ts` (export `createSlotLedger` and its types; entry assertion)

Tasks 3, 4 and 5 each only append lines to the shared index files and the entries test. If two of them run in parallel lanes, the merge conflict is append-only: keep both sides.

**Interfaces:**
- Consumes: `ModelRef`, `SessionId`, `SessionRole` (contracts).
- Produces: `SlotLedger`, `createSlotLedger`, `SessionLimits`, `SlotRequest`, `SlotPurpose`, `SlotLimitKind` (Contracts).

- [ ] **Step 1: Write the failing tests.** The limits come from a mutable object. Each test is named after its spec scenario:
  - "Agent limit is enforced" (`claude-code` limit 2);
  - "Model limit is enforced" (`openai/sol-6.2` limit 3, agent `pi` limit 6);
  - "Release frees the slot";
  - "Total limit";
  - "User-wake reserve";
  - "First full limit is named";
  - "Shaping limit";
  - "Acquire is idempotent per session";
  - "Orchestrator role is refused";
  - `wouldFit` holds no slot;
  - "limits lowered below held slots": hold 3 slots, set the total to 1, a new `work` acquire is refused naming `total`, and acquiring again with a held session id is `ok` (Review Focus 4).
- [ ] **Step 2: Run** `bun test packages/model-pools/src/server/slot-ledger.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Back the ledger with `Map<SessionId, SlotRequest>`.
  - Check for a held session id first, before any limit or role check, and return the held slot.
  - Check the limits in the spec order.
  - Run each `acquire` after the previous one settles, using one internal promise chain. Add the test `concurrent acquires do not overbook`: with agent limit 1, `Promise.all` of two acquires gives exactly one `ok`.
  - For `user-wake`, use `total < totalSessions + 1`.
  - Count shaping slots by role.
- [ ] **Step 4: Run** the tests, then `bun run check`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(model-pools): slot ledger with agent, model and app limits`.

---

## Task 6: Model pools service — implements 6

**Covers:** 6.1–6.4
**Difficulty:** Hard
**Blocked by:** Task 3, Task 4, Task 5

**Files:**
- Create:
  - `packages/model-pools/src/server/{model-pools,traced,serial}.ts`
  - `src/server/pools/{orchestrator-pool,agent-pool,model-edits,candidates}.ts`
  - `src/server/model-pools.test.ts`, `src/server/model-pools.e2e.test.ts`
- Modify: `src/server/index.ts` (append exports), `tests/repo/model-pools-entries.test.ts`.

**Interfaces:**
- Consumes: `PoolsRepository`, `AgentProbe`, `ModelRegistry`, `createSlotLedger`, `SessionLimits`, domain functions.
- Produces: `ModelPools`, `createModelPools` (Contracts).

- [ ] **Step 1: Write the failing tests in `model-pools.test.ts`.** They use `InMemoryPoolsRepository`, `ScriptedAgentProbe`, `StaticModelRegistry`, `ManualClock` and `RecordingTracer`. Each test is named after its spec scenario:
  - Orchestrator: "Known model is added", "Unknown model is refused", "Duplicate model is refused", "Removing an orchestrator model".
  - Agents: "Agent is added", "Duplicate agent is refused", "Reserved id is refused", "Invalid fields are refused", "Agent is edited" (disabled → no candidates).
  - Checks:
    - A failed check stores `lastCheck` with its code and message at the clock time, and leaves the models unchanged.
    - A successful check applies `rediscover`.
  - "New model starts disabled", "Missing model is kept as unavailable", "Rediscovery does not re-seed", "Returning model becomes available".
  - Model edits: "User edits a model", "Out-of-range score is refused", "Unknown model" (`model-not-found`).
  - Trait sources: "Decider scoring fills an unscored model", "User value wins over the decider", "Measured loss flags the model" (via `reportCacheLoss`).
  - Candidates:
    - "Ineligible models are left out", "Full agent hides its models", "Full shaping limit hides shaping candidates only", "Blended cost" (`costPerMTokens 6`).
    - An agent whose last check failed lists no candidates, and neither does an agent that was never checked.
    - Role `orchestrator` lists no candidates.
    - `offeredEfforts(ref)`.
  - Ledger limits: an agent limit edited through `editAgent` is enforced by `slots` at once.
  - Tracing: "Agent check is traced" (`pools.check-agent`, `agent.id` `pi`). A refused `addAgent` records `error.code` `agent-exists`.
  - Concurrency, `edit during a slow check survives`:
    - The `ScriptedAgentProbe` result waits on a deferred promise.
    - `checkAgent` starts, then `editModel` is issued, then the deferred resolves.
    - The model keeps the edit (Rediscovery keeps edits).
- [ ] **Step 2: Write `model-pools.e2e.test.ts`.** It uses `createTestStore` with `poolsMigrations`, `sqlitePoolsRepository`, `createAcpProbe()` against the fixture, and `piModelRegistry()`. This is the acceptance test.
  1. Add agent `pi` with the `fakeAgentCommand` of a scenario with the models `anthropic/claude-opus-5` (levels `off, low, high`) and `anthropic/claude-sonnet-5` (levels `low, medium`). `SessionLimits` returns a constant `{ totalSessions: 8, shapingSessions: 2 }`.
  2. `checkAgent` returns `ok`. Both models are listed. opus-5 has `breaksCache false` and sonnet-5 has `true` (the trait is imported from pi's registry).
  3. Enable both models, set tier `deep`, set the opus-5 limit to 1 and the agent limit to 2.
  4. Acquire one slot on opus-5. A second acquire on opus-5 is refused naming `model`. One acquire on sonnet-5 succeeds. A further acquire is refused naming `agent`.
- [ ] **Step 3: Run** `bun test packages/model-pools/src/server`. Expected: FAIL.
- [ ] **Step 4: Implement `createModelPools`** as a thin composer over the four area modules in `src/server/pools/`. Each module takes the deps it needs and returns its commands.
  - `serial.ts` exports `createSerial(): <T>(fn: () => Promise<T>) => Promise<T>`, one promise chain. Every mutating command runs through it: orchestrator add and remove, agent add and edit, the write half of a check, model edit, scoring and cache loss.
  - `checkAgent` runs the probe outside the chain. Its write half reads `listModels()` inside the chain, after the probe returns, then applies `rediscover` and saves.
  - Build the ledger with `agentLimit: async (id) => (await repo.findAgent(id))?.sessionLimit` and `modelLimit: async (ref) => (await repo.findModel(ref))?.sessionLimit`.
  - `traced` is copied from `projects/src/server/traced.ts`, not imported, so the package does not depend on `projects`.
  - `candidates` filters through the domain functions and `slots.wouldFit({ model, role, purpose: "work" })`.
  - `checkAgent` passes `probeTimeoutMs`, and logs failures at `warn` with the agent id.
- [ ] **Step 5: Run** the tests, then `bun run check`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(model-pools): model pools service with discovery, edits and candidates`.

---

## Task 7: Composition root wiring — implements 7

**Covers:** 7.1–7.5
**Difficulty:** Normal
**Blocked by:** Task 1, Task 6

**Files:**
- Modify:
  - `apps/web/package.json`
  - `apps/web/src/lib/server/composition/{tokens,wire,compose}.ts`
  - `tests/web/composition/{wire,compose}.test.ts`
  - `docs/design/workbench/{01-workflow,20-agents,04-change-briefs}.md`
  - `scripts/design/briefs.ts`

**Interfaces:**
- Consumes: `createModelPools`, `poolsMigrations`, `createAcpProbe`, `piModelRegistry`, `sqlitePoolsRepository`, `AppSettingsToken`.
- Produces: `ModelPoolsToken`, `AppDatabase` with `PoolsTables`, `AppAdapters.agentProbe` and `AppAdapters.modelRegistry`.

- [ ] **Step 1: Update the composition tests.**
  - In `wire.test.ts`, add `poolsMigrations` to `MODULES` and resolve `ModelPoolsToken` in "container from fakes", using `ScriptedAgentProbe` and `StaticModelRegistry` as adapters.
  - In `compose.test.ts`, "Container from AppConfig" also expects the `pools` migration and the token.
  - New test "Model pools service uses the app store and limits":
    1. Add `anthropic/claude-opus-5` to the orchestrator pool and read it back from `<data dir>/livespec.db`.
    2. Change the app settings to `totalSessions 1` through `AppSettingsToken` (`change(1, { limits: { totalSessions: 1, shapingSessions: 1 } })`).
    3. Acquire one `work` slot for a model ref with agent `pi`. To give the agent a limit, add agent `pi` with limit 6 first.
    4. A second acquire is refused naming `total`.
- [ ] **Step 2: Run** `bun test tests/web/composition`. Expected: FAIL.
- [ ] **Step 3: Implement the wiring.**
  - Add `PoolsTables` and `ModelPoolsToken` to `tokens.ts`.
  - In `wireApp`, bind `ModelPoolsToken` as a `singleton((r) => createModelPools({...}))`. The factory is synchronous, as `@livespec/di` requires.
  - Pass it `sqlitePoolsRepository(store)`, `a.agentProbe ?? createAcpProbe()`, `a.modelRegistry ?? piModelRegistry()` and `limits: async () => (await r.resolve(AppSettingsToken).get()).value.limits`, plus the clock, logger and tracer.
  - In `composeApp`, add `poolsMigrations` after `docsMigrations`.
  - Add `"@livespec/model-pools": "workspace:*"` to `apps/web/package.json`, then run `bun install`.
- [ ] **Step 4: Update the design docs.**
  - Replace `effort-change-keeps-cache` with `effort-change-breaks-cache` (default unset; only models known to lose the cache are flagged). The places to change are:
    - `01-workflow.md:310`;
    - `20-agents.md:1191` and its rule bullets;
    - `scripts/design/briefs.ts:449,742`;
    - the same lines of `04-change-briefs.md`, edited by hand to match `briefs.ts`. The renderer needs an external rows file, so it is not re-run.
  - Rephrase "only when the model keeps its prompt cache" as "only when the model is not flagged".
- [ ] **Step 5: Run** `bun run check`. Expected: PASS. `rg "keeps-cache" docs packages apps scripts` returns nothing.
- [ ] **Step 6: Commit** `feat(web): wire model pools into the composition root`.

---

## Scenario → test

**domain-contracts**
- Valid session answer is returned → `packages/contracts/src/testing/decider.ts` (unchanged)
- Build-mode answer is returned → same (unchanged)
- Scoring answer is returned → same, `a scoring answer is returned`
- Scoring carries the cache-breaking trait → same, `scoring carries the cache-breaking trait` (Task 1)
- Answer naming an unoffered model is invalid → same (unchanged)
- Answer naming an unoffered effort is invalid → same (unchanged)
- Out-of-set values are invalid → same, plus `validate.test.ts` `"unknown"` case (Task 1)
- Incomplete scoring is invalid → same (unchanged)
- Timeout is a value → same (unchanged)

**composition-root**
- Container from AppConfig → `tests/web/composition/compose.test.ts` (extended, Task 7)
- App settings default from the home directory, Settings reach the adapters, Store is closed last, Tea config path reaches the forge services, No DSN binds the no-op tracer, DSN binds the Sentry adapters, Durable docs service uses the app store → existing `compose.test.ts` tests (unchanged)
- Container from fakes, Wired item sources feed the index → `tests/web/composition/wire.test.ts` (extended with `ModelPoolsToken`, Task 7)
- Model pools service uses the app store and limits → `compose.test.ts` `model pools service uses the app store and limits` (Task 7)

**model-pools**
- Fake and SQLite repositories behave alike → `src/store/pools-repository.test.ts` and `src/fakes/repository.test.ts` running `poolsRepositoryContract` (Task 3)
- Domain stays pure → `tests/repo/model-pools-guard.test.ts` (Task 2)
- Known model is added, Unknown model is refused, Duplicate model is refused, Removing an orchestrator model → `src/server/model-pools.test.ts` (Task 6)
- Duplicate agent is refused, Agent is edited, Agent is added, Reserved id is refused, Invalid fields are refused → `model-pools.test.ts` (Task 6); field rules also in `src/domain/validate-agent.test.ts` (Task 2)
- Models are discovered from a fake ACP agent → `src/adapters/acp-probe/acp-probe.test.ts` (Task 4) and `src/server/model-pools.e2e.test.ts` (Task 6)
- Probe session is closed, Command that cannot start, Agent that never answers, Agent that hangs after the session is opened, Agent without a model option → `acp-probe.test.ts` (Task 4); storing the result → `model-pools.test.ts` (Task 6)
- New model starts disabled, Missing model is kept as unavailable, Rediscovery does not re-seed, Returning model becomes available, Discovered model defaults → `src/domain/rediscover.test.ts` (Task 2) and `model-pools.test.ts` (Task 6)
- User edits a model, Out-of-range score is refused → `src/domain/validate-model-edit.test.ts` (Task 2) and `model-pools.test.ts` (Task 6)
- Unknown model → `model-pools.test.ts` (Task 6)
- Levels are mapped to efforts → `src/domain/offer.test.ts` (Task 2)
- Model that keeps the cache, Known-losing provider without the flag, Model outside the registry → `src/domain/cache-trait.test.ts` (Task 2)
- Seed against pi's real catalog → `src/adapters/pi-registry.test.ts` (Task 4)
- Decider scoring fills an unscored model, User value wins over the decider, Seed does not replace a decided trait, Measured loss flags the model → `src/domain/sources.test.ts` (Task 2) and `model-pools.test.ts` (Task 6)
- Agent limit is enforced, Model limit is enforced, Release frees the slot, Total limit, User-wake reserve, First full limit is named, Shaping limit, Acquire is idempotent per session, Orchestrator role is refused → `src/server/slot-ledger.test.ts` (Task 5); agent and model limits also in `model-pools.e2e.test.ts` (Task 6)
- Ineligible models are left out, Full agent hides its models, Full shaping limit hides shaping candidates only, Blended cost → `model-pools.test.ts` (Task 6); cost formula also in `offer.test.ts` (Task 2)
- Agent check is traced → `model-pools.test.ts` (Task 6)
