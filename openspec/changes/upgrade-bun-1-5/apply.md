# Apply Receipt

**Change**: `upgrade-bun-1-5`
**Iteration**: `2`
**Applied at**: `2026-12-22 12:52`
**Executor**: `subagent-driven-development` (`superspec.implementer` per task, `superspec.task-reviewer` per task and for the whole branch)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.upgrade-bun-1-5`
- **Worktree branch**: `upgrade-bun-1-5`
- **Feature branch**: `upgrade-bun-1-5` was checked out before step 0; the worktree already existed, so no second one was created. Decided at the code review gate: the pull request goes from this branch to `main`. The scaffold branch `spec/upgrade-bun-1-5` (`ed0655a0`, only the change stub) is not used.
- **Base branch**: `main`

---

## Commits

- **Range**: `b58574b5..0b6e9815`
- **Count**: `21` (before this receipt). The branch also holds `84913647` (archive of `optimize-ci-cd`) and `b58574b5` (planning artifacts).

---

## Tasks

- **Completed**: `30 of 30`
- **Remaining**: `none`

---

## Contract deviations

- `web:sync` (internal): `static/**` added to the sources and a second `status` check on `.svelte-kit/types/route_meta_data.json`, because `svelte-kit sync` writes that file too.
- Web `buildOptions` (internal): `sourcemap: "none"`. With the adapter's default, every stack frame of the ahead-of-time binary was `./compiled.js <anonymous>`. Keeping the names costs 12 MB. Task 6 used `linked`; the owner chose `none` after apply, with the same stacks and size.
- Web `buildOptions` (internal): `autoloadBunfig: false` written out. The previous JIT binary loaded `bunfig.toml` from its working directory, the ahead-of-time default does not. User-visible like the `.env` change; confirmed by the owner at the code review gate.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `b58574b5..0cf5fb8c` | PASS | none |
| Task 2 | sequential | `c69668b5..5612f680` | PASS | none |
| Task 3 | sequential | `ce801d9a..1915bca5` | PASS | none |
| Task 4 | sequential | `560a8d0e..0db1b586` | PASS | none |
| Task 5 | sequential | `9bbfd927..d4a6f6fc` | PASS | none |
| Task 6 | sequential | `7c64af38..d913c158` | PASS | none |
| Whole branch | sequential | `b58574b5..d75fb08f` | CHANGES_REQUESTED | none |
| Final fix wave | sequential | `d75fb08f..ef1452e7` | PASS | none |
| Owner request: `sourcemap: "none"` | sequential | `c8daf06e..eb3128bc` | approved at the code review gate | none |
| Iteration 2: gate notes W1 and W2 | sequential | `a2fcdf13..0b6e9815` | notes from the owner's approval, no behaviour change | none |

---

## Evidence

- Iteration 2: the `bunfig.toml` test fails on a JIT build that loads the file (`autoloadBunfig` true or left out) and passes with `false`. On an ahead-of-time build it passes either way, because Bun also needs `inspector` to run a `preload` there.
- `task check` on `eb3128bc` with `.task` removed: exit 0, same counts as below.
- `task check` on `ef1452e7` with `.task` removed: exit 0; 8063 pass, 4 skip, 0 fail (8067 tests in 851 files; 8046 before the change).
- `task test:unit` three times in a row: green on Bun 1.5.0 (Task 2) and on the ahead-of-time binary (Task 6).
- Playwright 172 passed, journeys replay 175 passed, on `876ea882`. Later commits changed two build options, `autoloadBunfig: false` and `sourcemap: "none"`; both suites were run again on that binary (`verify.md`).
- Rustrak: the four telemetry items arrive from the old and the new binary. The check ran on a throw-away container, not on `vr-rustrak`.

---

## Open items

- **Before merge:** run `e2e.yml` on Linux with `workflow_dispatch`. The ahead-of-time binary has only run on macOS, and Bun marks `aot` as experimental.
- **Later, at the first false positive:** guard R7 matches a task name anywhere in the argv, not only as the task name.
- **With #272:** the pi-acp test `config_options::unknown_thinking_value_is_rejected_without_pi_command` failed once at load 127 and passed 6 of 6 alone.
- **Already tracked in #258 and #235:** a second journeys replay fails on read-only files in `.e2e/data`.

---

## Next step

Code review gate: approved with notes (owner, in chat, 2026-12-22, range `origin/main..a2fcdf13`). The notes change no behaviour, so the gate does not reopen. Run `/opsx-verify`, then resume finalize at its step 3.
