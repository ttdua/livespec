## Why

Every later workflow change (shaping, requests, units, orchestrator, board,
timelines) needs a Change aggregate to attach to, and today none exists: the
pack pin has no owner, the pack switch guard binds an empty holder source, and
nothing derives a change's status. This change adds the aggregate so the flow
follows its pinned pack and its recorded facts, phases move only through
validated steps, and the UI can read every change and its status in one call.

## What Changes

- New package `@livespec/changes` with the Change aggregate:
  - create (not started) with a unique kebab-case name (≤ 41 characters,
    suffix `-2`, `-3`, … assigned by the application), priority, `dependsOn`,
    `followUpOf` and a context package;
  - Start (pins the pack version resolved by `workflow-packs`, opens the main
    session, delivers the context package), Pause, Resume, Interrupt, Abandon,
    new main session with handoff, merge recorded;
  - `nextPhase`: validates the exit conditions of the current phase and moves
    exactly one phase forward, listing every missing condition when refused;
    in define, no spec delta moves straight to plan; recording a merge checks
    the ship phase's exit conditions the same way;
  - `returnToPhase`: validated return to any earlier phase, with reason;
    the change-iterations cap (pack loop, default 3) raises a Stuck request
    instead of refusing;
  - derived status with the approved precedence and every reason; priority
    order; `dependsOn` with cycle refusal and the `dependencyBlock` setting;
  - the scope rule table; the timeline of step records;
  - `listChanges(projectId)` and a project board version bumped by every
    change event; the change holder source for the pack switch guard.
- New change events in the domain event catalog so every timeline row has an
  event that the board version follows (priority, dependencies, phase return,
  main session replaced, and a step-recorded event for the other rows).
- The composition root binds the changes service and the change holder source.

**Change kinds**
- From: issue #21 scope "Kinds: normal, `spec-init`, fix without spec change".
- To: no change kinds; one change type whose steps follow the pinned pack and
  recorded facts (a spec delta exists or not).
- Reason: a kind declared up front is wrong when the work turns out different
  (a fix that needs a spec change) and adds a decision layer between the pack
  and the context package.
- Impact: non-breaking (nothing stores kinds yet); `spec-init` #48 creates a
  change with a base name and a template context package; `fix-without-spec-change`
  #47 decides how its doc-delta ban is expressed.

**Review findings closing**
- Which reviews run is the pinned pack's choice. Wherever a review ran, every
  finding of the round must be closed before a re-review and before the phase
  is left; a phase without a review has no findings and passes. The rules are owned by `review-findings` #25,
  `units-and-evidence` #24 and `requests` #23 (issue bodies updated); this
  change's `nextPhase` refuses while a finding of the phase is open, through a
  port. The additions are mirrored in `scripts/design/briefs.ts` and
  `docs/design/workbench/04-change-briefs.md`.

## Capabilities

### New Capabilities
- `change-lifecycle`: the Change aggregate: names, lifecycle commands, validated
  phase moves, derived status, priority, dependencies, scope rule, timeline,
  list reads, board version and the change holder source.

### Modified Capabilities
- `domain-contracts`: the domain event catalog gains the new change events.
- `composition-root`: the app container binds the changes service and passes
  the change holder source to the pack switch guard and the packs service.
- `workflow-packs`: the Holder source port wording now says `change-lifecycle`
  provides the change source (only `shaping` is outstanding).

## Impact

- New: `packages/changes` (domain, server, store with migration set `changes`,
  fakes, testing), `tests/repo/changes-entries.test.ts`,
  `tests/repo/changes-guard.test.ts`.
- Changed: `packages/contracts/src/events/catalog.ts` (+ tests),
  `apps/web/src/lib/server/composition/` (`compose.ts`, `wire.ts`, `tokens.ts`),
  `scripts/design/briefs.ts`, `docs/design/workbench/04-change-briefs.md`.
- Depends on merged `@livespec/projects` (`dependencyBlock`), `@livespec/packs`
  (pin resolution, holder source), `@livespec/inputs` (context package and
  handoff delivery, Input transfer). Ports with in-memory fakes stand in for
  owners not built yet: main sessions (`session-pool`), status signals and exit
  conditions (`requests`, `units-and-evidence`, `review-findings`,
  `ship-and-merge`), spec delta reads (`durable-docs`, bound to the real
  service).
- No UI and no remote functions in this change.
