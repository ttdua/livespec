# Apply Receipt

**Change**: `mcp-tools-shaping`
**Iteration**: `1`
**Applied at**: `2026-12-15T04:02Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task and final reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.mcp-tools-shaping`
- **Worktree branch**: `mcp-tools-shaping`
- **Feature branch**: `change/mcp-tools-shaping`
- **Base branch**: `main`

---

## Commits

- **Range**: `b893da64..e38c2230` (receipt commit follows)
- **Count**: `24` (including 5 lane merges)

---

## Tasks

- **Completed**: `19 of 19` checkboxes in tasks.md
- **Remaining**: none

---

## Contract deviations

- `ScoutStart`, `FindingEvidenceInput`, `ProposedChangeInput`, `AmendmentInput`, `QuestionOptionInput` (internal names, exported): named aliases of inline Contract shapes, structure unchanged; recorded in plan.md Contracts.
- `createInMemoryShapingAgentPorts().calls.scouts` (internal): typed `ScoutStart[]` instead of `unknown[]` so tests assert on it; recorded in plan.md.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `mcp-tools-shaping--task-1` | `b893da64..ce9475c2` | Approved (2 minor fixed) | `ce2cef7c` |
| 2 | `mcp-tools-shaping--task-2` | `b893da64..1f8ef073` | Approved | `8cd1a504` |
| 3 | `mcp-tools-shaping--task-3` | `b893da64..ff48ff8b` | Approved (3 minor fixed) | `dc474f63` |
| 4 | `mcp-tools-shaping--task-4` | `b893da64..53657457` | Approved | `6969b052` |
| 5 | `mcp-tools-shaping--task-5` | `d972ee9f..24084e5a` | Approved (3 minor fixed) | `68f7a2f3` |
| 6 | `sequential` | `80b31193..6d49d846` | Approved | — |

Final whole-branch review over `b893da64..6d49d846`: Ready with fixes (2 Important, 5 Minor). Fix wave `6d49d846..e38c2230`; scoped re-review clean. `bun run check` at `e38c2230`: 5939 pass, 0 fail, build OK.

### Rulings made during apply

- Progress and acknowledgement lines: UTF-16 length and `/[\r\n]/` as the line-break rule, as elsewhere in the repo. Cost if wrong: one regex per validator.
- compose.test.ts fixtures for old data directories use the inputs migrations before `202612260000`, because Kysely applies migrations in one global name order. Cost if wrong: a startup migration failure on old data directories; compose tests now assert `ack_line` exists.
- No per-Shaping scout cap (design non-goal; the pool's slots bound running sessions). Cost if wrong: add a cap in #196 or in a follow-up.
- The line validation is kept in three layers (mcp schema, shapings, inputs); the copies agree today.
- `shaping-agent.ts` stays at 294 lines; split it when the next tool is added.

### Deferred minors

- T4: the combined `stuck`/`define-gate` test is not split.

---

## Next step

Run `/opsx-verify`.
