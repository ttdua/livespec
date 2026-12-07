# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `composition-root`
**Iteration**: `1`
**Applied at**: `2026-12-07 00:00`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.composition-root`
- **Worktree branch**: `composition-root`
- **Feature branch**: `change/composition-root`
- **Base branch**: `main`

---

## Commits

- **Range**: `4235f29..152cebe` (this receipt commit follows `152cebe`)
- **Count**: `27` (feature, fix, test, docs and lane merge commits; plus this receipt commit)

---

## Tasks

- **Completed**: `32 of 32` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

Validation: `bun run check` green at `152cebe` (typecheck incl. svelte-check, lint, format:check, 632 tests / 0 fail, build). Dev smoke (`bun --bun vite dev --port 5199` with `LIVESPEC_DATA_DIR=<tmp>`): `GET /` 200, `<tmp>/livespec.db` and `<tmp>/logs/` created.

---

## Contract deviations

- `SvelteKit imports` (internal): `dev` comes from `$app/env` and `Handle` from `@sveltejs/kit/hooks`, not `$app/environment` / `@sveltejs/kit`; SvelteKit 3.5.0 provides only the former (checked in `@sveltejs/kit@3.5.0` types and package exports). plan.md Contracts and design.md D10 updated.
- `Store type` (internal): `tokens.ts` derives the store type from `ReturnType<typeof openStore<AppDatabase>>` instead of naming `Kysely<AppDatabase>`, so `apps/web` needs no direct `kysely` dependency (Global Constraints: no new third-party dependency).
- `Failed build closes what was opened` test (internal, test method): `bun:sqlite` keeps `-wal`/`-shm` after close, so the planned file-absence check cannot hold; closure is proven by a second connection switching `journal_mode` to `delete`, with a positive control showing the probe fails while a connection is open.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `composition-root--task-1` | `4235f29..4fb5b7f` | approved | `2044415` |
| 2 | `composition-root--task-2` | `4235f29..f76579b` | approved after fix round 1 | `d7e2f9c` |
| 3 | `sequential` | `ac3d650..ccc9644` | approved after fix round 1 | n/a |
| 4 | `composition-root--task-4` | `4235f29..aecceb5` | approved | `7e47dfe` |
| 5 | `sequential` | `1b06f30..ae06c18` | approved after fix round 1 | n/a |
| 6 | `composition-root--task-6` | `0f46a3a..88da7be` | approved | `d2a0941` |
| 7 | `composition-root--task-7` | `0f46a3a..445b16c` | approved | `3624e62` |
| 8 | `sequential` | `886280a..57f36a5` | approved after fix round 1 | n/a |
| final | `sequential` | `840532c..152cebe` | whole-branch review "with fixes" → fix wave → approved | n/a |

---

## Next step

Run `/opsx-verify`.
