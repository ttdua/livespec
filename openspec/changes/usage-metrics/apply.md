# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `usage-metrics`
**Iteration**: `2`
**Applied at**: `2026-12-08T09:40Z` (iteration 2: reconcile with `main`)
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, one combined spec+quality review per task, final whole-branch review by `superspec.task-reviewer` with the `requesting-code-review` method; parallel writer lanes for tasks 1–2 and 3–5)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.usage-metrics` (iteration 1; removed at finalize). Iteration 2 ran on the feature branch in `/Users/naicoi/Projects/oss/livespec.change-usage-metrics`
- **Worktree branch**: `usage-metrics`
- **Feature branch**: `change/usage-metrics`
- **Base branch**: `main`

---

## Commits

- **Range**: `b690f99..2932e98` (iteration 1, worktree branch `usage-metrics`); iteration 2 is the merge of `origin/main` into `change/usage-metrics` (this receipt is part of it)
- **Count**: `28` (lane merges included)

---

## Tasks

- **Completed**: `24 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- Artifacts rebased on `model-pools` (#91, merged before apply): composition-root delta rebuilt on the new baseline (pools migrations and service), usage migration renumbered `202612100000` → `202612100100_usage_create_tables`, `AppDatabase` includes `PoolsTables`. Internal.
- `piPriceCatalog` reads pi-ai's catalog through `getBuiltinProviders`/`getBuiltinModels` (as `model-pools`' `piModelRegistry`) instead of `builtinModels()`; same data. Internal.
- `createRetentionSweep` deps: extra optional test hook `settings?: Pick<SettingsRepository, "get">`; `run()` refuses to delete and logs `warn` when the stored retention fails `validateUsageSettings` (final review). Public type, additive optional field; recorded in plan.md.
- `usage_settings.retention_days` has `check (retention_days between 1 and 3650)` (final review; migration unreleased, edited in place).
- Extra exported types: `FactQuery`, `RecordedEntry`, `StaticPriceEntry`, `UsageTestbed`; extra internal file `server/query-validation.ts`; test fixtures moved to `src/test-support/metrics-fixtures.ts`. Internal.
- `costPerMergedChange` divides by the merged facts' change ids (not the records' ids); a merged change with no retained record counts as `priced 0` (task 4 review, matches the spec text). Internal.
- Iteration 2 (reconcile with `main` before the PR): `main` gained `mcp-server` (#94), the shared helpers (#88, `traced`/`publishAfterCommit` in `@livespec/contracts/app`), open daemon access (#90) and the remote functions docs (#102). Conflicts in `compose.ts`, `wire.ts` and `compose.test.ts` were additive (usage and MCP bindings both kept; usage bindings follow `bindMcp`). `packages/usage/src/server/traced.ts` removed; services import `traced` from `@livespec/contracts/app`. The `composition-root` delta was rebuilt on the new baseline (mcp migrations and services, four MCP scenarios); the `domain-contracts` delta is unchanged (catalog baseline unchanged). `tests/web/mcp-route.test.ts` migrates `usageMigrations`, because the usage facts projector is attached to every wired store. `AppDatabase` includes `McpTables`. Internal.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `usage-metrics--task-1` | `a679364..51294fd` | approved | `23af149` |
| 2 | `usage-metrics--task-2` | `a679364..1f89def` | approved | `b3ed155` |
| 3 | `usage-metrics--task-3` | `d73e25a..920473b` | approved after fix round 1 (property test row status, unit attribution) | `a0f58f6` |
| 4 | `usage-metrics--task-4` | `d73e25a..003f884` | approved after fix round 1 (merged-change mean over merged facts, builder tiers) | `3dc9332` |
| 5 | `usage-metrics--task-5` | `d73e25a..73a99a1` | approved | `2f975ab` |
| 6 | sequential | `4649f14..fc3b2f5` | approved after fix round 1 (transaction-handle tests, query split) | n/a |
| 7 | sequential | `3b4841a..3c0f73c` | approved after fix round 1 (out-of-window report tests proven by mutation probes) | n/a |
| 8 | sequential | `d78f0b9..96724ed` | approved | n/a |
| final | sequential | `b690f99..39363b9` | ready for verify after one fix wave `866cdbf..39363b9` (memoized pricing, retention guard, sweep-start test, fixtures out of domain) | n/a |

Parked findings (for verify):
- Task 7 services were written before their tests (no RED run); compensated by controller mutation probes (sweep stop guard, interval, window refusal, delete counts, unit attempts, merged records all caught) and a test-first fix round.
- Sweep logs `usage retention sweep finished {0,0}` after a refused run (misleading info line).
- Phase time of an open phase runs to `now` even for a window that ended earlier; open requests opened before the window are not listed (spec wording: "now", requests selected by opening instant).
- A merged change whose records expired reports `priced 0`.
- `@livespec/usage` root entry exports `piPriceCatalog` (loads pi-ai's catalog module); a `/server` entry split may be wanted before a client imports cost types.
- `FALLBACK_ENTRY = "rules"` couples the decider metric to the producer's entry name (#36).
- Merged-change records are listed per change id (N+1, indexed); row order of per-change/phase metrics follows input order.
- Web server bundle grew ~1.4 MB (pi-ai catalog).

---

## Next step

Run `/opsx-verify`.
