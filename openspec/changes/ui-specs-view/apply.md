# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `ui-specs-view`
**Iteration**: `2`
**Applied at**: `2026-12-14 13:25`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-specs-view`
- **Worktree branch**: `ui-specs-view`
- **Feature branch**: `change/ui-specs-view`
- **Base branch**: `main`

---

## Commits

- **Range**: `dc6c2117..0c85b39c` (iteration 1 code `dc6c2117..083a1fb1`; iteration 2 fixes `1c5c3c9c..0c85b39c`; receipt commits follow)
- **Count**: `22`

---

## Tasks

- **Completed**: `27 of 27` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `SpecsView` / `buildSpecsView`: added `version: string` to the view (fourth `buildSpecsView` argument), computed with `specsVersion` from the same reads, so the page refreshes when the live version differs from the version it was read at. Reason: the final review found a stale baseline on project switch and an unrefreshed window between the `getSpecs` read and the first `watchSpecs` yield. Internal contract; plan.md rows updated.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `dc6c2117..dfcf0880` | approved | n/a |
| 2 | sequential | `efdc63d8..065467a9` | approved | n/a |
| 3 | sequential | `0a0f0c70..5d6559b0` | approved | n/a |
| 4 | sequential | `509111a8..007d74f5` | approved after 2 fix rounds | n/a |
| 5 | sequential | `c4c902bb..d4c545d8` | approved after 1 fix round | n/a |
| 6 | sequential | `2accb2c7..844f3d72` | approved after 1 fix round | n/a |
| final review | sequential | `15336932..083a1fb1` | with fixes → fix wave addressed 5/5 | n/a |
| iteration 2 (verify warnings W1–W6) | sequential | `1c5c3c9c..0c85b39c` | approved; 1 Important + 3 minors fixed in round 2 | n/a |

Iteration 2: closed verify warnings W1–W6 (empty-project and not-found e2e in `tests/e2e/specs-states.e2e.ts`, op-only badge test, `watchSpecs` idle-stream test on the binary seeded via `@livespec/projects`, plan.md `badgesFor` row, docs/item versions digested to 16 hex chars in `server/digest.ts`). `seedProject` dev command gained optional `{ repo }`.

Validation at the end of iteration 1: `bun run check` green (4954 tests), `bun run test:e2e` 54 passed, `bun run test:journeys:replay` 23 passed (24 cache entries, 0 model calls).

Rulings recorded during apply:
1. `badgesFor` returns `ReadonlyMap<DocId, readonly Badge[]>`; product and constraints lock keys resolve to their living item ids. If wrong, it costs a type tweak.
2. Tasks run sequentially, not in parallel lanes. If wrong, it costs wall-clock time only.
3. Journey recording uses `E2E_MODEL_*` from the shell environment. If wrong, it costs nothing.
4. `specsVersion` ignores change-name changes. If wrong, a renamed change shows its old name until the next doc event.
5. `v.entriesFromList(["then"])` (spec-body schema) and `Reflect.set(…, "then", …)` (dev seed) are accepted without a `lint/exceptions.json` entry. They are not suppressions; `then` is the scenario data key. If the owner prefers an approved exception entry, the swap is two small edits.

Fix to an earlier task found during apply: in Task 5, the glossary search hook imported the `domain.ts` barrel, which pulled `bun:sqlite` into the client bundle and broke hydration. The hook now imports directly, and a client-import guard test keeps it fixed.

Also changed outside the plan: the existing `Project navigation / Switching views` journey cache entry was re-recorded because the Specs page is no longer a placeholder. Specs journeys seed project `acme/specs-demo` so `acme/demo` stays empty for that journey.

---

## Next step

Run `/opsx-verify` (iteration 2).
