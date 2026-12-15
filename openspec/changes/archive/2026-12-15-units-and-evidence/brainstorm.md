## Design Summary

Change `units-and-evidence` (issue ttdua/livespec#24, module `workflow-core`, wave 9) gives the workbench **units**: the plan a change's main agent writes, the **plan lock** that freezes it at the Plan gate, and the **red → green evidence** that proves each unit at a commit. Scope, out of scope, approved decisions and acceptance criteria come from the issue and were not reopened; the issue lists no open questions, so the brainstorm confirmed the design.

Why: `nextPhase` (change-lifecycle #21) needs the plan checks and the "every unit done" exit condition; the Plan gate UI (#54), the change tools (#40) and the fix loop (#43) need a unit model, receipts and a one-call list read to build on.

What the change delivers (from the issue):

- **Units** with covers (requirements), scenarios, files, depends, exactly one `Verify` command, difficulty, tags and build mode, and who proposed the build mode (main agent, decider, rules; the user when edited on the Plan gate).
- **Plan lock** with per-unit digests; **amendments** after the lock go through an amendment request (requests #23); the plan checks of the core catalog owned by this change: `units-format`, `coverage`, `unit-classification`, `verify-red-on-base`, `size-limits`.
- **Start and finish receipts** (red at start, then green or red at finish) recorded at commits; a dirty worktree is refused; every unit commit must carry the trailer `Livespec-Unit: <change>/<unit>`.
- **Derived unit status** (`blocked`, `ready`, `running`, `stuck`, `done`, `reopened`); a **fix-loop budget of 5 rounds** per unit that covers failed `Verify` runs and review findings on the unit, then Stuck; the **unit merge trigger** (green receipt → merge into the change branch, `Verify` there, unit worktree removed).
- **Done rule**: a unit is `done` only with a green receipt at a commit on the change branch, its latest review round clean, and every finding of its review rounds closed (dispositions are owned by `review-findings` #25); fixing a finding is a fix-loop round under the unit's build mode, and the `fixed` disposition cites the fix commit with a green receipt.
- **`unit.attempt-finished`** emitted by every finish receipt (`changeId`, `unitId`, `round` starting at 1, `outcome` `green` or `red`), filled by the application.
- **`listUnits(changeId)`**: every unit with status, receipts and coverage in one call (30-platform.md §1b).

Existing requirements this change builds on, without altering them:

- change-lifecycle "Phase exit checks" (every unit done is an exit check provided by this change through `PhaseExitCheck`), "Gates on phase exit" (Plan gate `escalating`), "Change iterations cap".
- requests "Request kinds and subjects" (Plan gate, amendment and Stuck requests with a unit subject), "Gate and Stuck queries for changes".
- verify-runner (unit worktree runs, base runs, memo, redaction) and repo-workspace "Unit worktree", "Unit merge into the change", "Worktree cleanup".
- decider-rules "Build mode by rules" and `DeciderPort.decideBuildMode`.
- domain-contracts "Domain events" (`unit.attempt-finished` already in the catalog), `UNIT_STATUSES`, `DIFFICULTIES`, `BUILD_MODES`.

One existing requirement is altered: domain-contracts' closed event catalog gains one event (see Key Decisions).

## Alternatives Considered

### Alternative A: New `@livespec/units` package beside `changes` and `requests`
- **Approach**: a workspace package shaped like `@livespec/changes` and `@livespec/requests`: pure domain modules, a service, its own SQLite migration set, in-memory fakes and repository contract suite; other changes' data reached through ports with fakes.
- **Pros**: same proven shape as the merged dependencies; clear ownership of the core catalog plan checks; independent of review-findings, which is not merged yet.
- **Cons**: one more package and several adapter ports to wire in the composition root.
- **Why not chosen**: chosen.

### Alternative B: Units inside the `Change` aggregate
- **Approach**: store units and receipts in `@livespec/changes`.
- **Pros**: no new package; one transaction for change and unit state.
- **Cons**: breaks the `changes` package's allowed dependency set (Verify, git, decider); the aggregate grows with unrelated invariants; contradicts the module split in 02-capability-map.md.
- **Why not chosen**: couples two aggregates whose consistency rules differ; units have their own lifecycle.

### Alternative C: Append-only ledger as in pi-livespec
- **Approach**: every plan write, start, receipt and amendment is a ledger entry; all state is derived by replay.
- **Pros**: full history for free; matches the prior implementation.
- **Cons**: the workbench stores typed records, not ledgers (10-user-and-web-ui.md "structured data, derived state"); replay per read conflicts with the one-call list read.
- **Why not chosen**: Alternative A keeps receipts append-only, which keeps the useful part.

## Agreed Approach

Alternative A, approved by the user: a new `@livespec/units` package with typed records, append-only receipts, derived unit status, and ports for everything owned by another change (Verify runs, worktrees and merge, git reads, decider, requests, review findings, the pinned flow), each with an in-memory fake.

## Key Decisions

- **Fix-loop budget key**: the budget is read from the pinned pack's `loops.fix_rounds`, default 5 (D25). The bundled manifest's legacy `loops.unit_attempts: 3` is ignored by this change. (Proposed by the agent, approved by the user.)
- **Event for live UI**: the domain event catalog gains `units.changed` (`changeId`, `version`) published after every committed unit write, so a `query.live` can refresh `listUnits` (30-platform.md §1b "Services"). This modifies domain-contracts "Domain events". (Proposed by the agent, approved by the user.)
- **Build mode proposer** is recorded with the unit: `main-agent` when `write_plan` sets it, else `decider` or `rules` from the decider list's answer source, and `user` when changed on the Plan gate.
- **Digest scope**: the lock covers what a unit promises (covers, scenarios, files, depends, `Verify`); difficulty, tags and build mode are classification and do not change the digest.
- **Review findings** of a unit are read through a port backed by a fake until `review-findings` (#25) provides the adapter.
- **Process**: TDD; `coding-standards`, `ddd-standards`; runtime config from `AppConfig` only; logs and spans through the `Logger`/`Tracer` ports.

## Open Questions

None.
