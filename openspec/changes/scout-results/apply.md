# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `scout-results`
**Iteration**: `1`
**Applied at**: `2026-12-19 10:17`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`, final whole-branch review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.scout-results`
- **Worktree branch**: `scout-results`
- **Feature branch**: `change/scout-results`
- **Base branch**: `main`

---

## Commits

- **Range**: `a6d919a1..d2956bed` (this receipt's commit follows)
- **Count**: `19` (including 5 lane merges)

---

## Tasks

- **Completed**: `20 of 20` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `@livespec/scouts` exports: added `parseFinding`, `ScoutsDb`, `sqliteSurveyRepository`, `SurveyRepository`, `MAX_TEXT`, `MAX_PATH_TEXT`, `DELIVER_EFFECT`, `CLOSE_EFFECT` beyond the Contracts table. These are additive internal helpers and constants used by the app wiring and the cap parity test. No listed shape changed.
- `SCOUT_EVIDENCE_CAPS` (new, `@livespec/mcp` `scout-ports.ts`): the scout tool's own evidence caps (path 500, command 2000, output 2000, url 500). They equal the scouts domain limits, which the final review found were tighter than the shared Shaping evidence schema. The Shaping schema is unchanged, and parity is pinned by `tests/repo/scout-caps-parity.test.ts`.
- `tools/schema.ts` (new, `@livespec/mcp`): shared valibot helpers and the Shaping `evidence` schema, extracted from `shaping-agent.ts`. Internal refactor with no behaviour change.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `scout-results--task-1` | `a6d919a1..f8f6cbfe` | spec ✅, quality approved (red→green verified by parent) | `bfe29a0e` |
| 2 | `scout-results--task-2` | `a6d919a1..0fd5ceed` | spec ✅, quality approved | `dc2e2135` |
| 3 | `scout-results--task-3` | `bfe29a0e..7109ab47` | spec ✅, quality approved | `89bcb8ea` |
| 4 | `scout-results--task-4` | `89bcb8ea..d6ef077d` | spec ✅, quality approved after fix round 1 (`</data>` test) | `5887c3f5` |
| 5 | `scout-results--task-5` | `a6d919a1..3a1b3572` | spec ✅, quality approved after fix round 1 (2 minors) | `59a089a6` |
| 6 | `sequential` | `5887c3f5..77c6cbf7` | spec ✅, quality approved after fix round 1 (real ACP exit, real Shaping replacement) | n/a (on `scout-results`) |
| final | `sequential` | `6790ac10..d2956bed` | final review "ready with fixes" (evidence caps, effect constants, one-line open points); fix wave re-review approved | n/a |

Validation on `d2956bed`: `bun run check` exit 0, run twice in a row (7616 pass, 0 fail, build ok).

Deferred minors (not fixed; the final review triaged each as no-fix-before-merge):
- `reconcile` abandons on an empty `ofTask`. Safe because the survey is opened after `pool.open`.
- `store/index.ts` re-exports through a retyped const alias.
- `scouts.changed` is "not followed" in orchestrator routing, which is correct.
- Two test-only nits in `wire.test.ts`: `rows.at(-1)` and `as never`.

---

## Next step

Run `/opsx-verify`.
