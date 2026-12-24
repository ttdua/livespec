# Verification Report

**Change**: `e2e-army-only`
**Verified at**: `2026-12-24 14:23`
**Iteration**: `1`
**Verifier**: `superspec.verifier` (static checks), parent session (all runs, cited lines and titles checked again)
**Commit**: `cb9b4656`

**Outcome**: `PASS_WITH_WARNINGS`

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
$ openspec validate e2e-army-only
Change 'e2e-army-only' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 34 of 34, none open

`migration.md` was compared by script with the old files at `c46fa21d`: 172 declarations, 172 rows, none missing or extra; 169 name a check, 3 a journey.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence
- [x] REMOVED: the baseline behaviour is gone
- [x] RENAMED: not applicable, there is none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| One browser test runner | ADDED | Pass | `e2e.config.ts:14`, `package.json:12,45`, no `playwright.config.ts` |
| Technical checks | ADDED | Pass | `Taskfile.yml:284`, `e2e.config.ts:22` |
| Agent first actions | ADDED | Pass | `tests/repo/native-actions.ts:103` |
| Calls that are not user actions | ADDED | Pass | `tests/repo/native-actions.ts:57` |
| Counted native calls | ADDED | Pass | `tests/repo/native-actions.ts:57,103` |
| Native action list | ADDED | Pass, see W2 | `tests/repo/native-actions.json`, `tests/repo/native-actions.ts:24` |
| Test run directory | ADDED | Pass | `Taskfile.yml:254`, `e2e/app.ts:17` |
| No leftovers in the system temp folder | ADDED | Pass | `Taskfile.yml:270,332`, runs in section 4 |
| Groups run side by side | ADDED | Pass, see W1 | `e2e/app.ts:37`, runs in section 4 |
| Browser test commands documented | ADDED | Pass | `AGENTS.md:15,54`, `docs/design/workbench/30-platform.md:24` |
| Journeys cover user scenarios | MODIFIED | Pass | `tests/repo/journeys-check.ts`, `e2e.config.ts:17` |
| Seeding outside the agent | MODIFIED | Pass | `tests/repo/journeys-check.ts:5`, `tests/journeys/support/seed.ts` |
| Journey runner configuration | MODIFIED | Pass | `e2e.config.ts:9`, `e2e/app.ts:7`, `.gitignore:14` |
| Model only locally | MODIFIED | Pass | `e2e/model.ts:18`, `Taskfile.yml:270` |
| CI replay gate | MODIFIED | Pass | `.github/workflows/e2e.yml:34` |
| Grouped task names | MODIFIED | Pass | `Taskfile.yml:248` |
| E2E after merge | MODIFIED | Pass | `.github/workflows/e2e.yml:3` |
| Strict TypeScript | MODIFIED | Pass | `tsconfig.json:18` |
| Negative checks use a named quiet window | MODIFIED | Pass | `tests/e2e/support/quiet-window.ts:8`, `tests/repo/determinism-scan.ts:260` |
| Test determinism guards | MODIFIED | Pass | `tests/repo/determinism-scan.ts:260`, `tests/repo/test-determinism.test.ts:498` |
| Playwright test server port | REMOVED | Pass | config, `support/port.ts` and `e2e-port.test.ts` are deleted |
| Test server ports documented | REMOVED | Pass | `LIVESPEC_E2E_PORT` appears only in the test that forbids it |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test, a recorded run or, for one, a review
- [x] The project test command was run fresh in this step

**Test commands and results** (all at `cb9b4656`; e2e runs had no model variables):

| Command or run | Exit | Result |
|---|---|---|
| `task check` | 0 | unit 8962 pass, 0 fail, 4 skip (opt-in agent smoke tests); lint, Rust, Go and the web build pass |
| `task e2e` | 0 | technical 170/170, journeys 176/176 |
| Both groups in two worktrees at once, round 1 | 201 | 691 of 692 passed; "Board actions / Single-flight refresh" failed once, see W1 |
| The same, round 2 | 0 | 692 of 692 |
| `e2e.yml` run 51532406361 | success | `technical`, `journeys`, `e2e-ok` |
| Journey replay with one recording removed | 201 | `REPLAY_MISSING`, as specified |
| Technical run killed with `kill -9` after 3 tests, then a new run | 137, 0 | `TMPDIR` empty after both |
| Technical run without a browser path | 201 | `TMPDIR` empty |
| `e2e list` | 0 | `TMPDIR` holds only Node's compile cache, no data directory |

The four side-by-side runs also had `TMPDIR`, `LIVESPEC_DATA_DIR` and `CI=0` exported: `TMPDIR` stayed empty, the exported data directory was never created, and replay stayed strict. The real system temp folder got no new `livespec-e2e-`, `livespec-binary-e2e-` or `e2e-chrome-` entry.

Test files are in `tests/repo/`.

### browser-tests

| Scenario | Test |
|---|---|
| Playwright is gone | `journeys.test.ts`: no manifest declares Playwright; there is no Playwright config; no repository code imports it |
| Replay without a model | run: `task e2e`, CI |
| Model-judged result is refused | `native-actions.test.ts`: no technical check lets the model judge a result |
| Unlisted native action is refused; Stale entry is refused | `native-actions.test.ts`: every native call is listed, and every entry has its call |
| Browser back is counted; Every evaluate is counted | `native-actions.test.ts`: counts keyboard, mouse, history and evaluate calls |
| Agent action needs no entry | `native-actions.test.ts`: leaves agent steps, page loads, comments and strings alone |
| Convenience is not a reason | review: the entries were read, none cites speed, cost or stability |
| Opening a page needs no entry | `native-actions.test.ts`: leaves opening pages, watching requests, the clock and second sessions alone |
| Entry without a reason is refused | `native-actions.test.ts`: refuses … and names the entry |
| Each run starts empty | `journeys.test.ts`: the run directory is emptied …; journey replay is strict … |
| Exported data directory is ignored | `journeys.test.ts`: the journey app service …; run: side by side, both groups |
| Interrupted run leaves the temp folder clean; Listing and a missing browser create nothing | runs above |
| Both groups at the same time; Technical checks in two worktrees | runs above |
| Hardcoded origin is refused | `test-determinism.test.ts`: R12 |
| AGENTS.md describes one runner | `agents-md.test.ts`: AGENTS.md describes one runner |

### user-journeys

| Scenario | Test |
|---|---|
| Journey names a living scenario; Journey of an active change | `journeys.test.ts`: journeys name living scenarios once …; collectScenarios reads living specs and active change deltas … |
| Actions through the agent, results through expect | `native-actions.test.ts`; `journeys.test.ts`: checker rejects agent.assert/waitFor/extract; review for the `expect` after each step |
| The six seeding scenarios | `journeys.test.ts`: checker accepts / rejects seed helpers …; run: journeys |
| Cache committed, output ignored | `gitignore.test.ts` |
| Pinned dependencies; Identity keeps the recorded cache key | `journeys.test.ts`: exact-pinned dev dependencies; the pinned identity keys every committed cache entry |
| Only the selected target's server starts | `journeys.test.ts`: each target runs its own files against its own app service … |
| Two worktrees replay at the same time; Missing cache entry in replay; Replay without a model | runs above |
| CI job shape; CI job passes without a secret | `ci.test.ts`; CI run |

### ci-pipeline, repo-scaffold, test-determinism

| Scenario | Test |
|---|---|
| Leaves are callable on their own | `scripts.test.ts`: Taskfile declares the grouped tasks |
| Merge to main runs e2e | `ci.test.ts` checks the trigger; the run on `main` follows the merge |
| E2E workflow shape | `ci.test.ts`: … in parallel and reports e2e-ok; e2e jobs call task … |
| The Strict TypeScript scenarios | `web-typecheck.test.ts`, `scripts.test.ts`; `task check` |
| Bare wait is refused; The helper may wait | `test-determinism.test.ts`: R5; accepts the quietFor helper itself |
| Navigation outside openPage is refused | `test-determinism.test.ts`: R11 |
| The other determinism scenarios | `test-determinism.test.ts` R1 to R7, `prepared-build.test.ts`, `helpers.test.ts` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D7 match the code
- [x] Contracts, with the deviations recorded in apply.md, match the code, except W2

| Entry | Result |
|---|---|
| `Group`, `appIdentity`, `appOptions` | matched, `e2e/app.ts:4,7,17` |
| `openPage` | matched, `e2e/pending.ts:30` |
| `e2e.config.ts` | matched |
| `e2e:run-dir`, `e2e:run`, `e2e:technical:replay`, `e2e:technical:record` | matched, `Taskfile.yml:254-296` |
| `build:web` | matched, `Taskfile.yml:332` |
| `e2e:playwright`, `e2e:data`, `LIVESPEC_E2E_PORT` (removed) | matched, gone |
| `nativeCalls`, `parseNativeActions`, `judgedAgentCalls` | matched, `tests/repo/native-actions.ts:103,42,131` |
| `hardcodedOrigins`, `placeholderTexts` | matched, `tests/repo/determinism-scan.ts:275`, `tests/repo/journeys-check.ts:32` |
| `native-actions.json` | shape matched; W2 on the `test` field |
| `migration.md` | matched |
| Deviations in apply.md | matched: `--bypass-lock`, build `TMPDIR`, `openPage`, R11, helper split, `finishedBodies`, `untilQuiet`, new scans, mouse flag, seed lists, leaving with Back, hand-edited briefs |

D5 names two scanned folders; the guard also scans `e2e/`, as the spec now says.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` is empty)

**Commit range**: `2a87142f..23557633` (69 commits), then the receipt commit `cb9b4656`. The branch is pushed and holds all of `main`.

---

## Issues

**CRITICAL**: none.

**WARNING**

- **W1. One check is flaky because of a known product bug, #331 (open).** "Board actions / Single-flight refresh" failed in 1 of 6 full technical runs of this step: the app sent one extra `getBoard`, which the spec forbids. The bug was reported on 2026-12-23 from the old Playwright check, at 2 of 120 runs on `main`, and this change does not touch the board. A failure turns `e2e-ok` red and blocks a `pi-acp` release.
  Recommendation: fix #331 next, following its direction (compare the counters, not only inequality). Update the issue: the test is now `tests/e2e/board-live.check.ts`. Do not weaken the check or add a retry.
- **W2. Five entries of `native-actions.json` name the wrong holder in `test`.** The spec asks for the test title, or the helper that holds the call. Should be: `tokenColors` (`theme.check.ts`), `chipInput` (`reference-chips.check.ts`), `mainScroll` and `scrollMainTo` (`dialogs.check.ts`), `scrollChatToTop` (`chat-live.check.ts`).
  Recommendation: correct the five values before the merge.
- **W3. A local user path is in the public repository.** `apply.md:12` holds the worktree path, and commits before `dffcdc40` hold a shortened path in two recordings. `main` already has such paths in 267 files.
  Recommendation: write `~` in `apply.md:12` and squash-merge.

**SUGGESTION**

- S1. The native action scan does not see `x.fill?.()`, `x["fill"]()`, an alias of `screen.keyboard`, or `dispatchEvent`. None is used today. Add them to issue draft 9.
- S2. No test runs the `e2e-ok` script. Cover it with issue draft 5.
- S3. No test covers `CI_MODEL_CALL_FORBIDDEN` in `e2e/model.ts`. Add one for `createModel({ CI: "1" })`.
- S4. `journeys.test.ts:343` asserts the data directory of the journeys only. Run it for both groups.
- S5. The Playwright import scan skips `packages/adapter-bun/test/` and `crates/pi-acp/extension/`. Add both patterns.
- S6. The entry for the 20,001-character text gives the recorder's 4,096-character limit as its reason, which the spec does not name. Name that case in the requirement, or have the owner confirm the entry.
- S7. Nothing stops a local path from entering a new recording. Add a repository test over `.e2e/cache/`.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting W1 (flaky check, #331), W2 (five labels) and W3 (local path)
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: run `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive`.

---

## Follow-up after this report

Both edits were made after the runs above, on the owner's decision of 2026-12-24. They change labels and one documentation line, no check and no behaviour.

- W2: fixed, the five `test` values name the helper that holds the call.
- W3: `apply.md:12` uses `~`. The older commits remain, so the squash merge is still needed.
- W1 is unchanged and tracked in #331.
