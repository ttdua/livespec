# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `mcp-library`
**Iteration**: `3`
**Applied at**: `2026-12-09 08:40 UTC`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task and final reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.mcp-library`
- **Worktree branch**: `mcp-library`
- **Feature branch**: `change/mcp-library`
- **Base branch**: `main`

---

## Commits

- **Range**: `06a0eb6..<receipt commit>` (iteration 1 `06a0eb6..6b5c22e` incl. its apply and verify receipts; iteration 2 `6b5c22e..611cb49` incl. the Task 8 artifact commit `4df138e`, the tasks tick and its receipts; iteration 3 `611cb49..7e1282b`; then this receipt)
- **Count**: see `git log --oneline 06a0eb6..HEAD` (no fixed count, so the receipt commit does not make it stale)

---

## Tasks

- **Completed**: `30 of 30` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- none (all public and internal contracts match `plan.md` Contracts; `ProbeErrorCode` was added in `ports.ts` as a named alias of the existing `McpProbe` error union, with no change in shape)

Spec changes during apply:
- Iteration 2 (approved at the gate after verify iteration 1): requirement "Environment then keychain" now warns at most once per variable; new requirement "Runtime report validation"; Task 8 added to tasks.md and plan.md (commit `4df138e`).
- Iteration 1, wording only (no behaviour change): scenario "Server that never answers" timeout raised from 200 ms to 1500 ms so the fixture can record its pid before the kill (commit `92acac8`).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `06a0eb6..aa33791` | approved | n/a |
| 2 | sequential | `4374dd3..a3b3785` | approved after 1 fix round | n/a |
| 3 | sequential | `499ebb5..7c50a77` | approved (1 Important ruled: atomic remove handled in Task 6) | n/a |
| 4 | sequential | `3107fa1..9f6c788` | approved | n/a |
| 5 | sequential | `0dc1a34..6bd6618` | approved after 1 fix round | n/a |
| 6 | sequential | `cbc8fdd..0544fa5` | approved | n/a |
| 7 | sequential | `312dbc6..6e038d5` | approved | n/a |
| final | sequential | `820a0f6..92acac8` | whole-branch review "with fixes" → fix wave, re-review all addressed | n/a |
| 8 (iteration 2) | sequential | `4df138e..5c2113b` | approved after 2 fix rounds (root export surface) | n/a |
| final (iteration 2) | sequential | `06a0eb6..5c2113b` | whole-branch review: ready to merge, 4 cosmetic minors parked | n/a |
| iteration 3 | sequential | `611cb49..7e1282b` | approved (root entry narrowed to explicit export lists) | n/a |

Full gate at `7e1282b`: `bun run check` exit 0 (3152 tests pass, build ok).

Verify iteration 2 warning resolved in iteration 3: the root entry now uses explicit export lists, so `serversToResolve` and the validation constants (`MAX_NAME_LENGTH`, `MAX_VARIABLES`, `NAME_PATTERN`, `RESERVED_NAMES`) are package-internal again; the iteration 2 ruling that kept the constants public is withdrawn (`validateServer` is public and is what client preflight should call). The root runtime surface is exactly the domain functions listed in `plan.md` plus `MASK`, asserted by `tests/repo/mcp-library-entries.test.ts`.

Verify iteration 1 follow-ups resolved in iteration 2 (Task 8): public surface narrowed, runtime report validation, keychain warn-once, stale-check comparison, store read guards, hostname check, single-pass masking, probe 401 / -32001 tests, scenario-named tests.

Carried to other issues (bodies updated on GitHub): #42 `session-pool` (filter servers by agent MCP capabilities and map `transport` → ACP `type`; never log resolved plans; report runtime tools before planning; surface skipped servers); #64 `ui-settings-library` (stored-text hints for args and header templates; show where variables resolve and warn on `LIVESPEC_*` names; forge/git flag as advice).

Parked (cosmetic, no follow-up): `test-support.ts` lives in `src/` (not exported); comments for fail-loud denial reads and `JSON.stringify` key order in `check.ts`; denial message wording for empty names.

---

## Next step

Run `/opsx-verify`.
