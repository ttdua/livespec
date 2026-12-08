# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `inputs`
**Iteration**: `1`
**Applied at**: `2026-12-08T02:10Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, one combined spec+quality review per task, final whole-branch review by `superspec.task-reviewer` with `requesting-code-review` method)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.inputs`
- **Worktree branch**: `inputs`
- **Feature branch**: `change/inputs`
- **Base branch**: `main`

---

## Commits

- **Range**: `c584643..73920a9` (this receipt commit follows)
- **Count**: `19`

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `@livespec/inputs/testing`: extra exports `db`, `deps`, `store`, `openSession`, `primerInputId`, `portMethods`, `InputsTestbed` (internal test helpers needed by the delivery tests; recorded in plan.md).
- `InputDeliveryDeps`: exported type alias of `InputsDeps & { port: AgentSessionPort }` (internal convenience).
- `InputRepository.hasQueuedWaking(sessionId)`: added so `hasWakingInput` runs a `limit 1` query instead of loading every queued row (final review; recorded in plan.md).
- `TRANSFERABLE_STATES`: replaces the unused `isTransferable`; single source for the transfer query (final review; recorded in plan.md).
- `src/index.ts` no longer re-exports `reposFor`/`InputsUnit`; only `InputsDeps` is public from `server/deps.ts`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `c584643..6793d6a` | approved after fix round 1 (non-string id tests) | n/a |
| 2 | sequential | `6793d6a..0590cdc` | approved after fix round 1 (await rejects, acknowledge guard) | n/a |
| 3 | sequential | `0590cdc..3835504` | approved | n/a |
| 4 | sequential | `3835504..31cea64` | approved after fix round 1 (serialization test, error mapping) | n/a |
| 5 | sequential | `31cea64..52dd396` | approved | n/a |
| 6 | sequential | `52dd396..8a69b7a` | approved | n/a |
| final | sequential | `c584643..73920a9` | ready to merge; one fix wave `8a69b7a..73920a9`, 2 minor parked | n/a |

Parked findings (for verify):
- `traced.ts`/`publish.ts` duplicated from `@livespec/projects`: extraction would change another package's public API; follow-up issue needed.
- `markRead` appends the `read` transition without checking `numUpdatedRows` (safe today: same-transaction pre-select).
- No test pins `TRANSFERABLE_STATES` directly (covered by transfer tests).
- No timeout on a hung `port.deliver`; a hung call blocks `transfer` from that session (design D4; for `session-pool` #42).
- `InputDelivery.settled` stays on the public type (needed by downstream tests).

---

## Next step

Run `/opsx-verify`.
