# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `mcp-server`
**Iteration**: `1`
**Applied at**: `2026-12-08 14:55`
**Executor**: `subagent-driven-development`. The implementer was `superspec.implementer`; per-task reviews, scoped re-reviews and the final whole-branch review were done by `superspec.task-reviewer`.

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.mcp-server`
- **Worktree branch**: `mcp-server`
- **Feature branch**: `change/mcp-server`
- **Base branch**: `main`

---

## Commits

- **Range**: `df9b4c1..HEAD`, where HEAD is the commit of this receipt and the last code commit is `ebcacdb`.
- **Count**: 14 including this receipt:
  - 6 feature and fix commits
  - 2 lane merges
  - 5 tasks.md tick commits
  - this receipt

Gate at `ebcacdb`: `bun run check` exits 0, with 1636 tests passing and 0 failing across 189 files, and the typecheck, lint, format and web build all passing.

---

## Tasks

- **Completed**: `18 of 18` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- **`McpHandlerDeps`** (internal, `@livespec/mcp/server`): an extra exported type naming the dependencies of `createMcpHandler`, used by the web wiring. The `createMcpHandler` shape is unchanged.
- **`ToolCallResult` and `CallOutcome` location** (internal): defined in `services/execute.ts` rather than `services/tool-calls.ts`, to remove a type-only import cycle. The shapes and the root exports are unchanged.
- **`mcpMigrations` name** (public, decided by the user on 2026-12-08): the migration was renamed from `202612100000_mcp_create_tables` to `202612110000_mcp_create_tables` while merging `main` into the feature branch.
  - `main` had gained `202612100000_pools_create_tables` from `model-pools`. Kysely refuses a new migration whose name sorts before one that has already run, so data directories already migrated by `main` would fail to start.
  - The name had never been released, so renaming it was safe.
  - `composeApp` now lists `mcpMigrations` after `poolsMigrations`.
  - Test: `composeApp > a data directory migrated before the mcp module still starts` (RED → GREEN).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `sequential` | `df9b4c1..d3e090e` | approved (4 minor deferred) | n/a |
| Task 2 | `sequential` | `e49de05..c1c6040` | approved after fix round 1/5 (TDD mutation evidence, hash and duration tests, binding copy, type cycle) | n/a |
| Task 3 | `mcp-server--task-3` | `0de4408..43457ba` | approved (2 minor deferred) | `b828792` |
| Task 4 | `mcp-server--task-4` | `0de4408..7e0e156` | approved (4 minor deferred) | `1284e9a` |
| Task 5 | `sequential` | `a12aec8..2f43cf1` | approved (3 minor deferred) | n/a |

The final whole-branch review (`df9b4c1..ebcacdb`) found no Critical or Important issues and judged the branch ready to merge. It triaged every deferred minor as acceptable. It also left five follow-up hardening notes:

1. The route file `routes/mcp/+server.ts` has no authenticated test; only its unauthenticated path is covered, by the compiled-binary test.
2. Tools may take a `v.looseObject` argument schema, which lets keys the registry never checked through; consider refusing loose schemas when write tools arrive.
3. A throwing handler's raw error object is logged; log only `error.message`.
4. The result is serialised to JSON twice.
5. Session tokens are not cleared when the container is disposed; revisit with `session-pool`.

---

## Next step

Run `/opsx-verify`.
