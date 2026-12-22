# Apply Receipt

**Change**: `optimize-ci-cd`
**Iteration**: `5`
**Applied at**: `2026-12-22 08:18`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`, task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ci-optimize-ci-cd` (iterations 1-4 ran in `/Users/naicoi/Projects/oss/livespec.optimize-ci-cd`, merged fast-forward and removed)
- **Worktree branch**: `ci/optimize-ci-cd` (iterations 1-4: `optimize-ci-cd`, deleted after the merge)
- **Feature branch**: `ci/optimize-ci-cd` (worktree `/Users/naicoi/Projects/oss/livespec.ci-optimize-ci-cd`)
- **Base branch**: `main`

---

## Commits

- **Range**: `6834b858..e53c661c` plus the receipts (iteration 5 Task 9 `4de94509..6f15969a` and wait limits `e53c661c`; iteration 1 `6834b858..a8235c30`; iteration 2 Task 6 `29cf08d1..4e37630f`; iteration 3 Task 7 `e2cf0cc2..7876e80c`; verify `27c4f377`; iteration 4 design fix `3b5c9ea6` and Task 8 `6dcbf911..caa6624d`)
- **Count**: see `git log 6834b858..HEAD`

---

## Tasks

- **Completed**: `32 of 33` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `5.5` — by design a sync/archive step: edit the Purpose lines of `openspec/specs/repo-scaffold/spec.md` (`task check`, CI moved to `ci-pipeline`) and `openspec/specs/test-determinism/spec.md` (`task test:unit`) by hand during `/opsx-sync` or `/opsx-archive`; deltas cannot modify Purpose.

---

## Contract deviations

- Wait limits raised with the user's approval (design Decision 13), an exception to the "no timeout raises" rule: bun default 30 s, adapter frames 30 s, web server start 25 s, ACP `until` 10 s.
- Task 9 (internal): `withoutGitEnv` filters only `process.env`; the explicit env is merged after it, because `isolatedGitEnv` sets `GIT_CONFIG_*` and `GIT_AUTHOR_*` on purpose. `test:go` runs `go -C crates/pi-acp/pig-bridge test ./...` instead of `dir:`. R8 fixtures are inline, as for R7. Step 7 ran against a probe clone, not the real repository.
- spec `ci-pipeline` *Pinned CI actions*: wording aligned with the workflows (read-only at workflow level, job override where needed).
- `pi-acp-release.yml jobs` / plan Task 4 Step 5: preflight exposes only `prerelease`, not `version` (nothing consumes it; the Contracts row already said so). plan.md Step 5 text aligned. Internal contract, no user decision needed.
- `test:unit` worker count (public behaviour, task name unchanged): `bun test --parallel={{.TEST_WORKERS}}`, `TEST_WORKERS` = `$LIVESPEC_TEST_WORKERS` or half the online cores, min 1. Approved by the user before iteration 4; CPU-independence of the affected tests tracked in #272.
- `lint:types` (public): now an umbrella over new leaves `lint:types:root|design|pi-acp` (`bun check --no-script -p <project>`) and `lint:types:web` (`svelte-check`); leaves and `build:web` declare `sources`. Approved by the user before iteration 3. Bun 1.5 / TypeScript 7.1 tracked in #270.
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
| 9 Hook-safe test environment (iteration 5, from the finalize push incident) | sequential | `4de94509..6f15969a` | spec ✅, quality approved (2 of 4 minors fixed in round 1) | n/a |
| 8 Worker cap for parallel unit tests (iteration 4, from the finalize test run) | sequential, inline (`executing-plans`, Easy) | `6dcbf911..caa6624d` | TDD RED→GREEN (2 fail → 82 pass); no subagent review (Easy, user-approved inline); covered by the finalize code review gate | n/a |
| 7 Faster lint hook (iteration 3, added on user request) | sequential | `e2cf0cc2..7876e80c` | spec ✅; 2 Important (incomplete `sources`) fixed in round 1, re-review approved; controller added the remaining source assertions | n/a |
| 6 Parallel unit tests (iteration 2, added on user request) | sequential | `29cf08d1..4e37630f` | spec ✅, quality approved (1 minor fixed: `build:web` `run: once`) | n/a |

Final whole-branch review over `6834b858..988b6b80`: no Critical/Important findings, ready to merge.

Second whole-branch review, Tasks 6-9, at `6f15969a`: verdict "fix first". Outcome per finding:

- Script exec bits unverified: checked, both are `100755`.
- `build:web` runs unwrapped in the hook: run with `GIT_*` pointing at a canary and git calls logged; `fmt` made none, `lint` and `build:web` only `git rev-parse HEAD`; canary unchanged. Not wrapped.
- Task 9 unticked and unrecorded: done in this receipt.
- *Parallel run passes on a busy machine* may promise too much: scenario removed; heavy outside load is not a requirement (user decision, design Decision 13).
- `task fmt` rewrites files that are not staged: true, but in a throwaway repository `stage_fixed` committed only the staged file.
- Job-level `permissions`: spec wording fixed. R8 being lexical: accepted, the wrapper is the primary guard.

---

## Validation evidence

- Iteration 5, final: `rm -rf .task && task check` on the code of `e53c661c`: exit 0 in 218 s at load 34-37, 8042 pass, 4 skip, 0 fail, Rust 259 pass. The run on `c0917728` just before failed 6 cases of `config_options.rs` at the old 10 s limit (load 41-48).
- Iteration 5, incident: the first pre-push of the finalize step ran `task test` with git's hook variables; test helpers then wrote `core.bare=true` and `http.receivepack=true` to the shared `.git/config`, added a `seed` commit deleting every file to `ci/optimize-ci-cd` and replaced the worktree index. Nothing reached the remote. Config, ref and index were restored with the user's approval.
- Iteration 5, fix: canary test RED before, GREEN after. `task check` at `6f15969a`: first run failed 2 tests by timeout (`turns.test.ts`, `loopback-servers.test.ts`; load rose to 44; both files passed 3 of 3 alone; #272), second run exit 0 in 205 s, 8042 pass, 0 fail, Rust 259 pass. Busy-machine run (10 `yes`, load 66 at the end): exit 0 in 201 s, 8042 pass. Real `.git/config` and refs unchanged after each.
- Iteration 4: finalize `task check` first failed 6 tests by timeout at load average 41 (unrelated cargo build on the machine); the same 3 files passed 44/44 alone. After the worker cap: baseline `rm -rf .task && task check` exit 0 in 190 s (8036 pass, 4 skip, 0 fail; Rust 259 pass); busy-machine run (10 `yes` processes, load 69) `task test:unit` exit 0 in 136 s, 8036 pass, 0 fail. Under heavier outside load (cargo build plus 10 `yes`, load 56–70) one `git-cli.test.ts` case still timed out; tracked in #272.
- Iteration 3: `task lint` 45 s → 14 s cold, 4 s with no change, 13 s after a `packages/*/src` edit, 6 s after a docs-only edit; `bun check` root 1.3 s vs `tsc` 15 s with identical diagnostics; `task test:unit` 177 s then 138 s with timings; `task check` exit 0 in 160 s (8039 tests, 0 fail). Skip check: second `task lint:types` fully skipped, editing `apps/web/remote-files-plugin.ts` re-ran `lint:types:root`.
- Iteration 2: serial `bun test` 567 s (8025 pass); `task test:unit` 167 s / 168 s / 194 s in three consecutive runs, 8030 pass, 0 fail each; `task check` exit 0 in 196 s (8031 pass) after `run: once`.

- `task check` exit 0 (8029 pass, 0 fail) — Task 5 implementer run.
- `task test:unit` 8015/8023 pass, 0 fail — Task 3 and Task 4 runs.
- `actionlint` clean; `shellcheck scripts/release-preflight.sh` clean; `task test:os` and `task test:os OS_OVERRIDE=linux` exit 0 — controller run.
- pre-commit hook (`task fmt` → `task lint`) ran on every commit since Task 2; pre-push verified by the Task 2 implementer (failing test aborts, clean run exit 0).
- Not run: GitHub workflows (e2e.yml on main, pi-acp-release.yml on a tag) — first real run after merge / next `pi-acp-v*` tag.

---

## Next step

Run `/opsx-verify`.
