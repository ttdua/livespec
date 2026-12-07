# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `project-settings`
**Iteration**: `1`
**Applied at**: `2026-12-07 22:15`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`; final whole-branch review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.project-settings`
- **Worktree branch**: `project-settings`
- **Feature branch**: `change/project-settings`
- **Base branch**: `main`

---

## Commits

- **Range**: `ce04059..5acdb3e` (receipt commit `bc46781` follows)
- **Count**: `14`

---

## Tasks

- **Completed**: `20 of 20` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

Gate evidence: `bun run check` in the worktree at `5acdb3e` exits 0 (svelte-check 0 errors / 0 warnings, oxlint `--deny-warnings`, oxfmt check, 752 pass / 0 fail, web build).

---

## Contract deviations

- `validateProjectSettings`, `validateAppSettings` (internal additions): full-value validators in the domain so stored rows are re-validated by domain rules instead of a completeness check in `store/rows.ts` (Task 3 review).
- Internal modules not in the plan: `domain/fields.ts`, `domain/decide.ts` (`DecideContext`, `SettingsChange`, `decideChange`), `server/deps.ts` (`ProjectServiceDeps`, `reposFor`), `server/traced.ts`; `AppSettingsDeps` exported from the root entry. Shapes of the plan's public contracts unchanged.

Rulings made during apply (no contract change):
- `server/ports.ts` imports Kysely and `ProjectsTables` types while `store/` imports `RepositoryFactory` (type-only cycle) — kept, as design D1 allows Kysely types in `server/` and the contract fixes the factory shape. Cost if wrong: move the factory type into `store/`.
- `list()` stays on `ProjectRepository` instead of a separate query module — spec and contract require it. Cost if wrong: extract a queries module.
- Stored app settings with an unknown key fail the read (strict) — matches "unknown settings are problems" and "corrupt stored settings throw". Cost if wrong: a downgrade fails loudly.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `ce04059..5ab2053` | approved | n/a (sequential) |
| 2 | sequential | `a634b91..f9db25b` | approved after 1 fix round | n/a (sequential) |
| 3 | sequential | `596239d..aaee796` | approved after 1 fix round (2 rulings) | n/a (sequential) |
| 4 | sequential | `0341475..7bd7112` | approved after 1 fix round (1 ruling) | n/a (sequential) |
| 5 | sequential | `cc323a6..2dff801` | approved | n/a (sequential) |
| final | sequential | `ce04059..25dd695` + fix `25dd695..5acdb3e` | ready to merge; fix wave re-review clean | n/a |

---

## Post-PR iterations

### post-PR iteration 2 — merge `origin/main` (2026-12-07 22:45)

- **Trigger**: PR #79 was `CONFLICTING` with `main` after `forge-accounts` (`6f6ae81`) merged; CI could not run.
- **Commit**: `263cb68` (merge of `origin/main` into `change/project-settings`; range `284c45c..263cb68` plus this receipt commit)
- **Resolution**: kept both sides in `apps/web/src/lib/server/composition/{tokens,compose,wire}.ts` (forge services + projects services, `AppDatabase = OutboxTables & ForgeTables & ProjectsTables`, migrations store → forge → projects, `composeApp(config, { home, err?, forge? })`); compose tests go through the forge-fake helper with home `/home/u`; `forge-tokens.test.ts` passes `bus`. Delta spec `composition-root` rebased on main's current "Composition root" requirement (forge text and "Tea config path reaches the forge services" scenario kept).
- **Review**: merge resolution reviewed by `superspec.task-reviewer` — approve (no Critical/Important).
- **Gate**: `bun run check` exit 0 (svelte-check 0 errors / 0 warnings, 894 pass / 0 fail, build).

## Next step

Run `/opsx-verify`.
