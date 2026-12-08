# Apply Receipt

**Change**: `verify-runner`
**Iteration**: `1`
**Applied at**: `2026-12-08 23:25`
**Executor**: `subagent-driven-development` (implementer: superspec.implementer; task reviewer and final whole-branch reviewer: superspec.task-reviewer)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.verify-runner`
- **Worktree branch**: `verify-runner`
- **Feature branch**: `change/verify-runner`
- **Base branch**: `main`

---

## Commits

- **Range**: `95a5d12..<receipt commit>` (implementation `95a5d12..ea87986`; this receipt and the tasks.md ticks are the next commit)
- **Count**: `14`

---

## Tasks

- **Completed**: `24 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

Fresh evidence: `bun run check` in the worktree exited 0 (typecheck, lint, format:check, 2580 tests pass / 0 fail, web build).

---

## Contract deviations

- `VerifyDb` (internal, new): named alias `OutboxTables & VerifyTables`; `VerifyRunnerDeps.db` is `Kysely<VerifyDb>` so repository and transaction types line up (Task 4 fix round 1; recorded in plan.md Contracts).
- `VerifyRunner` / `VerifyRunnerErrorCode` (public, modified): added `stop(): Promise<void>` and error `stopped` from `start` after the final whole-branch review found that detached Verify process groups and `running` rows outlived scope disposal. User decision 2026-12-08: approved. Spec "Verify runner shutdown", design D13b and plan.md Contracts updated in d03a123.
- `VerifyRunnerDeps.stopTimeoutMs?` (internal, new): optional bound for `stop()`, default 10 000 ms.
- `knownSecretsOf(knownTokens, config)` (internal, new, apps/web compose.ts): extracted so the known-secret wiring is unit-tested.
- `AppAdapters.verify`, `linker`, `knownSecrets` (internal, apps/web wire.ts): required rather than optional, so production code never imports test fakes; tests get them from `tests/web/composition/verify-fakes.ts`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | 95a5d12..eeadb88 | approved (2 minor deferred) | n/a (sequential) |
| 3 | sequential | eeadb88..a1b9c87 | approved after fix round 1 | n/a (sequential) |
| 2 | sequential | a1b9c87..24bb137 | approved after fix round 1 | n/a (sequential) |
| 4 | sequential | 24bb137..069053f | approved after fix round 1 | n/a (sequential) |
| 5 | sequential | 069053f..9e848de | approved after fix round 1 | n/a (sequential) |
| 6 | sequential | 9e848de..f269869 | approved | n/a (sequential) |
| final fix wave | sequential | f269869..ea87986 | 5 of 6 addressed; 1 residual Important parked (see below) | n/a (sequential) |

Ruling (pre-flight): lanes ran sequentially in one worktree (Task 2 and Task 4 share packages/repo-git/src/index.ts; Task 4 is Very Hard), cost if wrong: wall-clock only.

---

## Open review items

- **Parked (Important, from the final fix re-review):** a `start` already past the `stopped` check (awaiting `resolveCommit`/`findMemo`/insert) when `stop()` drains an empty in-flight map can launch a run after `stop()` returns. Reachable only during scope disposal. Effect: one Verify process runs to its own timeout, and its row stays `running` until the next start's `recover()` closes it. Fix: `stop()` also waits for the per-project start queues to go idle.
- Deferred minors (accepted by the final review triage) are listed in the SDD ledger summary of the apply report to the user.

---

## Next step

Run `/opsx-verify`. The parked shutdown race can be fixed in a fix iteration if verify or the code review gate asks for it.
