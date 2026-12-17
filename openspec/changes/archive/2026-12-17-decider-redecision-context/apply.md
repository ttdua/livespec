# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `decider-redecision-context`
**Iteration**: `3`
**Applied at**: `2026-12-16 22:10`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review and scoped re-review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.decider-redecision-context`
- **Worktree branch**: `decider-redecision-context`
- **Feature branch**: `change/decider-redecision-context`
- **Base branch**: `main`

---

## Commits

- **Range**: `195c939a..HEAD` (HEAD = the commit that updates this receipt; code ends at `4d0f366d`, the merge of `origin/main`)
- **Count**: `23` (22 before this update: 11 task commits, 4 final-review fix commits, the iteration 1 receipt, 1 spec commit and 5 iteration 2 commits)

---

## Tasks

- **Completed**: `16 of 16` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

Gate: `bun run check` on `4d0f366d` exits 0 (typecheck, lint, format:check, 7028 pass, 4 skip, 0 fail, build).

---

## Contract deviations

- `changeProgressOf`: takes `facts: Pick<FactRepository, "attemptsOfChange" | "reviewsOfChange">` and no `clock`, instead of `FactRepository.list` and a clock — final review I1: `list` ran five queries and scanned every project's decisions on each effort request.
- `FactRepository.attemptsOfChange` / `reviewsOfChange` (public, additive, `@livespec/usage`): narrow bounded reads for one change since an instant, with a `truncated` flag — same reason; no schema change.
- `DecisionContext` (internal): `Omit<RedecisionInput, "offered"> & …`; the service derives `offered` from `supportedEfforts`, so callers (pool, web) need no change.
- `effortRequestFor` (internal): drops the caller's `events` once merged into `timeline`, so the entry reads one field.
- `isContextInputKey` (internal, new): exported matcher for context Input keys, pinned against the producers in `tests/repo/context-keys.test.ts` (final review M5).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| `1` | `sequential` | `195c939a..9fd14631` | approve | n/a |
| `2` | `sequential` | `9fd14631..30785a67` | approve (3 minors deferred) | n/a |
| `3` | `sequential` | `30785a67..7ffafc5b` | approve (2 minors deferred) | n/a |
| `4` | `sequential` | `7ffafc5b..af34b27a` | approve (4 minors deferred) | n/a |
| `5` | `sequential` | `af34b27a..56e1f19d` | approve (2 minors deferred) | n/a |
| final fix wave | `sequential` | `56e1f19d..d5beac4b` | re-review approve (minors parked) | n/a |
| iteration 2 | `sequential` | `b8db42bb..23a0ce83` | approve | n/a |
| iteration 3 (merge `origin/main`) | `sequential` | `f40aa0fa..4d0f366d` | parent self-check; owner code review gate at finalize | `4d0f366d` |

Notes:
- Task 1 was first committed by the implementer on the feature branch by mistake; it was cherry-picked onto `decider-redecision-context` (`9fd14631`) and the feature branch was reset to `195c939a`.
- Commit `7f1bf0a3` alone fails lint (`no-unnecessary-condition`); `d5beac4b` fixes it.
- Iteration 2 (owner decision after iteration 1): spec `fd6c1de5` states that policy decisions count toward the margin cooldown (decider-tuning, "Lowering margin tuned on flip-flops"); then the deferred minors: late-reject test flushes until the catch (proved against a variant without the settled flag), `timelineOf` catches only the store read, same-time Inputs keep queue order, the composition test asserts the exact creation tier, the store contract pins the latest session record, and a test for the cooldown scenario. Follow-ups filed: #227, #228, #229.
- Iteration 3 (finalize pre-check found `origin/main` two commits ahead, conflicting): merged `origin/main` (#182 decider-needs-fit, #225 adapter-bun). Both branches had raised the rubric to version 3 with different content, so the merged rubric is version 4: `RUBRIC_V3` is pinned verbatim as main released it, version 4 keeps version 3's model instruction, mode policies, tag meanings and risks and adds this change's effort instruction. `wire.ts` uses main's `modelQuestion` with this change's `effortQuestion`. The delta spec `decider-system-one` takes main's text for *Request context* (candidate facts, `tags`), *Session rubric* (`model` question and its scenarios) and *Rubric version* (mode policies, tag meanings), with version 3 renamed to 4 where it meant this change; proposal.md and design.md say version 4. tasks.md, plan.md and brainstorm.md keep version 3 as the record of the plan.

---

## Next step

Run `/opsx-verify`, then re-enter finalize at step 2b (code review gate).
