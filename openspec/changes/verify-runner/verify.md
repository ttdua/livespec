# Verification Report

**Change**: `verify-runner`
**Verified at**: `2026-12-08 23:35`
**Iteration**: `1`
**Verifier**: parent session (pi) with independent evidence from `superspec.verifier` (agent b5f96d8f), both run in the worktree `/Users/naicoi/Projects/oss/livespec.verify-runner`

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate verify-runner --strict   (cwd: worktree, exit 0)
Change 'verify-runner' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

`grep -c "- [x]"` gives 24 and `grep -c "- [ ]"` gives 0 in `openspec/changes/verify-runner/tasks.md`. `openspec instructions apply` reports progress `{"total":24,"complete":24,"remaining":0}`.

| Open task | Reason | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: none in this change
- [x] RENAMED: none in this change

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| domain-contracts › Domain event catalog | MODIFIED | Pass | `packages/contracts/src/events/catalog.ts:45,50,55` (`verify.started`, `verify.output`, `verify.finished`), `:126-127` (keys) |
| domain-contracts › Verify output tail | MODIFIED | Pass | `packages/contracts/src/ports/verify/port.ts` (`onOutput`), `ports/verify/fake.ts` (guarded emit); `bun-verify.ts` + `output-buffer.ts` (redacted progress) |
| repo-workspace › Temporary verify worktree | ADDED | Pass | `packages/repo-git/src/workspace/repo-workspace.ts:59-66`, `worktree-lifecycle.ts:126,132,147` |
| repo-workspace › Temporary verify worktree operations | ADDED | Pass | `worktree-lifecycle.ts` (`op.run` spans `repo.resolve-commit` / `repo.open-verify-base` / `repo.remove-verify-base`), `names.ts:11` + `integration.ts:53` (`push-refused`) |
| repo-workspace › Temporary verify worktree id | ADDED | Pass | `names.ts:10` (regex), `worktree-lifecycle.ts:136` (`invalid-name` before git) |
| verify-runner › Bun Verify adapter | ADDED | Pass | `packages/repo-git/src/verify/bun-verify.ts` (sh `exec 2>&1`, outcome mapping, `:113` `killGraceMs`) |
| verify-runner › Verify child environment | ADDED | Pass | `bun-verify.ts:25` `inheritedEnv()`; `git-cli/runner.ts:19-22` |
| verify-runner › Verify process termination | ADDED | Pass | `bun-verify.ts:44` `process.kill(-pid, …)`; `Supervision` abandon after grace |
| verify-runner › Verify runner package surface | ADDED | Pass | `packages/repo-git/src/index.ts:6-19`; `verify/runner.ts` |
| verify-runner › Verify run targets | ADDED | Pass | `verify/targets.ts` (`targetDirectory`, `unitOf`) |
| verify-runner › Verify request validation | ADDED | Pass | `targets.ts:27-54` (incl. owner/repo via `isOwnerOrRepo`, base revision rules) |
| verify-runner › Verify outcomes are recorded | ADDED | Pass | `verify/finish.ts` (`finishRun`), `run-repository.ts` |
| verify-runner › Verify run in a worktree | ADDED | Pass | `start.ts:112-119` (busy with `runId`), `:158-170` (per-project serial queue) |
| verify-runner › Verify run on Base | ADDED | Pass | `start.ts:100-126` (`resolveBase`); `execute.ts` (`prepareBase`, `cleanupBase` in `finally`) |
| verify-runner › Base run setup failures | ADDED | Pass | `start.ts` (`startUnresolvedBase`); `execute.ts:~44` abort re-check |
| verify-runner › Dependency links in the base worktree | ADDED | Pass | `verify/dependency-links.ts`; `execute.ts:46` |
| verify-runner › Base runs are memoised | ADDED | Pass | `start.ts:113` `findMemo` with redacted command; `run-repository.ts` |
| verify-runner › Verify cancellation | ADDED | Pass | `runner.ts:44-54` |
| verify-runner › Verify start and finish events | ADDED | Pass | `start.ts:61-95` `insertStarted`; `finish.ts` (one `transact` with `verify.finished`) |
| verify-runner › Throttled Verify output events | ADDED | Pass | `verify/throttle.ts`; flush and close before finish in `execute.ts` |
| verify-runner › Verify result as a signal Input | ADDED | Pass | `verify/signal.ts:4-20` (`idempotencyKey` `verify:<id>`, class `signal`) |
| verify-runner › Known tokens are redacted | ADDED | Pass | `verify/context.ts:44-49` (`secretsOf`, `redactAll`) |
| verify-runner › Runs of a change in one read | ADDED | Pass | `run-repository.ts` `listByChange` (one query) |
| verify-runner › Recovery of interrupted runs | ADDED | Pass | `runner.ts:10-30,79-85` (per-row try/catch) |
| verify-runner › Verify runner observability | ADDED | Pass | `execute.ts:135` (`verify.run` span), `finish.ts:70-71` (info vs warn) |
| verify-runner › Verify runner shutdown | ADDED | Pass with warning | `runner.ts:55-72`, `start.ts:165`, `apps/web/src/lib/server/composition/wire.ts:318`. Known race: see WARNING 1 |
| verify-runner › Verify composition binding | ADDED | Pass | `compose.ts:30,60,109,136-150`; `wire.ts:300-320`; `tokens.ts:93-94` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `bun run test` (= `bun test`), cwd worktree root

**Result**: final fresh serial run **exit 0, 2580 pass, 0 fail** (314 files, 54.43 s), log `/tmp/vr-verify-test2.log`.

Two earlier runs in this step failed only because they ran at the same time (my run and the verifier's run in parallel). Both spawn `vite build` on `apps/web`:
- **My run:** exit 1, 2578 pass / 2 fail, in `tests/web/telemetry/bundle.test.ts:90,100`. The client output directory was empty mid-rebuild.
- **The verifier's run:** exit 1, 2579 pass / 1 fail, in `tests/web/telemetry/remote-error.test.ts`: "Found another Vite build process".

Then I checked again:
- `bun test tests/web/telemetry/bundle.test.ts` alone passed twice (2/2).
- The serial full run above passed.
- `bun test packages/repo-git/test/verify-runner.e2e.test.ts packages/repo-git/test/bun-verify.contract.test.ts` passed: exit 0, 23 pass.

| Scenario | Test |
|---|---|
| Catalog is closed and complete; Payloads carry their subjects; Handlers switch exhaustively; Workflow outcome events | `packages/contracts/src/events/catalog.test.ts:109,140,162,168` |
| Exit zero is green … Output is truncated to its tail; Progress tail is redacted; Throwing progress callback is ignored | `describeVerifyContract` (`packages/contracts/src/testing/verify.ts`), run in `ports/verify/fake.test.ts` and `packages/repo-git/test/bun-verify.contract.test.ts` |
| Base revision resolves to a sha; Unknown revision; Temporary worktree at the base; Removal is forced and repeatable; Verify branches are never pushed; Invalid temporary worktree id | `packages/repo-git/src/workspace/repo-workspace.test.ts:396,408,446,457` + "RepoWorkspace verify base" describe; real git: `test/git-cli.test.ts` "verify worktree on a real clone" |
| Adapter passes the contract suite; Parent environment stays out; Descendants are stopped on timeout | `packages/repo-git/test/bun-verify.contract.test.ts:38,55` |
| Start returns before the command ends; Invalid requests are refused; Red, green and cannot-run are distinguished; Wait returns the stored run; Unit run uses the unit worktree; Second run in a busy directory is refused; Concurrent starts | `packages/repo-git/src/verify/runner.test.ts:89,101,125,142,153,161,173` (+ `targets.test.ts`, e2e) |
| Started then finished; A run publishes started, output and finished in order; Pending output is flushed before finish; Cancelled run cannot run | `runner.test.ts:223,243,257,271` (+ `throttle.test.ts`) |
| Red-on-base run does not touch the change worktree; Unresolvable base cannot run; Cancel during base setup; Dependencies are linked, not moved; Same base and command are run once; Cannot-run is retried; New base commit is run again; In-flight base run is not started twice | `runner.test.ts:288,303,316,324,349,363,372,382`; real stack: `test/verify-runner.e2e.test.ts` |
| Finished run reaches its session; Failed enqueue keeps the run | `runner.test.ts:425,448`; real `InputQueue`: `tests/web/composition/wire.test.ts` "finished run queues a real signal Input" |
| Known tokens never stored; List covers every run of the change; Running rows are closed at start; Cannot-run is logged as a warning | `runner.test.ts:460,191,630,675`; e2e "known token never stored" |
| Stop cancels in-flight runs; Scope disposal stops the runner | `runner.test.ts:690`; `tests/web/composition/wire.test.ts:583` |
| Runner resolves from the app container; Interrupted runs are recovered at start | `tests/web/composition/wire.test.ts:577`; `compose.test.ts:436` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code (checked D2, D5, D7–D13b, D16 against the cited files; D1 layout matches `packages/repo-git/src/verify/`)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

Per entry:
- **Matched, `packages/contracts`:**
  - `EventPayloads["verify.started"]`, `EventPayloads["verify.output"]`: `catalog.ts`.
  - `VerifyRequest.onOutput`: `port.ts`.
- **Matched, `packages/repo-git`:**
  - `inheritedEnv`: `git-cli/runner.ts:22`.
  - `BunVerify` (`killGraceMs`): `bun-verify.ts:19,113`.
  - `RepoWorkspace.resolveCommit`, `openVerifyBase` and `removeVerifyBase`: `repo-workspace.ts:59-66`.
  - `verifyBasePath`, `verifyBaseBranch` and `isVerifyId`: `names.ts:10-11`.
  - `VerifyTarget`, `VerifyRunRequest`, `VerifyRun`, `VerifyRunnerErrorCode` (incl. `stopped`), `VerifyRunner` (incl. `stop`) and `VerifyRunnerDeps` (`db: Kysely<VerifyDb>`, `stopTimeoutMs?`): `verify/types.ts:24-100`.
  - `SignalSink` and `SignalInput` (`idempotencyKey`): `signal.ts:4-17`.
  - `DependencyLinker`, `fsDependencyLinker` and `RecordingDependencyLinker`: `index.ts:17`, `testing.ts:13`.
  - `verifyMigrations` and `VerifyTables`: module `verify`, migration `202612110100_verify_create_runs`, table `verify_runs`, columns and both indexes per D12, in `verify/migrations.ts:5-36`.
- **Matched, `apps/web`:** `VerifyToken` and `VerifyRunnerToken` in `tokens.ts:93-94`.
- **Matched, apply.md deviations:**
  - `VerifyDb` alias: `types.ts:97`.
  - `stop()` and `stopped`: `runner.ts:55`, `start.ts:15,165`.
  - `stopTimeoutMs`: `context.ts:14`, `runner.ts:61`.
  - `knownSecretsOf`: `compose.ts:60`.
  - Required `AppAdapters.verify`, `linker` and `knownSecrets`: `wire.ts:132,135`.
- **Not verified:** none.

**Drift warnings** (non-blocking):
- D13b says `stop()` leaves no run behind. The code drains only runs already registered in `inflight`, so a start mid-flight can still launch after `stop()` returns. See WARNING 1.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` printed nothing before this receipt)

**Commit range**: `95a5d12..562b198`. That is 15 commits: implementation `95a5d12..ea87986`, then the apply receipt `2c31021` and its range pin `562b198`. This receipt is the next commit.

---

## Issues

**CRITICAL**: none.

**WARNING**
1. **Shutdown race against "Verify runner shutdown".** This was parked during apply, and the verifier confirmed it in code.
   - **Where:** `packages/repo-git/src/verify/runner.ts:59-70` and `start.ts:101-125`.
   - **Race:** a `start` that has passed the `stopped` check (`start.ts:165`) is still awaiting `resolveCommit`, `findMemo` or `insertStarted`. If `stop()` runs then and finds `inflight` empty, it returns.
   - **Effect:** the run launches afterwards and is never aborted. Its process runs to its own timeout, and its row stays `running` until the next start's `recover()`.
   - **Fix:** before `launch`, re-check `ctx.stopped` inside `startValid` and finish the inserted row as `cannot-run`/`cancelled`. Alternatively, have `stop()` await each project's start queue going idle before draining. Add a runner test that calls `stop()` while a gated `resolveCommit` is pending, then releases it, and asserts no port call and a `cancelled` row.
2. **Test suite is not safe to run concurrently in one checkout.**
   - `tests/web/telemetry/bundle.test.ts`, `remote-error.test.ts` and `tests/web/executable.test.ts` each run `vite build` into `apps/web/build` and `.svelte-kit/output`. Two `bun test` runs in the same worktree collide.
   - This issue predates this change and only showed up during verification.
   - **Fix:** run verification serially. Optionally, follow up by building into a per-test temp output directory.

**SUGGESTION**
1. The final review accepted six groups of minor items for later; see the SDD ledger summary given at the end of apply. Cheapest worthwhile follow-ups:
   - export `VerifyDb` from `packages/repo-git/src/index.ts`;
   - move `verify/harness.ts` and `verify/test-support.ts` out of `src/`;
   - de-duplicate the `isVerifyId` guard in `worktree-lifecycle.ts`.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting the following.
  - All six checks pass, and the fresh serial test run is green: 2580/2580.
  - WARNING 1 is a narrow shutdown race against one scenario-level guarantee. It loses no data and never misreports red or green.
  - WARNING 2 is a pre-existing limitation of the test harness.
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in the worktree to create the finalize artifact, then `/opsx-archive`. To fix WARNING 1 first, run `/opsx-apply` for a fix iteration (iteration 2), then `/opsx-verify`.

> **Convergence loop reminder**:
> - PASS / PASS_WITH_WARNINGS: `/opsx-continue` advances to the finalize artifact.
> - FAIL, code-fixable: load `systematic-debugging`, re-run `/opsx-apply`, then verify again.
> - FAIL, artifact-level: fix the artifact, then re-run `/opsx-apply`.
> - Stop after 5 iterations and report to the user.
