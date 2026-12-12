## Context

`brainstorm.md` holds the agreed behaviour (no kinds, `nextPhase` /
`returnToPhase`, findings closing, derived status). This file records how it is
built on the current code:

- `@livespec/projects` owns project settings (`dependencyBlock`, `planGate`,
  `workflowPack`); `@livespec/packs` resolves a pin (`resolvePin`), stores
  immutable versions (`PackRepository.version(id)` with the parsed manifest:
  phases with `id`, `kind`, `gate`, `checks`; `loops`), and guards a pack switch
  through `HolderSource[]` (`createWorkflowPackGuard`); the composition root
  passes `holderSources = []` today (`apps/web/src/lib/server/composition/wire.ts`).
- `@livespec/inputs` stores Inputs per session, idempotent by key.
- `@livespec/durable-docs` exposes `delta(changeId)`.
- `@livespec/store` gives `transact` (BEGIN IMMEDIATE, events collected and
  published after commit through `publishAfterCommit`), projectors and module
  migrations.
- Package conventions (from `packages/projects`, `packages/packs`): `domain/`
  pure (guard test in `tests/repo/*-guard.test.ts`), `server/` services with a
  `deps` record and `traced` spans, `store/` Kysely repositories plus
  migrations, `fakes/` in-memory repositories, `testing/` contract suites,
  entry test in `tests/repo/*-entries.test.ts`.

## Goals / Non-Goals

**Goals:** the `change-lifecycle` spec: a `@livespec/changes` package with the
aggregate, its service and store, ports with fakes for owners not built yet,
the new catalog events, and the composition binding.

**Non-Goals:** UI and remote functions (`ui-board`, `ui-timelines`); the real
session pool, requests, units, findings and ship adapters; the spec-init
template and the doc-delta ban of a fix.

## Decisions

### D1. New package `@livespec/changes`, depending at runtime only on `@livespec/contracts`, `@livespec/store` and `kysely` (`@livespec/packs` as a dev dependency for its `HolderSource` contract suite)
Everything it needs from projects, packs, docs, inputs and sessions arrives
through ports it defines (`server/ports.ts`); the composition root adapts the
real services to them. Alternative: import `@livespec/packs` and
`@livespec/projects` directly. Rejected: it couples the aggregate to their
service shapes and makes the fakes heavier; the holder source and settings are
structural types, so no import is needed.

### D2. Aggregate shape and state as a union
`Change` = identity (`id`, `projectId`, `name`, `createdAt`), `priority`,
`dependsOn`, `followUpOf?`, `context` (`summary` markdown prose plus
`references` strings, plus appended notes), and `state`:

- `{ stage: "not-started" }`
- `{ stage: "started"; pin; phase: { phaseId, kind, iteration }; paused; mainSession?; sessionGeneration; startedAt; changeIterations; leftPlan }`
- `{ stage: "closed"; outcome: { kind: "merged"; sha } | { kind: "abandoned" }; pin?; phase?; startedAt?; closedAt }`

The exact shapes live in the Contracts section of `plan.md`.

Domain functions are pure deciders: `decideStart`, `decidePause`,
`decideResume`, `decideInterrupt`, `decideAbandon`, `decideNextPhase`,
`decideReturn`, `decideMerge`, `setPriority`, `setDependencies`, each
returning `Result<{ change, steps, events }, refusal>`. `now` and ids are
passed in (D3 of `ddd-standards`). One command = one transaction = one change,
except `setDependencies`, which reads the project's dependency graph to refuse
a cycle inside the same transaction.

### D3. Names
`allocateName(base, taken)` (pure): `base` must match the repo-workspace name
rule (`^[a-z0-9]+(-[a-z0-9]+)*$`, ≤ 41 characters) else `invalid-change` with an issue at path `name`; if
taken, try `-2`, `-3`, …; when `base-N` would exceed 41 characters the base is
cut from the end (trailing `-` removed) to fit. `taken` is every name of the
project, closed included; a unique index `(project_id, name)` backs it.

### D4. Phase moves read the pinned flow
Port `PackFlows`: `pin(projectId)` (from `PacksService.resolvePin`) and
`flow(versionId)` (phases and `loops` from `PackRepository.version`). The flow
is read per command, never cached on the change; the change stores only the
pin (`versionId`, `packId`, `number`). Pack versions are immutable, so the flow
of a pin never changes.

- `nextPhase`: refused when not started, closed or paused; collects every
  issue, then moves to the next phase of the flow or reports `last-phase`
  (ship's exit is merge, recorded by `recordMerge`). Issues come from:
  1. **Spec delta** (`specify` kind): port `SpecDeltas.has(changeId)` (from
     `DurableDocs.delta`). No delta → no gate for this phase; the phase's exit
     checks (findings of a spec review included) still apply.
  2. **Gate**: `human` → required; `self` → none; `escalating` → required when
     the project's `planGate` is `always`, else only when port
     `GateStatus.escalated(change, phaseId, iteration)` says so. Approval from
     `GateStatus.approved(change, phaseId, iteration)`. The real port is
     `requests` #23; the composition default answers not approved and not
     escalated, so a phase with a required gate cannot be left until #23 binds
     its adapter.
  3. **Exit checks**: `PhaseExitCheck[]`, each given the change, phase (id,
     kind, checks) and iteration, returning issues `{ source, code, message,
     subject? }` (open findings of review rounds that ran in the phase, units
     not done, pack checks failing). A phase where no review ran yields no
     finding issue. Default binding: none.
  4. **Dependencies**: with `dependencyBlock` `build`, a move into or past the
     first `build` phase with an unmerged dependency is an issue; with `start`,
     any move with an unmerged dependency (added after Start) is. Such a refusal
     appends a `dependency-wait` timeline row (once per phase iteration), a
     recorded fact that feeds the `dependency-not-merged` reason while the
     dependency stays unmerged; no mutable flag is stored.
- `returnToPhase(target, reason)`: target must be in the flow and before the
  current phase; reason non-empty; change started, open, not paused. Counts a
  change iteration when the target is a `specify` phase and a `plan` phase was
  already left in this run. Cap = flow `loops.change_iterations`, default 3
  when the pack does not set it (the bundled pack sets 5). Reaching the cap is
  not a refusal: the result is the outcome `stuck-raised` with the request id
  raised through port `StuckRequests` (`raise`, `answer({ changeId, id })` →
  `allowing | not-allowing | pending`; default fake records it). A retry with
  `stuckRequestId` moves when the answer allows it and restarts the
  iteration count at 1 ("choosing an option restarts the budget"); otherwise
  `stuck-not-allowing`.
- **Merge** evaluates the ship phase's exit conditions exactly like
  `nextPhase` (gate, exit checks) before closing the change.
- Phase iteration: a phase entered again gets `iteration = previous + 1`.

### D5. Start, sessions and the context package
Every command reads the change and gathers port facts outside any unit (the
adapters share the store's single connection), then runs one `transact` unit
that reloads the change, restarts when its version moved, decides and saves;
port side effects run after commit. Start (refused when not `not-started`, or
`dependencyBlock` `start` with an unmerged dependency) runs in two steps, store
first:

1. Transaction: resolve the pin, read the flow, set `started` in the first
   phase, record `change.started` and `change.phase-entered`, timeline rows,
   board version bump.
2. After commit: `MainSessions.open({ projectId, changeId, generation })`
   (`sessionGeneration`, idempotent by change and generation), then store the
   session id in a second unit and enqueue
   the context package as an `instruction` Input with key
   `change:<id>:context` (port `InputSink`, from `InputQueue.enqueue`).

A failed or missing session leaves the change started with reason
`main-session-missing` (a system problem → `blocked`); `ensureMainSession`
retries step 2 and is idempotent. New main session: `MainSessions.replace`
(the session pool writes the handoff and moves unread Inputs, which it owns);
the change stores the new session id and records `change.session-replaced`.
`MainSessions` = `open`, `replace`, `interrupt`, `close`; `close` runs after
an abandon or a merge commits. Default binding until `session-pool`: a
`MainSessions` that answers `unavailable`.

### D6. Derived status on read
`deriveStatus(change, signals, deps)` (pure) returns `{ status, reasons[] }`.
Reasons come from the change itself (`paused`, `dependency-not-merged`,
`dependency-abandoned`, `main-session-missing`, not started and unblocked →
`ready`) and from `StatusSignalSource[]` (`signals(projectId)` → per change:
`open-request`, `worker-running`, `external-wait`, `work-queued`,
`system-problem`, each with a detail). The status is the first of the approved
precedence that has a reason; closed → `done` / `abandoned`. A started, open
change with no reason at all is `running` with reason `in-progress`: the main
session is the change's live session, and the session pool's
`worker-running` signal refines it later. A session alone never adds a reason,
so `waiting-external` and `queued` stay reachable. Without a session the
change is `blocked` (`main-session-missing`). An abandoned dependency blocks
whatever `dependencyBlock` is, since it can never merge.
`listChanges` reads the changes, then each signal source once per project.

### D7. Timeline and board version
Table `change_step` (one row per step: seq per change, kind, phase id and kind,
iteration, reason, actor, at). Table `change_board` (`project_id`, `version`)
bumped once in every transaction that records a change event. Both written in
the command's transaction. Every transaction that appends a row publishes at
least one change event, so the board version and the event stream agree. Reads: `timeline(changeId)`, `boardVersion(projectId)`.

### D8. New catalog events
`change.priority-changed` (`changeId`, `priority`), `change.dependencies-changed`
(`changeId`, `dependsOn`), `change.phase-returned` (`changeId`, `phaseId`,
`phaseKind`, `iteration`, `reason`), `change.session-replaced` (`changeId`, `sessionId`).
`change.step-recorded` (`changeId`, `step`) covers the rows that have no
event of their own (`context-amended`, `session-opened`, `dependency-wait`,
`stuck-raised`). A return also records `change.phase-entered`, so phase
facts (usage) stay complete. Catalog grows from 32 to 37 types.

### D9. Scope rule
`scopeState(change, flow)` → `before-define-approved | define-approved | plan-approved | closed`
from the current phase position relative to the flow's first `specify` and
`plan` phases (a return resets it; leaving define without a delta counts as
define approved), and
`decideScope(state, class)` → `amend | amend-back-to-define | new-change | ask`,
both pure. The amend before Start writes to the context package
(`appendContext`, refused once started).

### D10. Composition
`ChangesToken` bound in `wire.ts`; the change holder source is built from the
changes repository on the store (not from the service, which depends on the
packs service) and put first in `holderSources`, so both the pack guard and
the packs list see it without a construction cycle; ports
adapted from `PacksToken` / packs repository, `ProjectsToken`,
`DurableDocsToken`, `InputQueueToken`; defaults for the rest (D4, D5, D6).
Migration set `changes` added in `compose.ts`.

## Risks / Trade-offs

- [Gate and session defaults block real use until #23 and `session-pool`] →
  intended: nothing can pass a human gate without the real requests, and the
  missing session is visible as `blocked` with a reason.
- [A started change with no signal shows `running` (`in-progress`) even if its
  session is idle] → the session pool's signal source adds finer reasons later
  without changing the precedence.
- [Per-command flow read costs one query] → versions are immutable and small;
  no cache needed.
- [Bundled pack sets `change_iterations: 5`, the workflow text says 3] → the
  pack's loops win (packs define loops, `30-platform.md` §4); 3 is the default
  when absent.
- [The default Stuck request sink is in memory: ids restart after a restart and
  nothing can answer a request until `requests` #23 binds its adapter] → a
  change at the cap stays stuck until then; acceptable because the cap is
  rarely reached before #23 ships.
- [Two-step Start can leave a started change without a session] → reason
  `main-session-missing` and idempotent `ensureMainSession`.

## Migration Plan

New tables only (`change`, `change_dependency`, `change_step`, `change_board`)
in migration set `changes`; an existing data directory migrates forward; no
data to move. Rollback: drop the package binding; the tables are unused.

## Open Questions

None blocking. Assumptions recorded above: `running`/`in-progress` fallback
(D6), iteration cap source (D4), name truncation (D3).
