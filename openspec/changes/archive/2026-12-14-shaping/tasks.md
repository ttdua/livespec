## 1. Shaping event types in the domain catalog

Blocked by: none

- [x] 1.1 Add `shaping.activated`, `shaping.declined` and `shaping.step-recorded` with their payloads to `packages/contracts/src/events/catalog.ts` and update `catalog.test.ts` (41 types, samples, exhaustive switch, lifecycle sample scenario)
- [x] 1.2 Handle the three types in `packages/usage/src/store/facts-projector.ts` (ignored, like the other Shaping events) so the exhaustive switch type-checks

## 2. Change writes inside a caller's transaction

Blocked by: none

- [x] 2.1 Extract the create, append-context and stage-read logic of `@livespec/changes` into `createInUnit`, `appendContextInUnit` and `stagesInUnit`, which write and record events only through a given unit and bump the board once per unit and project
- [x] 2.2 Make `ChangesService.create` and `appendContext` thin wrappers that open their own unit and publish after commit; existing change-lifecycle tests stay green unchanged
- [x] 2.3 Tests for the four `change-lifecycle` scenarios (rollback with the caller, publish through the caller, one board bump per unit, same rules as the service) and export the functions from the root entry

## 3. Shapings package scaffold, domain types and validation

Blocked by: 1

- [x] 3.1 Create `packages/shapings` from `packages/sample` (`@livespec/shapings`, root, `fakes`, `testing` entries, allowed dependencies only) and add `tests/repo/shapings-entries.test.ts` and `tests/repo/shapings-guard.test.ts` (entries, dependencies, forbidden imports, pure domain)
- [x] 3.2 Domain types: Shaping, stage, sources, related issues, findings and evidence, brief, outcome, timeline step kinds, actors, error codes
- [x] 3.3 Validation of open input, sources, findings and the brief (base-name rule, unique bases, covers, proposed dependency cycle, no-change reason), each reporting every issue with dotted paths
- [x] 3.4 Pure decisions: open (active or queued), add sources (version dedup), record related issues, record findings, submit brief, request changes, decline, approve, activation, derived status, approval order (topological), context package text and the forge effect plan

## 4. Persistence: migrations, SQLite and in-memory repositories

Blocked by: 3

- [x] 4.1 Repository port and the `shapings` migration set (tables `shaping`, `shaping_source`, `shaping_related_issue`, `shaping_finding`, `shaping_step`, `shaping_board`)
- [x] 4.2 SQLite repository with fixed-query list reads and optimistic saves
- [x] 4.3 In-memory repository in `fakes` and the repository contract suite in `testing`, run against both

## 5. Shapings service: atomic commands, effects and reads

Blocked by: 4

- [x] 5.1 Ports (`PackPins`, `ShapingLimit`, `ShapingSignals`, `ShapingForge`, and the in-unit `ShapingReviews`, `ChangeCreator`) and their fakes; the in-unit fakes write through the unit to tables of a `shapingfakes` migration set so they roll back with it
- [x] 5.2 One-unit command runner and the commands open, addSources, recordRelatedIssues, recordFindings, submitBrief (review request in the unit), requestChanges, decline (activation in the unit), activateQueued, with steps, version bump, events after commit and `shapings.<command>` spans
- [x] 5.3 Atomic approval: pre-checks, ordered creation, amendments, outcome, forge effects and activation in one unit; any refusal rolls everything back
- [x] 5.4 Forge effect handlers (`shaping.issue-label`, `shaping.issue-comment` with marker, `shaping.change-issue`) over `ShapingForge`, tested through a real effect dispatcher on a test store with the forge fake
- [x] 5.5 Reads: `get`, `listShapings` (fixed queries, one call to signals), `timeline`, `shapingsVersion`
- [x] 5.6 Shaping holder source and its run of the `HolderSource` contract suite (the suite's held shaping gains a title)

## 6. Composition root wiring

Blocked by: 2, 5

- [x] 6.1 Migrate `shapings`, add adapters (pack pins over packs, change creator over the changes in-unit functions, limit over app settings, stateless reviews, forge per project over `projectForge`) and bind `ShapingsToken`
- [x] 6.2 Add the Shaping holder source to the holder list
- [x] 6.3 Bind one effects dispatcher with the Shaping handlers and a logging `onFailed`; at start retry every `failed` effect, then start it after composition, run `activateQueued` at start and on `app.settings-changed`, stop the dispatcher on disposal before the store
- [x] 6.4 Add `shapingsMigrations` to the module lists of `tests/web/composition/wire.test.ts` and `tests/web/support/sessions.ts`; composition tests: migrations from an older data directory, Shaping holds the pack, approved Shaping reaches the forge through the outbox, failed forge effects are retried at the next start, a failed approval leaves no change in the real changes service, dispatcher stops on dispose
- [x] 6.5 Run `bun run check`
