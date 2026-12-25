# Verification Report

**Change**: `surface-swallowed-errors`
**Verified at**: `2026-12-25T12:48:46Z`
**Iteration**: `1`
**Verifier**: `superspec.verifier` collected the evidence for checks 3 to 5. The parent ran checks 1, 2 and 6 and all test commands, confirmed by script that every requirement and scenario has a row and that every cited line is a test, and checked the lint exceptions, directives and comments itself.

---

## 1. Structural Validation (`openspec validate surface-swallowed-errors`)

- [x] The command passes for this change

**Result**: exit 0, with `--strict`

```text
Change 'surface-swallowed-errors' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 29 of 29

---

## 3. Requirement Evidence

- [x] ADDED: 15 of 15 have implementation evidence
- [x] MODIFIED: 6 of 6 have implementation evidence
- REMOVED, RENAMED: `Not applicable`, there are none

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| app-daemon: Failed clean-up of a failed start | ADDED | Pass | `apps/web/src/lib/server/daemon/daemon.ts:141-147` (three steps, rethrow), `:181-182` (print, exit 1); `apps/web/src/lib/server/composition/close-after-failure.ts:18-29` |
| app-daemon: Instance files that cannot be read | ADDED | Pass | `apps/web/src/lib/server/daemon/instance.ts:42-49` (`ENOENT` only), `:127-141`, `:163`, `:179-182`; `apps/web/src/lib/server/daemon/shutdown.ts:102-104` |
| composition-root: Build mode falls back to the rules | ADDED | Pass | `apps/web/src/lib/server/composition/unit-advisor.ts:86,101,110,129,132` |
| composition-root: Composition failure cleanup | MODIFIED | Pass | `apps/web/src/lib/server/composition/compose.ts:422,427-430`. The original error is still rethrown and the adapters still closed. See the warning on `closeAfterFailure` |
| composition-root: Request scope per HTTP request | MODIFIED | Pass | `apps/web/src/lib/server/composition/request.ts:83-115`. Per-request scope, `locals.scope` and disposal on both paths still hold |
| mcp-library: Probe process that cannot be killed | ADDED | Pass | `packages/mcp-library/src/adapters/sdk-probe-stdio.ts:18-25,48` |
| observability: A failed capture keeps the error log | ADDED | Pass | `apps/web/src/lib/server/composition/request.ts:25-31,174-197,209-218`. |
| observability: Daemon log forwarding | MODIFIED | Pass | `packages/telemetry/src/logger.ts:23-37`. File write, level, scrubbing and no failure to the caller still hold |
| orchestrator: User redirect to an answer | MODIFIED | Pass | `packages/orchestrator/src/server/redirect.ts:62-70,107-109`; the mark is conditional in `store/chat-repository.ts` `markHandedBack`. Store, mark, submit and late replay still hold |
| repo-workspace: Failed clone progress reports | ADDED | Pass | `packages/repo-git/src/git-cli/clone-reporter.ts:48-50`; `workspace/clone-events.ts:45,120-121` |
| repo-workspace: Failed clean-up of a clone | ADDED | Pass | `packages/repo-git/src/git-cli/git-cli.ts:103-112`; `clone-cleanup.ts:15-19` |
| session-pool: Failed trigger text read | ADDED | Pass | `packages/session-pool/src/server/effort-ask.ts:25-37` |
| session-pool: Failed close of an agent session | ADDED | Pass | `packages/session-pool/src/acp/session-runtime.ts:72-83,160-165` |
| session-sandbox: Host paths that cannot be checked | ADDED | Pass | `packages/session-pool/src/missing-path.ts:8-18`; `sandbox/existing-paths.ts:10-80`; `acp/adapter.ts:129-132` |
| session-sandbox: Host paths a session can start without | ADDED | Pass | `packages/session-pool/src/sandbox/host-paths.ts:99-122,183-216` |
| session-sandbox: Failures of the sandbox's own steps are logged | ADDED | Pass | `sandbox/check.ts:71-74,87,142-146`; `sandbox.ts:134`; `profile-files.ts:26-29`; `acp/confined-spawn.ts:53-62` |
| ship-and-merge: Every failed issue step is reported | ADDED | Pass | `packages/shipping/src/server/effect-handlers.ts:19-25,88-125,159,240` |
| skill-library: Unreadable agent skill folders | ADDED | Pass | `packages/skills/src/adapters/agent-skill-scanner.ts:14-24,76-97` |
| skill-library: Project-dir preconditions | MODIFIED | Pass | `packages/skills/src/server/prepare-session.ts:29`, `reuse.ts:85`; `adapters/skill-links.ts:7,38-42,50,73`. `invalid-request`, `exclude-failed` and `link-failed` still hold |
| verify-runner: Lost Verify output is logged | ADDED | Pass | `packages/repo-git/src/verify/output-pump.ts:30,48-51`; `throttle.ts:26`; `execute.ts:92-93` |
| verify-runner: Dependency links in the base worktree | MODIFIED | Pass | `packages/repo-git/src/verify/dependency-links.ts:14-22`; `execute.ts:45-50`. Linking when present and absent still holds; removal of the worktree is untouched |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 56 of 56, ten of them asserted only in part
- [x] The project test command was run fresh in this step

**Test command**: `task check` (lint, unit, Rust and Go tests, web build)
**Result**: exit 0 on `9a579d6c`, first run: 12237 unit tests pass, 4 skipped (opt-in smoke tests with real agents), 0 fail; Rust 268 pass, 3 ignored, 0 fail. The Go test came from the cache; the change touches no Go file. `task build:web --force` afterwards: exit 0.

The verifier also ran the 34 test files that belong to the change one at a time: 779 pass, 0 fail.

**`task test:os`**: exit 0, 35 pass, 2 skipped (other platform).

**`task e2e:technical:replay`** on `9a579d6c`:

| Run | Exit | Result | Load average at the end |
|---|---|---|---|
| 1 | 201 | No test ran: the dev server was not up within 60 s | not noted |
| 2 | 201 | 252 of 255. `binary.check.ts` twice: the binary did not print its address within 15 s. `timelines-request-count.check.ts` once: the browser connection closed | 103 |
| 3 | 201 | 254 of 255. `settings-request-count.check.ts`, `An edit refreshes in the same request`: a wait for a request timed out | 21, falling from 91 |
| 4 | 0 | 255 of 255 | 12 |

The three files that failed then passed three times in a row by themselves (11 of 11 each). No test failed in two runs, the runner reported "near capacity (CPU 100%)" in runs 2 and 3, and run 4 without that warning passed. The change edits none of these checks, no recording and nothing in the settings feature. The binary of this change printed its address after about 1.7 s on a first start (4 of 4). An overloaded machine is the likely cause; it was not proven.

| Scenario | Test | THEN parts asserted |
|---|---|---|
| Server cannot be stopped | `tests/web/daemon/daemon.test.ts:355` | all |
| Instance file cannot be read | `tests/web/daemon/daemon.test.ts:381` | all |
| Takeover lock cannot be read | `tests/web/daemon/daemon.test.ts:407`; `tests/web/daemon/instance.test.ts:195` | all |
| Instance file cannot be read at shutdown | `tests/web/daemon/daemon.test.ts:395` | all |
| Failing decider is logged | `tests/web/composition/units-adapters.test.ts:1053` | all |
| Refused decision is logged | `tests/web/composition/units-adapters.test.ts:1071` | all |
| Every decider failed | `tests/web/composition/units-adapters.test.ts:1088` | all |
| No decider is enabled | `tests/web/composition/units-adapters.test.ts:1097` | all |
| Failed build closes what was opened | `tests/web/composition/compose.test.ts:786` | store closed. **Not asserted: that the rejection is the original error** (bare `toThrow()`, older test) |
| Failed clean-up is reported | `tests/web/composition/compose.test.ts:796` | all |
| Request service resolves in a remote function | `tests/web/composition/request.test.ts:95` | all |
| Request scope disposed after the response | `tests/web/composition/request.test.ts:105,119` | all |
| Scopes are not shared between requests | `tests/web/composition/request.test.ts:208` | all |
| Failed disposal after a handler error | `tests/web/composition/request.test.ts:133` | all |
| Process already gone | `packages/mcp-library/tests/adapters/sdk-probe-stdio.test.ts:6` | all |
| Kill refused | `packages/mcp-library/tests/adapters/sdk-probe-stdio.test.ts:14` | warning. **Not asserted: the check's outcome is unchanged** |
| Capture fails | `tests/web/composition/request.test.ts:413` | all |
| Logger fails while an error is reported | `tests/web/composition/request.test.ts:448` | all |
| Logs go to both sinks | `packages/telemetry/tests/logger.test.ts:35` | all (file entry by line count only) |
| Log forwarding off | `packages/telemetry/tests/logger.test.ts:51` | all |
| Forwarding failure is swallowed | `packages/telemetry/tests/logger.test.ts:63` | all |
| Forwarding fails again after it recovered | `packages/telemetry/tests/logger.test.ts:78` | all |
| Redirect to reply | `packages/orchestrator/tests/server/redirect.test.ts:315` | routing, mark, attempt 3. **Not asserted: the request id `chat:p1:msg-10:3`** |
| Thread message redirected to reply | `packages/orchestrator/tests/server/redirect.test.ts:331` | routing, reason, attempt. **Not asserted: "as a top-level message"** |
| Replayed answer redirect | `packages/orchestrator/tests/server/redirect.test.ts:349` | all |
| Stop between the redirect and the mark | `packages/orchestrator/tests/server/redirect.test.ts:360` | all |
| Answer redirect after a restart | `packages/orchestrator/tests/server/redirect.test.ts:430` | all |
| Answer completed twice at once | `packages/orchestrator/tests/server/redirect.test.ts:385` | all (the returned record is checked by redirect count only) |
| Answer overtaken by a later redirect | `packages/orchestrator/tests/server/redirect.test.ts:411` | all |
| Throwing progress consumer | `packages/repo-git/tests/git-cli.clone.test.ts:132` | all |
| Failed progress event | `packages/repo-git/tests/workspace/clone-events.test.ts:78` | warning, next event published. **Not asserted: the clone succeeds** (emitter only) |
| Cancelled clone cannot be removed | `packages/repo-git/tests/git-cli.clone.test.ts:273`; `packages/repo-git/tests/workspace/repo-workspace.test.ts:831` | all, but split: the `cancelled` event outcome is asserted only where removal does not fail |
| Input read fails | `packages/session-pool/tests/server/effort-batch.test.ts:406` | all |
| Agent refuses the close | `packages/session-pool/tests/acp/adapter.test.ts:876` | all |
| Agent does not answer the close | `packages/session-pool/tests/acp/adapter.test.ts:877` | all |
| State folder that cannot be checked | `packages/session-pool/tests/acp/adapter.test.ts:824`; `packages/session-pool/tests/sandbox/existing-paths.test.ts:~82` | all (the launch uses a stubbed `wrap`) |
| PATH folder that cannot be checked | `packages/session-pool/tests/sandbox/host-paths.test.ts:172` | folder left out, warning. "Session starts" only as `hostPaths` resolving |
| Git configuration cannot be listed | `packages/session-pool/tests/sandbox/host-paths.test.ts:149` | same limit |
| Git file that cannot be checked | `packages/session-pool/tests/sandbox/host-paths.test.ts:181` | same limit |
| Unexpected error in the check | `packages/session-pool/tests/sandbox/check.test.ts:175` | all |
| Probe folder stays behind | `packages/session-pool/tests/sandbox/check.test.ts:130` | all |
| Process end cannot be observed | `packages/session-pool/tests/acp/adapter.test.ts:839` | all |
| Two issues fail | `packages/shipping/tests/server/effect-handlers.test.ts:257` | all |
| One issue fails | `packages/shipping/tests/server/effect-handlers.test.ts:302` | all |
| One unreadable folder | `packages/skills/tests/adapters/agent-skill-scanner.test.ts:81` | names and one warning. **Not asserted: `tdd` is delivered with `skill-collision`** |
| One unreadable skill | `packages/skills/tests/adapters/agent-skill-scanner.test.ts:95` | all (uses the worktree folder, not `~/.agents/skills`) |
| Missing worktree is refused | `packages/skills/tests/server/prepare-session.test.ts:257` | all |
| Exclude failure writes no link | `packages/skills/tests/server/deliver.test.ts:143` | `exclude-failed`, no link. **Not asserted: no delivery record is stored** |
| Symlinked parent is not followed | `packages/skills/tests/server/deliver.test.ts:153` | all (warning on the returned value) |
| Worktree that cannot be checked | `packages/skills/tests/server/deliver.test.ts:201` | all |
| Place that cannot be checked | `packages/skills/tests/server/deliver.test.ts:176` | all (warning on the returned value) |
| Output stream breaks | `packages/repo-git/tests/verify/output-pump.test.ts:21` | tail, warning without output. **Not asserted: the outcome is `green`** |
| Throwing output listener | `packages/repo-git/tests/verify/output-pump.test.ts:33` | one warning. **Not asserted: the outcome does not change** |
| Failed output event | `packages/repo-git/tests/verify/runner.test.ts:278` | all |
| Dependencies are linked, not moved | `packages/repo-git/tests/verify/runner.test.ts:332`; `packages/repo-git/tests/verify-runner.e2e.test.ts:157` | linked and file still there. **Not asserted: `green`** (`:332` checks only the linker call; the e2e command ends `red` on purpose) |
| Dependency folder that cannot be checked | `packages/repo-git/tests/verify/runner.test.ts:345`; `packages/repo-git/tests/verify/dependency-links.test.ts:51` | all |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code: D1 to D12
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Contract | Declaration | Result |
|---|---|---|
| `AdvisorDeps` | `unit-advisor.ts:10-16` | matches |
| `closeAfterFailure`, `CloseStep` | `close-after-failure.ts:2,18` | matches, except "never rejects" (see the warnings) |
| `InstanceDeps.report` | `instance.ts:26` | matches |
| `releaseTakeoverLock` | `instance.ts:127-131` | matches |
| `isMissing`, `realPathIfAny`, `unlessMissing` | `missing-path.ts:8,17,11` | matches with the deviation |
| `createAgentSandbox` | `sandbox.ts:52-54` | matches |
| `CheckTarget`, `failedUnexpectedly` | `check.ts:35,71` | matches with the deviation; `NOT_STARTED` is no longer exported |
| `profileFiles` | `profile-files.ts:23` | matches |
| `hostPaths` | `host-paths.ts:225` | matches |
| `spawnConfined` deps | `confined-spawn.ts:16` | matches |
| `sandboxOf`, `bindSessions` | `wire-sessions.ts:170-175,201,205` | matches with the deviation |
| `GitCliOptions` | `git-cli.ts:41,59` | matches |
| `BunVerifyOptions` | `bun-verify.ts:20,120` | matches |
| `CloneReporter` | `clone-reporter.ts:18` | matches |
| `OutputPump` | `output-pump.ts:15` (fourth argument) | matches |
| `OutputThrottleOptions.onError` | `throttle.ts:7` | matches |
| `createProgressThrottle` options | `clone-events.ts:33-37` | matches |
| `errorName` | `repo-git/src/error-name.ts:2` | matches |
| `isMissing` (repo-git, skills), `whenMissing` | `fs-errors.ts:9`; `fs-util.ts:23,6` | matches with the deviation |
| `isAbsent` | `repo-git/git-cli/paths.ts:23` | matches the rename |
| `holdsMergedWork` | `merged-work.ts:169-172` (third argument) | matches |
| `pathExists` | gone | matches |
| `fsAgentSkillScanner` | `agent-skill-scanner.ts:76-80` | matches |
| `sdkMcpProbe` | `sdk-probe.ts:130-132` | matches |
| `killProcess`, `openStdio` | `sdk-probe-stdio.ts:18,28` | matches with the deviation |
| `lint/exceptions.json` | four entries | matches |
| `StepFailed` | `effect-handlers.ts:19-25`, not exported | matches |

**Outcome tables**: every site of design.md and of the approved list in brainstorm.md still has its outcome. A scan of 1952 production files found no silent handler outside the tables, apart from the two under "Drift warnings".

**Rules**: `lint/exceptions.json` has exactly four `no-empty` entries, for the files of D10. The change adds four lint directives in production code, all of them for these entries, and no plain comment. No log entry it adds holds an error message or an absolute path.

**Drift warnings** (non-blocking):

- `closeAfterFailure`: its JSDoc says "never rejects", but an error value that cannot become a string would make it reject. No code creates such a value; recorded in apply.md.
- `packages/inputs/src/server/input-delivery.ts:66`: `p.then(release, release)` drops a rejection and is in no outcome table. It rejects only when the logger itself throws.
- `packages/forge/src/adapters/tea-config.ts:21` and `:40`: a tea configuration that cannot be read or parsed gives no logins, and nothing says why. The general "Kept" row of design.md does not fit it well. The living spec `forge-accounts` asks for the result, not for silence.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` printed nothing after the test runs and before this file was written)

**Commit range**: `cab22b49..9a579d6c`. The last code commit is `99036e8e`.

`main` has two commits this branch does not contain, #424 (`475b4c2d`) and #426 (`6be12917`). A trial merge has no conflict and no file changed on both sides. The merged result was not tested.

---

## Issues

**CRITICAL**: none

**WARNING**

1. Ten scenarios are asserted only in part. Five are new in this change: *Kill refused* (the outcome of the check), *Failed progress event* (the clone succeeds), *One unreadable folder* (`tdd` is delivered with a collision warning), *Output stream breaks* (the outcome is `green`), *Throwing output listener* (the outcome does not change). Five are older: *Failed build closes what was opened*, *Redirect to reply*, *Thread message redirected to reply*, *Exclude failure writes no link*, *Dependencies are linked, not moved*. Reading the code showed no wrong behaviour. Recommendation: add the missing assertions of the new five before the merge; add the older five to #322, which collects such gaps.
2. Four technical checks failed once each on a busy machine (class: time or shared resource). Recommendation: an issue for `binary.check.ts` (15 s start limit), `timelines-request-count.check.ts` and `settings-request-count.check.ts`, because AGENTS.md asks for a guard and not for a rerun.
3. The branch is two commits behind `main`. Recommendation: merge `main` and run `task check` before the branch is integrated.

**SUGGESTION**

1. Name `input-delivery.ts:66` and `tea-config.ts` in the outcome tables. Whether an unreadable tea configuration should be logged is a question for an issue.

---

## Overall Decision

- [ ] PASS
- [x] PASS_WITH_WARNINGS: proceed, noting the three warnings above
- [ ] FAIL

**Next step**: run `/opsx-continue` in this worktree to create the finalize artifact.
