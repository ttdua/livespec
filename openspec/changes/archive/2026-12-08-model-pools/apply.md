# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `model-pools`
**Iteration**: `1`
**Applied at**: `2026-12-08 05:40`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, one combined spec and quality review per task, plus a final whole-branch review)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.model-pools`
- **Worktree branch**: `model-pools`
- **Feature branch**: `change/model-pools`
- **Base branch**: `main`

---

## Commits

- **Range**: `e481c3a..5cb44b5` (the receipt commit follows `5cb44b5`)
- **Count**: `24` (before this receipt)

---

## Tasks

- **Completed**: `29 of 29` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

- `@agentclientprotocol/sdk` dependency set (plan Global Constraints, Dependencies): `zod` `4.6.7` is added as an exact-pinned dependency of `packages/model-pools`.
  - Why: it is the required peer of the SDK, which parses every ACP message with generated `zod/v4` schemas and has no Standard Schema hook.
  - Our code never imports `zod`, and validation keeps the domain `IssueCollector` pattern.
  - User decision 2026-12-08 (no valibot). `plan.md` and `proposal.md` are updated.
- `createSlotLedger` (internal addition): the deps type is also exported as `SlotLedgerDeps`. Its shape is identical to the Contracts row.
- `@livespec/model-pools/server` (internal addition): also re-exports `poolsMigrations`, `sqlitePoolsRepository` and `PoolsTables`, which the composition root needs. Shapes are unchanged.
- `createAcpProbe` (internal addition): takes an optional internal `onSpawn` hook so tests can observe the temp dir. The `AgentProbe` contract is unchanged.
- Fake ACP agent file format (internal, not public): these modes were added:
  - `close-and-exit`, `noisy-exit`, `partial-garbage` and `spawn-grandchild`, for regression tests;
  - `exit-after-initialize` exits on `session/new`, after `initialize` has been answered.

---

## Lanes

Tasks 3, 4 and 5 could have run in parallel, but every task ran sequentially in plan order on `model-pools` (ledger Ruling 1). The reason: the shared append-only index files and entries test would have caused merge churn.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `e481c3a..d0850ae` | approved (2 Minor parked) | n/a (sequential) |
| 2 | sequential | `b2da142..c45b0cc` | approved after 2 fix rounds, plus the user's zod decision | n/a (sequential) |
| 3 | sequential | `722947c..b51d399` | approved after 1 fix round | n/a (sequential) |
| 4 | sequential | `6b418e9..bb93612` | approved after 1 fix round | n/a (sequential) |
| 5 | sequential | `29daeae..61c2c8a` | approved (test gaps closed) | n/a (sequential) |
| 6 | sequential | `2c9c15c..c3862a6` | approved after 1 fix round | n/a (sequential) |
| 7 | sequential | `4669a27..3126327` | approved (Minor fixed) | n/a (sequential) |
| final | sequential | `6f43b81..5cb44b5` | whole-branch review "Ready to merge: Yes"; fix wave re-review approved | n/a (sequential) |

Validation: `bun run check` passed on `5cb44b5` (1707 pass, 0 fail, build exit 0). The e2e acceptance test `model pools end to end > discovers, edits and limits slots against a fake ACP agent` passes.

Parked findings (rulings in the SDD ledger):
- Agent stderr in `CheckResult.message` is not redacted for known tokens.
- An unset trait means an effort change is allowed on unknown models; this is a note for #35 and #36.
- A stale check result can land on an agent that was edited during the probe.
- The process-group kill is POSIX-only.
- The grandchild test has small timing margins.

---

## Next step

Run `/opsx-verify`.
