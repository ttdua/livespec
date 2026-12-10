# Apply Receipt

**Change**: `workflow-packs`
**Iteration**: `1`
**Applied at**: `2026-12-10 19:06`
**Executor**: `subagent-driven-development` (superspec.implementer per task, superspec.task-reviewer per task and for the whole branch; sequential lanes)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.workflow-packs` is the feature-branch checkout; the implementation worktree is `/Users/naicoi/Projects/oss/livespec.workflow-packs` → see below
- **Worktree path (implementation)**: `/Users/naicoi/Projects/oss/livespec.workflow-packs`
- **Worktree branch**: `workflow-packs`
- **Feature branch**: `change/workflow-packs`
- **Base branch**: `main`

---

## Commits

- **Range**: `e56ede7..d8a303b` (on `workflow-packs`; e56ede7 is the scaffold commit on `change/workflow-packs`)
- **Count**: `19`

---

## Tasks

- **Completed**: `26 of 26` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `Holder` / `@livespec/packs` → `@livespec/projects` dependency (internal): moved from Task 6 to Task 4 because the service needs the type (ruling R1); `Holder` lives in `@livespec/projects`.
- `packsMigrations` (internal): migration renamed `202612110000_packs_create_tables` → `202612170000_packs_create_tables`; Kysely refuses a migration that sorts before already-applied ones (`..._skills_...`, `..._mcplibrary_...`). Never released, so the rename is harmless.
- `PackVersion.id` (internal): `${packId}@${number}` because `IdGenerator` has no pack-version kind.
- `PacksService.update` (internal, addition): refuses `invalid-manifest` (issue at `name`) when the new manifest name differs from the pack id; `source-unavailable` for the `bundled` pack.
- `WorkflowPackGuard` call site (internal): runs before the settings unit (not inside it) to avoid the single-connection deadlock found in the final review; stale version still wins; the unit's `expectedVersion` check remains the atomic guard.
- Accepted debt (ruling): `install` trusts the manifest name and ignores a different `source` for an existing pack; install has no endpoint yet. Before an install endpoint is added it MUST refuse a source mismatch.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `e56ede7..883b9dc` | clean | n/a |
| 2 | sequential | `60b85a0..39fe8db` (+ test fix) | clean | n/a |
| 3 | sequential | `6ad65a3..bab5cb7` (+ fix) | clean | n/a |
| 4 | sequential | `3b76e81..9c75ecc` | clean after fix round 1 | n/a |
| 5 | sequential | `de14497..2e9f3a2` | clean | n/a |
| 6 | sequential | `9ddeb60..bc72b8e` | clean | n/a |
| 7 | sequential | `88002af..1e1a619` | clean | n/a |
| final | whole branch | `e56ede7..ab06fd9`, fix wave `ab06fd9..d8a303b` | fixes addressed (C1, I1, I2, I4, I5) | n/a |

---

## Next step

Run `/opsx-verify`. `bun run check` passes in full (typecheck, lint, format, test, build).
