# Apply Receipt

**Change**: `ui-usage`
**Iteration**: `1`
**Applied at**: `2026-12-14 12:39`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task and whole-branch reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-usage`
- **Worktree branch**: `ui-usage`
- **Feature branch**: `change/ui-usage`
- **Base branch**: `main`

---

## Commits

- **Range**: `1811f34b..5d187511` (receipt commit follows)
- **Count**: `39`

---

## Tasks

- **Completed**: `29 of 29` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `costsQuery`, `filterIds` (internal, new): shared arg → query mapping; malformed project/change ids in query arguments fail with 400 instead of being dropped (task review ruling).
- `workflowQuery`, `changeCosts`, `changeCostBreakdown` (internal): return `Result`; `workflowQuery` takes a `ProjectModes` port instead of `Pick<ProjectService, "get">`; failed reads propagate instead of showing $0.00.
- `scopesArgSchema` (internal, new): schema for `getUsageScopes`.
- `parsePageState` (internal): takes `Pick<URLSearchParams, "get">`; accepts only UUID-shaped ids; `parseDimension` added; `goto` uses `{ reset: false }` (Kit 3 has no `keepFocus`/`noScroll`).
- `UsagePriceForms` row forms (internal): `removeOverride(id)` / `removeAlias(id)` return `form.for(id)` instances.
- `measureRequests` (internal test helper): takes the setup page explicitly: `measureRequests(browser, setup, opts)`.
- Fixture work-row targets keyed `rc-rel1..20` (real FixtureSource row ids) instead of `rc-1..20`.

No `public` contract changed.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `ui-usage--task-1` | `1811f34b..0efdd97f` | Approved | `de6541bc` |
| 2 | `ui-usage--task-2` | `1811f34b..c79f5665` | Approved | `f3e53b3e` |
| 3 | `ui-usage--task-3` | `1811f34b..a1e88a5f` | Approved | `e500b9f5` |
| 4 | `ui-usage--task-4` | `3ffd10cd..3bec745a` | Approved after fix round 1 | `f0e4e5e7` |
| 5 | `ui-usage--task-5` | `2e769078..669e8f92` | Approved after fix round 1 | `338a0c0e` |
| 6 | `ui-usage--task-6` | `bab4ab8b..4e5cbc9d` | Approved (+ fix round 1) | `85009ad9` |
| 7 | `ui-usage--task-7` | `0ff6633d..9f6119ba` | Approved (+ fix round 1) | `2e084b63` |
| 8 | `ui-usage--task-8`, `ui-usage--task-8b` | `0ff6633d..5e747395`, `7893e30c..fd03b0b3` | Approved after fix rounds 1–2 | `1555a4ba`, `4eb00c75` |
| 9 | `ui-usage--task-9` | `1811f34b..b9325745` | Approved after fix round 1 | `63e1043f` |
| 10 | `sequential` (controller gate) | — | gate green | — |
| final review | `ui-usage--final` | `7bbf306b..51ead862` | With fixes → fix wave Approved | `5d187511` |

Gate on `5d187511`: `bun run check` exit 0 (5126 pass, 0 fail); `bun run test:e2e` 54 passed; `bun run test:journeys:replay` (no model) 34 passed, 30 cache entries replayed.

---

## Next step

Run `/opsx-verify`.
