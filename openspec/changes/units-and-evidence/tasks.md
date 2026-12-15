## 1. Units changed event in the catalog

Blocked by: none

- [x] 1.1 Add `units.changed` (`changeId`, `version`) to `packages/contracts/src/events/catalog.ts` and update `packages/contracts/src/events/catalog.test.ts` (46 types, sample event) (spec domain-contracts: Domain event catalog)
- [x] 1.2 Handle the new type in every exhaustive switch over `DomainEvent["type"]` that `bun run typecheck` or `bun run lint` reports (known: `packages/usage/src/store/facts-projector.ts`)

## 2. Package scaffold and unit contract

Blocked by: 1

- [x] 2.1 Create `packages/units` from `packages/sample` with entries `.`, `./fakes`, `./testing` and the five allowed dependencies; add it to the root `package.json` devDependencies; add `tests/repo/units-entries.test.ts` and `tests/repo/units-guard.test.ts` (forbidden packages, pure domain) (Units package)
- [x] 2.2 Domain types in `packages/units/src/domain/`: plan, unit, contract, classification, receipt, amendment, status, error codes (design D2)
- [x] 2.3 Contract validation: `parsePlannedUnits` (valibot shape) in `src/validate/`, `checkContracts` in `src/domain/` for names, uniqueness within the plan, covers and scenarios against the change spec, files, one-line `Verify`, depends and cycles, every issue listed (Unit contract)
- [x] 2.4 Canonical contract form in the domain and `sha256Digest` in `src/server/`; tag inference table in the domain (Unit contract; Unit classification)

## 3. Domain decisions

Blocked by: 2

- [ ] 3.1 `decideWritePlan` (phase and lock refusals, match by name including dropped units, drop left-out units, base sha, proposer `main-agent` or advisor result) and `decideClassify` (Writing the plan; Unit classification)
- [ ] 3.2 Plan checks as pure functions: `units-format`, `coverage` with the coverage matrix, `unit-classification`, `verify-red-on-base` over base-run facts, `size-limits` with the delta and waiver rules (Plan checks; Verify red on base; Size limits)
- [ ] 3.3 Lock and unlock decisions; digest-scoped receipts (Plan lock)
- [ ] 3.4 `deriveStatus` with reasons, round and budget arithmetic, Stuck trigger and budget restart (Derived unit status; Fix-loop budget)
- [ ] 3.5 `decideStart` and `decideFinish` with the ordered refusals, trailer check over a first-parent commit list, receipt outcome from unit run, merge and change run (Start receipt; Clean worktree and unit trailer; Finish receipt and unit merge)
- [ ] 3.6 Amendment decisions: request validation of the resulting plan (an `add` name against every stored unit), apply on approve, reject otherwise (Unit amendments)
- [ ] 3.7 Build-side exit issues `unit-not-done` and `unit-not-merged` (Every unit done before leaving build)

## 4. Ports, fakes and repositories

Blocked by: 3

- [ ] 4.1 Ports in `packages/units/src/server/ports.ts`: `UnitRepository`, `ChangeFacts`, `ChangeSpec`, `PlanLimits`, `PlanGates`, `UnitWorkspace`, `VerifyRuns`, `BuildModeAdvisor`, `UnitRequests`, `UnitReviews` (design D12)
- [ ] 4.2 In-memory repository and a fake of every port in `src/fakes/`
- [ ] 4.3 Repository contract suite in `src/testing/` run against the fake
- [ ] 4.4 SQLite migrations (module `units`) and Kysely repository in `src/store/`, passing the same suite (Units persistence and tracing)

## 5. Units service: commands and plan

Blocked by: 4

- [ ] 5.1 `run-command.ts` in two shapes: plain commands (gather port facts outside the unit of work, decide and save inside it, one re-decide on a lost version) and effect commands (pre-decide, run effects outside any unit, record-decide with the effect results); bump the plan version and record `units.changed`, publish after commit; spans `units.<name>` with `error.code`, id-only logs (Units changed event; Units persistence and tracing)
- [ ] 5.2 `writePlan`, `classify`, `checkBase` with base runs started after commit (Writing the plan; Unit classification; Verify red on base)
- [ ] 5.3 `lock`, `unlock`, the handlers for `change.phase-entered` and `change.phase-returned`, and the lock and unlock fallbacks read from `ChangeFacts` (Plan lock)

## 6. Units service: start and finish

Blocked by: 5

- [ ] 6.1 `start` and `finish` as effect commands: worktree open, dirty check, commits and trailers, Verify runs, merge (or skip when already merged), change run, worktree removal, receipts, `unit.attempt-finished`, Stuck raise; one in-flight command per unit (Start receipt; Clean worktree and unit trailer; Finish receipt and unit merge; Attempt events; Fix-loop budget)

## 7. Units service: amendments, answers and reads

Blocked by: 6

- [ ] 7.1 `requestAmendment` and the `request.answered` / `request.withdrawn` handlers for amendments and Stuck answers (Unit amendments; Fix-loop budget)
- [ ] 7.2 `exitIssues` and `listUnits` with fixed repository and port-call counts; `unit` item source (Plan checks; Every unit done before leaving build; Unit list read; Unit reference items)

## 8. Composition

Blocked by: 7

- [ ] 8.1 `units-adapters.ts`: `ChangeFacts` (changes repository and pack flows), `ChangeSpec`, `PlanLimits`, `PlanGates`, `UnitWorkspace`, `VerifyRuns`, `BuildModeAdvisor`, `UnitRequests`, default `UnitReviews` (design D12)
- [ ] 8.2 `wire-units.ts`, tokens, migrations in `compose.ts` and in the web test supports that list migrations, the units exit check before the passed exit checks, event subscriptions started with the app and removed on disposal, `unit` item source in the projector; `unitReviews` in `AppAdapters` (spec composition-root: Composition root)
- [ ] 8.3 Composition tests: units migrations on an old data directory, unit exit check bound, unit item source feeds the index, leaving plan locks the plan
