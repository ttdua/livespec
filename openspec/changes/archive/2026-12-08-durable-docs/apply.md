# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `durable-docs`
**Iteration**: `2`
**Applied at**: `2026-12-08`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.durable-docs`
- **Worktree branch**: `durable-docs`
- **Feature branch**: `change/durable-docs`
- **Base branch**: `main`

---

## Commits

- **Range**: `0f5b9ef..b4d300d` (iteration 1: `0f5b9ef..81c1281` plus receipts `3ea4e18`, `9518b1b`; iteration 2: `9518b1b..b4d300d`), plus this receipt commit
- **Count**: `23`

---

## Tasks

- **Completed**: `28 of 28` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `decodeStored` (internal, added): decoder for `StoredContent` used by the SQLite codec; plan.md Contracts updated.
- `WantedLock` (internal, added): `Omit<SpecLock, "changeId">` alias for `locksFor`/`lockHolder`; plan.md Contracts updated.
- `WriteOutcome` (internal, added): `writeDelta` transaction result so refusal and apply logs are emitted after commit; plan.md Contracts updated.
- `.oxfmtrc.json` (config): `packages/durable-docs/src/domain/fixtures/**` added to `ignorePatterns` so byte-exact render fixtures are not reformatted.
- Root `package.json`: `@livespec/durable-docs` added to devDependencies (same pattern as `@livespec/forge`) so `tests/web` resolve it.

Rulings made during apply (from the SDD ledger):
- `decodeStored` added for the codec. Cost if wrong: a small rename.
- `@livespec/forge` is a workspace devDependency of `@livespec/durable-docs`, used only by the migration test.
- `applyOnMerge` does not read the concurrency mode, because conflicts are checked in every mode. Cost if wrong: one line.
- The preview path (`preview`/`validate`/`render` for a change) drops ops whose target item is no longer living. `conflicts()` still reports them and `applyOnMerge` refuses them.
- A multi-line glossary definition is left as it is, because definitions are free text.
- Two changes can give requirements equal positions. They then sort by id, which is documented in design D4.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `0f5b9ef..20f2e0f` | Approved after fix round 1 | n/a (sequential) |
| 2 | sequential | `676e5ca..0ca1508` | Approved after fix round 1 | n/a |
| 3 | sequential | `02e14a0..c699168` | Approved | n/a |
| 4 | sequential | `8f05b83..f0530b4` | Approved | n/a |
| 5 | sequential | `48e3223..62985cc` | Approved (parity fixes in round 1) | n/a |
| 6 | sequential | `2297e29..2de0351` | Approved (minor fixes in round 1) | n/a |
| 7 | sequential | `f3bfd17..572e147` | Approved | n/a |
| final | sequential | `23105b7..81c1281` | Whole-branch: Ready with fixes → re-review Ready to merge | n/a |
| iter 2 (W1, W2) | sequential | `9518b1b..b4d300d` | Approved (task + range review) | n/a |

---

## Iteration 2

The user authorised fixing the two warnings from verify iteration 1 (PASS_WITH_WARNINGS). This is outside the normal fix-iteration trigger, which needs a FAIL.
- **W1:** `services/merge-op.ts` keeps an op's first-write `seq` when the same change rewrites it, so decisions are numbered in first-write order.
  - New test: "Rewriting a pending decision keeps its write order".
  - The expected `seq` in the existing `write-delta.test.ts` case "a change of an own addition stays an add" moved from 2 to 1, which matches the rule.
- **W2:** `services/durable-docs.ts` logs a refused apply at `info` as "delta apply refused" with `{ projectId, changeId, code }`.
  - New test: "A refused apply logs one info entry".

No public contract changed. `bun run check` is green.

## Next step

Run `/opsx-verify`.
