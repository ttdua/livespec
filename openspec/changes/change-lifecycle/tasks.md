## 1. Catalog events

Blocked by: none

- [x] 1.1 Add `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded` with their payloads to `packages/contracts/src/events/catalog.ts`; update `catalog.test.ts` (37 types, Change lifecycle events scenario)
- [x] 1.2 Handle the new types wherever an exhaustive switch over `DomainEvent["type"]` fails the typecheck; run `bun run typecheck`

## 2. Package scaffold and pure domain

Blocked by: none

- [x] 2.1 Create `packages/changes` from `packages/sample` (`@livespec/changes`, exports `.`, `./fakes`, `./testing`; dependencies `@livespec/contracts`, `@livespec/store`, `kysely` exact) and run `bun install`
- [x] 2.2 Add `tests/repo/changes-entries.test.ts` (entries import, allowed dependencies only) and `tests/repo/changes-guard.test.ts` (pure domain, style of `projects-guard.test.ts`)
- [x] 2.3 Add the Change types (state union, pin, phase position, context package, timeline step, refusal codes) and `validateNewChange` with dotted field paths
- [x] 2.4 Add `allocateName` (pattern, ≤ 41, suffixes, truncation) with tests for every Change names scenario
- [x] 2.5 Add the dependency graph rule (`findCycle`) and the slot order with tests

## 3. Domain decisions: lifecycle, phase moves, status, scope

Blocked by: 1, 2

- [x] 3.1 Add decide functions for start, pause, resume, interrupt, abandon, context note, priority and dependencies, returning the new change, timeline steps and events
- [x] 3.2 Add `decideNextPhase` and `decideMerge` over a flow (phases, gates, loops) and exit facts (spec delta, gate approval and escalation per iteration, `planGate`, exit-check issues, dependency block), collecting every issue
- [x] 3.3 Add `decideReturn` (target validation, reason, iteration numbers, change-iterations count, `stuck-raised` at the cap, allowing Stuck answer restarting the count, `stuck-not-allowing`)
- [x] 3.4 Add status reasons and `deriveStatus` (reason → status map, precedence, `in-progress` fallback, `dependency-wait` rows, abandoned dependencies, closed statuses)
- [x] 3.5 Add `scopeState` (from the current phase position in the flow) and `decideScope` with a 16-cell table test

## 4. Persistence and fakes

Blocked by: 2

- [x] 4.1 Add the `changes` migration (`change`, `change_dependency`, `change_step`, `change_board`; unique project + name; idempotency key) and the Kysely repository
- [x] 4.2 Add the in-memory repository and a repository contract suite in `@livespec/changes/testing`; run it against both
- [x] 4.3 Add the port types (`PackFlows`, `ProjectRules`, `SpecDeltas`, `GateStatus`, `PhaseExitCheck`, `StatusSignalSource`, `MainSessions`, `InputSink`, `StuckRequests`) and in-memory fakes with tests

## 5. Changes service

Blocked by: 1, 3, 4

- [ ] 5.1 Add create (idempotent key, `followUpOf` checks), context note, priority, dependencies, pause, resume, interrupt and abandon as transactions that write steps, bump the board version and publish after commit, inside `changes.<command>` spans
- [ ] 5.2 Add Start (user actor only) with the pin, then `ensureMainSession` (session open and context Input, idempotent) and main session replacement
- [ ] 5.3 Add `nextPhase`, merge (ship exit conditions) and `returnToPhase` reading the pinned flow and the ports, with the Stuck request on the cap and the `dependency-wait` row
- [ ] 5.4 Add reads: `get`, `listChanges` (fixed query count, one call per signal source), `timeline`, `boardVersion`, `slotOrder`, `scopeOf`
- [ ] 5.5 Add the change holder source built from the repository alone; add a `kinds` option to the `HolderSource` contract suite of `@livespec/packs/testing` and run it against the change source with `kinds: ["change"]` (dev dependency)
- [ ] 5.6 Add service tests for every service scenario of the spec, including restart and rollback

## 6. Composition root

Blocked by: 1, 5

- [ ] 6.1 Add the `changes` migrations in `compose.ts`, `ChangesToken` in `tokens.ts`, and bind the changes service in `wire.ts` with adapters over packs, projects, durable docs and the Input queue, plus injectable defaults for the other ports
- [ ] 6.2 Put the change holder source first in the holder sources given to the pack guard and the packs service
- [ ] 6.3 Add composition tests: container resolves the changes service with the `changes` migrations applied, started change holds the pack, data directory from before the `changes` migrations

## 7. Design docs for other changes

Blocked by: none

- [ ] 7.1 Mirror the review-findings additions of issues #23, #24 and #25 in `scripts/design/briefs.ts` and `docs/design/workbench/04-change-briefs.md`
- [ ] 7.2 Record in the `change-lifecycle` brief and `01-workflow.md` that changes have no kind and that `nextPhase` and `returnToPhase` move phases; note the spec-init and fix briefs build on a change created with a base name and context package

## 8. Final gate

Blocked by: 1, 2, 3, 4, 5, 6, 7

- [ ] 8.1 Run `bun run check` and fix every failure
