# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `durable-docs`
**Iteration**: `1`
**Applied at**: `2026-12-08 07:34`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.durable-docs`
- **Worktree branch**: `durable-docs`
- **Feature branch**: `change/durable-docs`
- **Base branch**: `main`

---

## Commits

- **Range**: `0f5b9ef..81c1281` (plus this receipt commit)
- **Count**: `20`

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

---

## Next step

Run `/opsx-verify`.
