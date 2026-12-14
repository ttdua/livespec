# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `effort-triggers`
**Iteration**: `1`
**Applied at**: `2026-12-14 22:02`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.effort-triggers`
- **Worktree branch**: `effort-triggers`
- **Feature branch**: `change/effort-triggers`
- **Base branch**: `main`

---

## Commits

- **Range**: `86bfedf2..cc9d5811` (receipt commit follows)
- **Count**: `18`

---

## Tasks

- **Completed**: `22 of 22` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `ContextTrigger` (internal): element type of `DeciderContext.triggers` exported from `domain/context.ts`; decode applies the same bounds as encode.
- `decider_decision_triggers` (internal): primary key `(decision_id, position)` added; tuning read uses 3 queries (triggers by subquery, fixed parameter count).
- `effort-decision` (internal): at most 3 re-filters after `decision-exists` (`MAX_REFILTERS`); sessionless calls without triggers run unshared; duplicate trigger ids in one batch keep the first.
- `DecisionOutcome.replayed?: true` (internal): set when every trigger of a batch was already decided; the pool then keeps the level and sends no effort (controller ruling: a retried trigger must not undo a newer decision).
- `TriggerRef` (public name, shape as planned): the pool's `{ kind, id }` type lives in `packages/session-pool/src/trigger-ref.ts` (not `domain/`, which may import only `@livespec/contracts`); exported from the package root.
- `onStepBoundary(core, id, turnEnded?)` (internal): replaces `(core, rec)`; at a turn end the batch is skipped while an open milestone is queued, so the milestone absorbs the triggers.
- `EffortBatch.decision` (internal): resolves `{ triggers, asked }`; shared apply path in `server/effort-apply.ts`; testbed seam `holdEffort()`.
- Span attributes renamed `milestone.set`/`milestone.kind` → `trigger.set`/`trigger.kind`.
- `session_milestones_session` index dropped and recreated as `session_effort_triggers_session`; `tests/web/composition/compose.test.ts` replays old data dirs without the new migration (`sessionsBeforeTriggers`).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | 86bfedf2..26b53fd5 | approved | n/a |
| 2 | sequential | c619020b..a59a71b0 | approved after 1 fix round | n/a |
| 3 | sequential | c4850ac9..afea84b8 | approved | n/a |
| 4 | sequential | 3199b99b..d5ca6427, fix e66be023..d5a44917 | approved after 1 fix round (domain guard) | n/a |
| 5 | sequential | d5b3e2f9..1a67ea7c | approved | n/a |
| 6 | sequential | d5a44917..8e38afd1 | gate green (controller check) | n/a |
| final | sequential | 983a3ad2..195f3269 | whole-branch review: with fixes → fix wave approved | n/a |
| minors | sequential | 4d1b1e03..cc9d5811 | five deferred minors fixed; gate green; others tracked in #184, #43, #190 | n/a |

Validation: `bun run check` exit 0 at cc9d5811 (5507 pass, 0 fail, build ok).

---

## Next step

Run `/opsx-verify`.
