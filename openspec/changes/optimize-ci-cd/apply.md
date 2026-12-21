# Apply Receipt

**Change**: `optimize-ci-cd`
**Iteration**: `2`
**Applied at**: `2026-12-21 21:59`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`, task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.optimize-ci-cd`
- **Worktree branch**: `optimize-ci-cd`
- **Feature branch**: `ci/optimize-ci-cd` (worktree `/Users/naicoi/Projects/oss/livespec.ci-optimize-ci-cd`)
- **Base branch**: `main`

---

## Commits

- **Range**: `6834b858..74c720ac` (iteration 1 `6834b858..a8235c30`; iteration 2 adds Task 6 `29cf08d1..4e37630f` and this receipt)
- **Count**: `16`

---

## Tasks

- **Completed**: `23 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `5.5` — by design a sync/archive step: edit the Purpose lines of `openspec/specs/repo-scaffold/spec.md` (`task check`, CI moved to `ci-pipeline`) and `openspec/specs/test-determinism/spec.md` (`task test:unit`) by hand during `/opsx-sync` or `/opsx-archive`; deltas cannot modify Purpose.

---

## Contract deviations

- `pi-acp-release.yml jobs` / plan Task 4 Step 5: preflight exposes only `prerelease`, not `version` (nothing consumes it; the Contracts row already said so). plan.md Step 5 text aligned. Internal contract, no user decision needed.
- `test:unit` (public Taskfile contract, name unchanged): now `deps: [deps:node, build:web]` and `bun test --parallel`; `build:web` gets `run: once`. Approved by the user ("faster without affecting results") before iteration 2.
- `builtServerDir()` (internal): no longer builds; copies the prepared `apps/web/build/server` and throws "run `task build:web` first" when missing.
- `test:os` (part of the public Taskfile contract, shape unchanged): implemented with a shell `case` instead of `if:` on cmd entries, the fallback the plan allows. Task name and behaviour unchanged.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 Taskfile command surface | sequential | `6834b858..43c45747` | spec ✅, quality approved (2 minors fixed) | n/a (sequential) |
| 2 Local git hooks | sequential | `43c45747..63d56f67` | spec ✅, 1 Important fixed in round 1 | n/a |
| 3 CI workflows | sequential | `63d56f67..7376c7d2` | spec ✅, quality approved (minors fixed) | n/a |
| 4 pi-acp release hardening | sequential | `7376c7d2..cccdbb62` | spec ✅, quality approved (3 minors fixed) | n/a |
| 5 Docs and spec wording | sequential | `cccdbb62..988b6b80` | spec ✅, quality approved (2 minors fixed) | n/a |
| 6 Parallel unit tests (iteration 2, added on user request) | sequential | `29cf08d1..4e37630f` | spec ✅, quality approved (1 minor fixed: `build:web` `run: once`) | n/a |

Final whole-branch review over `6834b858..988b6b80`: no Critical/Important findings, ready to merge.

---

## Validation evidence

- Iteration 2: serial `bun test` 567 s (8025 pass); `task test:unit` 167 s / 168 s / 194 s in three consecutive runs, 8030 pass, 0 fail each; `task check` exit 0 in 196 s (8031 pass) after `run: once`.

- `task check` exit 0 (8029 pass, 0 fail) — Task 5 implementer run.
- `task test:unit` 8015/8023 pass, 0 fail — Task 3 and Task 4 runs.
- `actionlint` clean; `shellcheck scripts/release-preflight.sh` clean; `task test:os` and `task test:os OS_OVERRIDE=linux` exit 0 — controller run.
- pre-commit hook (`task fmt` → `task lint`) ran on every commit since Task 2; pre-push verified by the Task 2 implementer (failing test aborts, clean run exit 0).
- Not run: GitHub workflows (e2e.yml on main, pi-acp-release.yml on a tag) — first real run after merge / next `pi-acp-v*` tag.

---

## Next step

Run `/opsx-verify`.
