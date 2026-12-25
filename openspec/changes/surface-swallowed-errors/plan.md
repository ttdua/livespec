# Surface Swallowed Errors Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Every place in production code that swallows an error handles it, logs it, tolerates only the expected code, or stays silent with the owner's approval.

**Architecture:** Adapters that can lose an error take a required `Logger`. Checks for a file tolerate only `ENOENT` and `ENOTDIR`. Clean-up after a failure runs through one helper that reports each failed step on stderr. The approved silent sites lose their comments.

**Tech Stack:** TypeScript, Bun (`bun test`), SvelteKit 3, go-task.

## Global Constraints

- Logs hold ids, a code and an error name; never an error message, a path, a secret or command output. Lines on stderr may hold the error message.
- New production code has no comments except JSDoc that states the contract for callers. The only directives are the four of design D10.
- Do not touch the sites that `design.md` leaves to #282.
- No new dependency, no migration. Tests live in `packages/<name>/tests/` and `tests/web/`, never in `src/`. No retries or raised timeouts.
- Tests that rely on file modes use `test.skipIf(process.getuid?.() === 0)` and restore the mode in `finally`.
- `isMissing` means code `ENOENT` or `ENOTDIR`. Each package builds it on its own code helper.
- Run `bun install --frozen-lockfile` first when `node_modules` is missing. Commits are English conventional commits; never bypass the hooks.

## Review Focus

- A user has a `PATH` entry they may not enter: read-only sessions still start (Task 6, step 3).
- `core.excludesfile` points into a closed folder: read-only sessions still start (Task 6, step 3).
- A telemetry server is down for hours: the local log gets one line, not one per entry (Task 3, step 1).
- Clean-up fails after a failed start: the user still sees the first error (Task 4, steps 1 and 3).
- A fresh install without enabled deciders: no warning per unit (Task 2, step 1).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `AdvisorDeps` (`apps/web/.../composition/unit-advisor.ts`) | modified | gains `readonly logger: Pick<Logger, "warn">` | no |
| `closeAfterFailure` (`apps/web/.../composition/close-after-failure.ts`) | new | `(report: (message: string) => void, steps: readonly CloseStep[]) => Promise<void>`; `CloseStep = { readonly name: string; run(): unknown }`; runs the steps in order, never rejects, prints `livespec: clean-up failed: <name>: <error message>` | no |
| `InstanceDeps` (`apps/web/.../daemon/instance.ts`) | modified | gains `report: (message: string) => void` | no |
| `releaseTakeoverLock` (same file) | modified | `(lock: string, owner: string, report: (message: string) => void) => Promise<void>`; never rejects | no |
| `isMissing`, `realPathIfAny` (`packages/session-pool/src/missing-path.ts`) | new; `realPathIfAny` moves from `scratch/paths.ts` | `(error: unknown) => boolean`; `(path: string) => Promise<string \| undefined>`. Deviation: also exports `unlessMissing: (error: unknown) => undefined`, shared by `realpath`, `lstat` and `stat` | no |
| `createAgentSandbox` options | modified | gains `logger: Logger` | yes |
| `CheckTarget` (`sandbox/check.ts`), `profileFiles`, `hostPaths` options | modified | gain `logger: Logger`; `profileFiles(dataDir: string, logger: Logger)`. Deviation: `check.ts` exports `failedUnexpectedly(logger, error): SandboxCheck` instead of `NOT_STARTED`, so both callers log the same entry | no |
| `spawnConfined` deps | modified | `Pick<AcpAgentSessionsDeps, "sandbox" \| "spawner" \| "logger">` | no |
| `sandboxOf` (`wire-sessions.ts`) | modified | `(dataDir, env, home, logger: Logger)`. Deviation: `bindSessions` also takes `logger` from `AppAdapters`, which it passes on | no |
| `GitCliOptions` | modified | gains `readonly logger: Logger`; the constructor argument is required | yes |
| `BunVerifyOptions` | modified | gains `readonly logger: Logger`; the constructor argument is required | yes |
| `CloneReporter` | modified | `constructor(onProgress: (p: CloneProgress) => void, logger: Logger)` | no |
| `OutputPump` | modified | fourth constructor argument `logger: Logger` | no |
| `OutputThrottleOptions`, options of `createProgressThrottle` | modified | gain `readonly onError: (error: unknown) => void` | no |
| `errorName` (`packages/repo-git/src/error-name.ts`) | new | `(error: unknown) => string` | no |
| `isMissing` (`packages/repo-git/src/git-cli/fs-errors.ts`, `packages/skills/src/adapters/fs-util.ts`) | new | `(error: unknown) => boolean`. Deviation: `fs-util.ts` also exports `whenMissing: <T>(fallback: T) => (error: unknown) => T`, shared by four callers | no |
| `isAbsent` (`packages/repo-git/src/git-cli/paths.ts`) | renamed | Deviation: `isMissing(path)` of #414, renamed because `isMissing(error)` exists; same behaviour | no |
| `holdsMergedWork` (`packages/repo-git/src/git-cli/merged-work.ts`) | modified | Deviation: third argument `logger: Logger`, for the folder that stays behind | no |
| `pathExists` (`packages/repo-git/src/git-cli/paths.ts`) | removed | — | no |
| `fsAgentSkillScanner` options | modified | gains `logger: Logger` | yes |
| `sdkMcpProbe` | modified | `(options: { readonly logger: Logger; readonly timers?: Timers }) => McpProbe` | yes |
| `killProcess` (`packages/mcp-library/src/adapters/sdk-probe-stdio.ts`) | new | `(pid: number, server: string, logger: Logger) => void`. Deviation: `openStdio(spec, logger)` takes the logger too | no |
| `lint/exceptions.json` | modified | four entries of design D10: `{ file, rules: ["no-empty"], code: "} catch {}", reason, approvedBy }` | no |

| `StepFailed` (`packages/shipping/src/server/effect-handlers.ts`) | new | `class StepFailed extends Error { constructor(readonly operation: string, readonly code: string) }`; message `<operation> failed: <code>`, as today; not exported | no |

`public` means exported from a package entry point; no remote function, command line or stored format changes.

---

## Task 1: Only the marking call submits — implements 1

**Covers:** 1.1
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/orchestrator/src/server/redirect.ts`
- Test: `packages/orchestrator/tests/server/redirect.test.ts`

- [ ] **Step 1: Write the failing tests** in the block `redirectMessage to an answer`:
  - `Answer completed twice at once`: a message has a stored `reply` redirect and no mark (as in `Stop between the redirect and the mark`). A `chat` wrapper holds both `markHandedBack` calls until both arrived. Both results are ok with one redirect; exactly one submission has attempt 3.
  - `Answer overtaken by a later redirect`: the wrapper's `markHandedBack` first calls `s.routing.redirect(P1, id, { decision: "reply" })` and marks attempt 4 through `s.chat`, then passes the original call on. The result has two redirects; no submission has attempt 3.
- [ ] **Step 2: Run** `bun test packages/orchestrator/tests/server/redirect.test.ts`. Expected: both new tests fail.
- [ ] **Step 3: Implement** in `answer`: keep the result of `markHandedBack`; when it is false, return `deps.routing.get(message.projectId, message.id)` without submitting. Remove the comment above the call.
- [ ] **Step 4: Run** `bun test packages/orchestrator`. Expected: PASS.
- [ ] **Step 5: Commit:** `fix(orchestrator): submit an answer redirect only from the call that marks it (#281)`.

---

## Task 2: A failing decider is logged — implements 2

**Covers:** 2.1
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `apps/web/src/lib/server/composition/unit-advisor.ts`
- Modify: `apps/web/src/lib/server/composition/wire-units.ts`
- Test: `tests/web/composition/units-adapters.test.ts`

- [ ] **Step 1: Write the failing tests** in `BuildModeAdvisor`, with a recording logger in `deps`. Every warning has the message `build mode decider failed, using the rules`:

| Test | Decider list | Expected fields besides `projectId`, `changeId`, `unitId` |
|---|---|---|
| `Failing decider is logged` | throws `new Error("s3cret")` | `code: "threw"`, `error: "Error"`; the entry does not contain `s3cret` |
| `Refused decision is logged` | `err(domainError("store-failed", "x"))` | `code: "store-failed"` |
| `Refused project is logged` | not asked; `projects.get` refuses with `project-not-found` | `code: "project-not-found"` |
| `Every decider failed` | ok, `source: "rules"`, `failedEntries: ["e1", "e2"]` | `code: "no-answer"`, `failedEntries: ["e1", "e2"]` |
| `No decider is enabled` | ok, `source: "rules"`, `failedEntries: []` | no warning |

  Each test also expects `source: "rules"` in the answer.
- [ ] **Step 2: Run** `bun test tests/web/composition/units-adapters.test.ts`. Expected: the new tests fail.
- [ ] **Step 3: Implement.** `askDeciders` returns the advice or the reason of the fallback. `decide` logs in one place. `wire-units.ts` passes `r.resolve(LoggerToken)`. Use `errorName` of `@livespec/session-pool`, as `wire-effects.ts` does.
- [ ] **Step 4: Run** the same test file and `bun test tests/web/composition/units.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit:** `fix(web): log a failing build mode decider (#281)`.

---

## Task 3: Reporting channels — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/telemetry/src/logger.ts`
- Modify: `packages/telemetry/src/client.ts`
- Modify: `packages/logging/src/file-logger.ts`
- Modify: `packages/store/src/commit-listeners.ts`
- Modify: `apps/web/src/lib/server/composition/request.ts`
- Modify: `lint/exceptions.json`
- Test: `packages/telemetry/tests/logger.test.ts`
- Test: `packages/telemetry/tests/client.test.ts`
- Test: `tests/web/composition/request.test.ts`
- Test: `tests/web/mcp-route.test.ts` (only if its app does not bind `LoggerToken`)

- [ ] **Step 1: Write the failing forwarding tests** in `logger.test.ts`:
  - `Forwarding failure is swallowed`: `sentry.log.info` throws; three `info` calls, one through a child logger. The file holds the three entries and one `warn` entry `telemetry log forwarding failed` with `error: "Error"`.
  - `Forwarding fails again after it recovered`: throw, work, throw. The file holds two such warnings.
- [ ] **Step 2: Implement** in `createForwardingLogger`: one flag shared by the logger and its children says whether forwarding is failing. The warning goes to `file`. Run `bun test packages/telemetry/tests/logger.test.ts`. Expected: PASS.
- [ ] **Step 3: Write the failing request tests** in `request.test.ts`; bind `LoggerToken` in `appRegistry`:
  - `Failed disposal after a handler error`: extend `keeps the handler error when disposal also fails`. One warning `request scope not disposed` with `route: "/"` and `error: "AggregateError"`; no entry contains `dispose failed`.
  - `Capture fails`: `captureError` throws. The `unexpected server error` entry is the same as without the failure, plus one warning `server error not captured` with the route and the error name.
  - `Logger fails while an error is reported`: every logger method throws, for a failure of kind `unknown` and one of kind `validation`. `reportServerError` returns.
- [ ] **Step 4: Implement** in `request.ts`:
  - `createHandle` resolves the logger from the app scope before it creates the request scope.
  - `bestEffort(step: () => void): void` runs a step and drops its error. The validation log, the capture with its warning and the error log each run through it, so it holds the only empty `catch` of the file. Everything that can throw runs inside a step, also `scope.resolve` and building the message, so `reportServerError` still never throws. Add the case `error: Object.create(null)` to the test `Logger fails while an error is reported`.
- [ ] **Step 5: Apply design D10.** In the four files the block becomes the following, with the matching entry in `lint/exceptions.json`. Copy file and reason from `design.md`; `approvedBy` is `ttdua`, given with the approval of `design.md` at the final gate.

```ts
      // oxlint-disable-next-line eslint/no-empty
    } catch {}
```

  Add the test `a failing SDK does not throw to the page` to `client.test.ts`: `captureException` throws and `browserHandleError` returns. The logger and commit listener cases have tests already.
- [ ] **Step 6: Run** `bun test packages/telemetry packages/logging packages/store tests/web/composition/request.test.ts tests/web/mcp-route.test.ts && task lint:ts`. Expected: PASS, no stale exception.
- [ ] **Step 7: Commit:** `fix(observability): keep and report errors when a reporting channel fails (#281)`.

---

## Task 4: Start-up clean-up — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Create: `apps/web/src/lib/server/composition/close-after-failure.ts`
- Modify: `apps/web/src/lib/server/composition/compose.ts`
- Modify: `apps/web/src/lib/server/daemon/daemon.ts`
- Modify: `apps/web/src/lib/server/daemon/instance.ts`
- Test: `tests/web/composition/close-after-failure.test.ts`
- Test: `tests/web/composition/compose.test.ts`
- Test: `tests/web/daemon/daemon.test.ts`
- Test: `tests/web/daemon/instance.test.ts`

- [ ] **Step 1: Write the failing tests** for `closeAfterFailure`: `runs every step and reports the failed ones` (steps `a` rejects, `b` throws, `c` works; `c` ran, two lines name `a` and `b`). In `compose.test.ts`, `Failed clean-up is reported`: `ui.agentSessions.disposeAll` rejects, and an entry of `ui.effectHandlers` resolves `AgentSessionsToken` and then throws `boom`. The build rejects with `boom` and `err` got one line naming `app container`.
- [ ] **Step 2: Implement** the helper and use it in both `catch` blocks of `composeApp`, with the steps `app container`, `telemetry` and `store`. Run both test files. Expected: PASS.
- [ ] **Step 3: Write the failing daemon tests:**
  - `Server cannot be stopped`: `setOrigin` throws `E`; `stop` and the container's dispose reject. `err` names `server` and `app container`, and its last line is `E`; the instance file is gone and exit codes are `[1]`.
  - `Instance file cannot be read`: `serve` throws `E` after it replaced the instance file by a folder, so reading it gives `EISDIR`. `err` names `instance file` and ends with `E`; exit codes are `[1]`.
  - `Instance file cannot be read at shutdown`: replace the file by a folder, then `SIGTERM`. `err` has a line starting `Shutdown cleanup failed`; exit codes are `[0]`.
- [ ] **Step 4: Write the failing lock test** in `instance.test.ts`, `Takeover lock cannot be read`: `releaseTakeoverLock(lock, owner, report)` with a folder at `lock` resolves, and `report` got one line that names the takeover lock. The existing test `releaseTakeoverLock removes only a lock that still holds our content` gets a `report` that must not be called.
- [ ] **Step 5: Implement.** In `daemon.ts` the `catch` of `serveFresh` runs the steps `server`, `app container` and `instance file` and rethrows. In `instance.ts` both reads tolerate only `ENOENT`; `releaseTakeoverLock` reports a failed read or removal and never rejects, so `takeOver` keeps its own result or error; `acquire` in `daemon.ts` passes `deps.err` as `report`.
- [ ] **Step 6: Run** `bun test tests/web/daemon tests/web/composition/compose.test.ts tests/web/composition/close-after-failure.test.ts`. Expected: PASS.
- [ ] **Step 7: Commit:** `fix(web): report failed clean-up without hiding the start error (#281)`.

---

## Task 5: Clone and Verify — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/repo-git/src/error-name.ts`
- Modify: `packages/repo-git/src/git-cli/{git-cli,clone-reporter,clone-cleanup,fs-errors,paths}.ts`
- Modify: `packages/repo-git/src/workspace/clone-events.ts`
- Modify: `packages/repo-git/src/verify/{bun-verify,output-pump,throttle,execute,dependency-links}.ts`
- Modify: `apps/web/src/lib/server/composition/compose.ts` (the two constructor calls), `packages/repo-git/README.md`
- Test: `packages/repo-git/tests/git-cli.clone.test.ts`, `packages/repo-git/tests/workspace/{clone-events,repo-workspace}.test.ts`
- Test: `packages/repo-git/tests/verify/{output-pump,throttle,runner,dependency-links}.test.ts` (`output-pump.test.ts` is new)
- Test (constructor calls only): `packages/repo-git/tests/{git-cli,git-cli.http,git-cli.events,project-hooks,acceptance.e2e,verify-runner.e2e,bun-verify.contract}.test.ts`, `packages/repo-git/tests/support/subject.ts`, `packages/skills/tests/server/deliver.test.ts`, `packages/skills/tests/adapters/link-excludes.test.ts`, `tests/web/projects/clone-http.test.ts`

**Interfaces:** Produces the `logger` options of `GitCli` and `BunVerify`, which Tasks 4 and 7 build on in shared files.

- [ ] **Step 1: Write the failing clone tests:**
  - `Throwing progress consumer`: extend `a throwing onProgress does not break the clone`. One warning `clone progress consumer failed` with `error: "Error"`; no entry contains `consumer bug`.
  - `Cancelled clone cannot be removed`: a script like `hang` that also sets the target folder to mode `0o500`, then abort. The result is `failed` with `details.cancelled` true; one warning `clone clean-up failed` whose `code` is a string (Bun reports `ENOTEMPTY` on macOS, so the test does not pin the value); no entry contains the path.
  - `Failed clone cannot be removed`: the script creates the target with mode `0o500` and a file in it, and answers `code: 128`. The result keeps the clone's own error, and the same warning is logged.
  - The cancelled case through the workspace in `repo-workspace.test.ts`: a git fake whose clone answers cancelled still ends with outcome `cancelled` (extend `abort while held: cancelled, no directory, retry works` only if it does not cover this).
  - `Failed progress event`: in `clone-events.test.ts`, build an emitter with ids that throw once for the first progress event. One warning `clone progress event failed` with the project id; the next progress event is published.
- [ ] **Step 2: Implement.** `GitCli` passes its logger to `CloneReporter`, which logs its first failure only. `#discardClone` logs instead of rejecting. `removeEntries` returns only when the folder is missing. `createProgressThrottle` calls `onError`; `createCloneEmitter` logs. Run the three test files. Expected: PASS.
- [ ] **Step 3: Write the failing Verify tests:**
  - `Output stream breaks` (`output-pump.test.ts`): a stream gives `one` and then errors with `new Error("two")`. `run()` resolves, the buffer's tail is `one`, one warning `verify output not read` with `error: "Error"`; no entry contains `one` or `two`.
  - `Throwing output listener`: three chunks, the listener always throws. The tail holds all three; one warning `verify output listener failed`.
  - `Failed output event`: in `throttle.test.ts`, `publish` throws once, `onError` got the error and the next tail is published. In `runner.test.ts`, ids that throw for the first `verify.output` event: one warning `verify output event failed` with the run id, and the run finishes `green`.
  - `Dependency folder that cannot be checked`: in `dependency-links.test.ts`, `from` has mode `0o000`; `link` rejects with `EACCES`, and a missing `from` still links nothing. In `runner.test.ts`, a linker that rejects ends the run as `cannot-run` with `spawn-error`, logs `verify dependencies not linked` with the run id, and the command never runs (add it only if no test covers it).
- [ ] **Step 4: Implement**, and update the constructor calls in `compose.ts` (`logger` is in scope) and in the listed tests (`noopLogger` of `@livespec/contracts/fakes`). Update the example in `packages/repo-git/README.md`. Delete `pathExists`. `signalGroup` and `killGroup` stay as they are (#282).
- [ ] **Step 5: Run** `bun test packages/repo-git packages/skills tests/web/projects && task lint:types`. Expected: PASS.
- [ ] **Step 6: Commit:** `fix(repo-git): log lost clone progress, clean-up and Verify output (#281)`.

---

## Task 6: Sandbox and agent process — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `packages/session-pool/src/missing-path.ts`
- Modify: `packages/session-pool/src/scratch/paths.ts` and the importers of `realPathIfAny`
- Modify: `packages/session-pool/src/sandbox/{existing-paths,host-paths,check,profile-files,sandbox}.ts`
- Modify: `packages/session-pool/src/acp/{adapter,confined-spawn,session-runtime}.ts`
- Modify: `apps/web/src/lib/server/composition/wire-sessions.ts`
- Test: `packages/session-pool/tests/sandbox/{existing-paths,host-paths,check,sandbox}.test.ts`
- Test: `packages/session-pool/tests/acp/adapter.test.ts`, `packages/session-pool/tests/testing/fake-acp-agent.ts`
- Test (calls only): `packages/session-pool/tests/acp/smoke/agents.smoke.test.ts`, `tests/os/sandbox.os.ts`, `tests/web/composition/sandbox-home.test.ts`

- [ ] **Step 1: Write the failing path tests.**
  - `existing-paths.test.ts`, one `test.each` over `existingPaths`, `readablePaths` and `existingOwnFiles`: a path in a folder of mode `0o000` rejects with `EACCES`; one below a regular file (`ENOTDIR`) is dropped. `withoutReplaced` rejects for a writable folder in such a closed folder.
  - `adapter.test.ts`, `State folder that cannot be checked`: `wrap` of the sandbox rejects with `Object.assign(new Error("/home/u/.claude"), { code: "EACCES" })`. The create fails with `unavailable`, nothing was spawned, the log `agent process did not start` has `code: "EACCES"`, and no entry contains `/home/u`.
- [ ] **Step 2: Implement** `missing-path.ts`, use it in `scratch/paths.ts` and `existing-paths.ts`, and add `code: errorCode(error)` to the adapter's log. Run both files. Expected: PASS.
- [ ] **Step 3: Write the failing host path tests** in `host-paths.test.ts`, each with a recording logger and no path in any entry:
  - `PATH folder that cannot be checked`: a folder below one of mode `0o000`, next to a good one. Only the good one is read; one warning `folder of PATH left out of the sandbox` with `code: "EACCES"`.
  - `Git file that cannot be checked`: the same for one of two git files; one warning `git file left out of the sandbox` with the code.
  - `Git configuration cannot be listed`: extend `goes without git's files when they cannot be listed`; one warning `git files left out of the sandbox` with the error name.
  - A closed `~/.config` is treated like a git file that cannot be checked.
- [ ] **Step 4: Implement.** `hostPaths` takes the logger. The toolchain folders and installations go through the strict functions of step 2. `PATH` folders leave the shared call of `openable` and are resolved one by one, as are git files; a failure of one is logged and left out. `missingBehindLink` logs the git file message and answers `[]` for any other error than a missing path.
- [ ] **Step 5: Write the failing check tests** in `check.test.ts`:
  - `Unexpected error in the check`: extend `a probe folder that cannot be made is a failed check`; one warning `sandbox check failed` with `error` and `code`. Extend `a lookup that throws is a failed check, and is tried again` with the same message per failed check.
  - `Probe folder stays behind`: extend `a probe folder that cannot be removed does not change the verdict`; one warning `sandbox probe folder not removed` with `code`.
  - `a profile file that cannot be removed is logged` (`sandbox.test.ts`): the `sandbox` folder has mode `0o500` when `release` runs. `release` resolves; one warning `sandbox profile not removed` with `code`.
- [ ] **Step 6: Implement** in `check.ts`, `profile-files.ts` and `sandbox.ts`; `sandboxOf` passes the app logger on. Update the listed calls.
- [ ] **Step 7: Write the failing agent tests** in `adapter.test.ts`:
  - `Process end cannot be observed`: call `spawnConfined` directly with `passThroughSandbox()` and a fake spawner whose process has a rejecting `exited`. The profile is released once; one warning `agent process end not observed` with the error name.
  - Both close tests need `capabilities: { close: true }`; otherwise the adapter sends no `session/close`.
  - `Agent refuses the close`: a new scenario field `closeError: true` makes the fake answer `session/close` with an error. The close is ok, the process exited, one warning `agent session not closed` with `sessionId` and `error`.
  - `Agent does not answer the close`: `silentOn: ["session/close"]`, which the fake's close handler must honour through `state.answering`. As above with `code: "timeout"`.
- [ ] **Step 8: Implement** in `confined-spawn.ts` and `session-runtime.ts`. The race with `CLOSE_TIMEOUT_MS` stays; its result says whether the close answered, failed or timed out.
- [ ] **Step 9: Run** `bun test packages/session-pool tests/web/composition/sandbox-home.test.ts tests/web/composition/sessions.test.ts && task lint:types && task test:os`. Expected: PASS.
- [ ] **Step 10: Commit:** `fix(session-pool): log sandbox and agent failures instead of dropping them (#281)`.

---

## Task 7: Skills and MCP library adapters — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Modify: `packages/skills/src/adapters/{agent-skill-scanner,skill-links,fs-util,materialiser}.ts`
- Modify: `packages/mcp-library/src/adapters/{sdk-probe,sdk-probe-stdio}.ts`
- Modify: `apps/web/src/lib/server/composition/wire.ts` (two factory calls)
- Test: `packages/skills/tests/adapters/{agent-skill-scanner,skill-links,materialiser}.test.ts`, `packages/skills/tests/server/deliver.test.ts`
- Test: `packages/mcp-library/tests/adapters/sdk-probe-stdio.test.ts` (new), `packages/mcp-library/tests/adapters/sdk-probe.test.ts`, `packages/mcp-library/tests/server/check.test.ts`

- [ ] **Step 1: Write the failing scanner tests:**
  - `One unreadable folder`: `<home>/.claude/skills` has mode `0o000`, `<home>/.agents/skills` holds `tdd`. The names hold `tdd`; one warning `agent skills not read` with `folder: "home .claude/skills"` and `code: "EACCES"`.
  - `One unreadable skill`: `SKILL.md` of `a` has mode `0o000`. The names hold `a` and `tdd`; one warning.
  - Missing folders and a folder without `SKILL.md` log nothing.
- [ ] **Step 2: Write the failing link tests:**
  - `Place that cannot be checked` (`skill-links.test.ts`): `<worktree>/.agents` has mode `0o000`; `inspect` gives `blocked` and `link` gives `link-failed`.
  - The same through `deliverProjectDir` in `deliver.test.ts`: a `link-failed` warning names `.agents/skills/a`.
  - `Worktree that cannot be checked`: `isDirectory` rejects with `EACCES` for a folder below a closed one, and still answers false for a missing path and a file. In `deliver.test.ts`, preparing the session rejects, no link exists and no delivery record is stored.
  - `materialiser.test.ts`: `ensure` rejects with `EACCES` when the empty folder `v/<hash>` has mode `0o000`. It passes before the change too and guards it.
- [ ] **Step 3: Implement.** `isMissing` goes to `fs-util.ts`.
  - `inspect` turns any other error of its `lstat` and `readlink` calls into `blocked`. It must not reject: `deliverProjectDir` inspects all links in one `Promise.all`.
  - `isDirectory`, `makeWritable` and `exists` of the materialiser rethrow any other error.
  - The scanner logs any other error of `readdir`, `stat`, `realpath` and `readFile` once per folder or skill, and goes on. The `catch` around `scanFolder` logs the same warning.

  The scanner logs the label `home` or `worktree` plus the relative folder, never the absolute path. Run `bun test packages/skills`. Expected: PASS.
- [ ] **Step 4: Write the failing probe tests** in `sdk-probe-stdio.test.ts`: `Process already gone` calls `killProcess` with the pid of a child that has exited and logs nothing; `Kill refused` spies on `process.kill`, throws `Object.assign(new Error("x"), { code: "EPERM" })`, and expects one warning `mcp probe process not killed` with `server: "docs"` and `code: "EPERM"`. Restore the spy in `finally`.
- [ ] **Step 5: Implement**, pass the logger through `sdkMcpProbe`, and update the calls in `wire.ts` and the tests.
- [ ] **Step 6: Run** `bun test packages/mcp-library packages/skills tests/web/composition/wire.test.ts && task lint:types`. Expected: PASS.
- [ ] **Step 7: Commit:** `fix(skills,mcp-library): report unreadable skills and probes that stay alive (#281)`.

---

## Task 8: Failed reads of services — implements 8

**Covers:** 8.1, 8.2, 8.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/server/effort-ask.ts`
- Modify: `packages/fix-loop/src/server/build-steps.ts`
- Modify: `packages/inputs/src/server/read-tracking.ts`
- Test: `packages/session-pool/tests/server/effort-batch.test.ts`
- Test: `packages/fix-loop/tests/server/halt-failed.test.ts`
- Test: `packages/inputs/tests/server/read-tracking.test.ts`

- [ ] **Step 1: Write the failing tests:**
  - `Input read fails` (rename `Input gone gives empty text`, whose fake throws): also expects one warning `trigger text not read, deciding without it` with `sessionId`, `inputId` and `error: "Error"`. A second test answers `input-not-found` and expects no warning.
  - `halt-failed.test.ts`: `a finish whose unit cannot be read …` also expects a warning `fix loop fact not read` with `changeId`, `unitId`, `code: "unit-unread"` and the error name; `a change that cannot be read …` expects `code: "change-unread"`. A new case without a recorded stop: `duringFinish` throws on all four tries, and on the fourth it first calls `h.sessions.faults.fail("ofTask")`, so only the read of `stopOf` fails. It expects `code: "stop-unread"` and `halted:internal-error@1`.
  - `read-tracking.test.ts`: `a failure of the read handling itself is logged`: `markRead` fails and the logger throws on its first `warn`. The listener returns, `settled` resolves, and the second warning `input read update failed` has the session id and the error name.
- [ ] **Step 2: Run** the three files. Expected: the new expectations fail.
- [ ] **Step 3: Implement.** In `build-steps.ts`, `attemptRead` takes the runtime, the build and the code, and also covers the `stopOf` call.
- [ ] **Step 4: Run** `bun test packages/session-pool/tests/server packages/fix-loop packages/inputs`. Expected: PASS.
- [ ] **Step 5: Commit:** `fix(services): log reads that a decision goes on without (#281)`.

---

## Task 9: Silent sites without comments — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `apps/web/src/lib/features/board/hooks/use-board.svelte.ts`
- Modify: `apps/web/src/lib/features/specs/hooks/use-specs.svelte.ts`
- Modify: `apps/web/src/lib/features/chat/hooks/use-composer.svelte.ts`
- Modify: `apps/web/src/lib/features/notifications/hooks/use-notification-permission.svelte.ts`
- Modify: `apps/web/src/lib/features/chat/remote/chat.remote.ts`
- Modify: `packages/decider-system-one/src/server/system-one-client.ts`
- Modify: `scripts/measure-binary.ts`, `packages/forge/scripts/record-gitea.ts`
- Test: `packages/decider-system-one/tests/server/system-one-client.test.ts`

- [ ] **Step 1: Write the test** `a cancel that throws or rejects does not change the outcome` in `system-one-client.test.ts`: on a non-2xx status, `body.cancel` throws, then rejects (`test.each`). The result is the same `unavailable` as in `body is cancelled on a non-2xx status`. It passes before the change and guards it.
- [ ] **Step 2: Rewrite the sites without a change of behaviour.** The async work of each hook loses its `try`; every call site becomes `void work().catch(() => undefined)` (`use-composer` and `use-board` have two each), so no rejection is left unhandled. In `system-one-client.ts` both sites become `void Promise.try(cancel).catch(() => {})`. In the scripts the `fetch` inside the wait loop gets `.catch(() => undefined)` and its status is read with `?.`.
- [ ] **Step 3: Drop the handler in `sendMessage`:** `void getMessages({ projectId: input.projectId }).refresh();`, as in `connections.remote.ts`.
- [ ] **Step 4: Run** `bun test packages/decider-system-one tests/web && task lint`. Expected: PASS.
- [ ] **Step 5: Commit:** `refactor: silent error handlers need no comment (#281)`.

---

## Task 10: Whole change — implements 10

**Covers:** 10.1, 10.2
**Difficulty:** Easy
**Blocked by:** Task 1, Task 2, Task 3, Task 4, Task 6, Task 7, Task 8, Task 9

Task 5 is merged before Tasks 4 and 7, so it is covered.

**Files:**
- Modify: `openspec/changes/surface-swallowed-errors/design.md`

- [ ] **Step 1: Scan for `catch` blocks that hold only a comment:**

```bash
rg -nU --pcre2 'catch\s*(\([^)]*\))?\s*\{\s*(//[^\n]*\s*)+\}' packages apps scripts -g '*.{ts,js,svelte}' -g '!**/tests/**' -g '!packages/adapter-bun/test/**'
```

  Expected: only the seven of #282 (`config/file-store.ts`, `model-pools/credential-file.ts`, `model-pools/acp-probe/process.ts`, `repo-git/runner.ts`, `repo-git/bun-verify.ts`, `session-pool/acp/process.ts`, `session-pool/shaping-sessions.ts`) and `packages/adapter-bun/src/index.js`. Fewer is fine when #282 is merged.
- [ ] **Step 2: Scan for no-op rejection handlers**, in `.catch(...)` and as the second argument of `.then(...)`, also across lines and in `.svelte` files; parse with the `typescript` package rather than a regular expression. Compare every hit with the outcome table. A site that `main` added since 4e23d4d4 gets an outcome and a row; one that should stay silent goes to the owner first.
- [ ] **Step 3: Run** `task check`, `task test:os` and `task e2e:technical:replay`. Expected: PASS. The replay covers `sendMessage` (`tests/e2e/chat-remote.check.ts`) and the changed hooks (board, specs, chat and notifications checks).
- [ ] **Step 4: Commit:** `docs(openspec): bring the outcome table up to date (#281)`.

---

## Task 11: Every failed issue step is reported — implements 11

**Covers:** 11.1, 11.2
**Difficulty:** Easy
**Blocked by:** Task 10

**Files:**
- Modify: `packages/shipping/src/server/effect-handlers.ts`
- Test: `packages/shipping/tests/server/effect-handlers.test.ts`

- [ ] **Step 1: Write the failing test** `Two issues fail` in `closing issues after a merge`: three linked issues, `closeIssue` answers `unavailable` for 12 and `unauthorized` for 13. The delivery rejects with `closeIssue failed: unavailable`; the only new warning is `issue step failed` with `{ changeId, issue: 13, operation: "closeIssue", code: "unauthorized" }`; issue 14 is closed.
- [ ] **Step 2: Write the test for a thrown error**: the forge throws `new TypeError("s3cret")` for issue 13. The warning has `{ changeId, issue: 13, error: "TypeError" }` and no entry contains `s3cret`.
- [ ] **Step 3: Extend** `a failed %s of one issue does not hold back the next, and the first failure is thrown` by the scenario `One issue fails`: no warning `issue step failed` is logged.
- [ ] **Step 4: Implement.** `valueOf` and `doneOr` throw `StepFailed`. `forEachOpenIssue` gets the logger, throws the first failure as it was caught and logs the others. The messages stored in the outbox stay the same.
- [ ] **Step 5: Run** `bun test packages/shipping tests/web/composition` and `task lint`. Expected: PASS.
- [ ] **Step 6: Commit:** `fix(shipping): report every failed issue step (#281)`.
- [ ] **Step 7: Run** `task check` on the final code. Expected: PASS.

---

## Scenario → test

Most new and changed scenarios have a test of the same name. The others are:

| Scenario | Test name |
|---|---|
| Every decider failed | `Every decider failed is logged with the failed entries` |
| No decider is enabled | `No decider enabled is not logged` |
| Output stream breaks | `a broken output stream keeps what was read and is logged without output` |
| Throwing output listener | `a throwing output listener loses no output and is logged once` |
| Failed output event | `an output event that cannot be built is logged and the run finishes` |
| Failed progress event | `a progress event that cannot be built is logged and the next one is published` |
| Throwing progress consumer | `a throwing onProgress does not break the clone` |
| Git configuration cannot be listed | `goes without git's files when they cannot be listed` |
| Cancelled clone cannot be removed | `a cancelled clone stays cancelled`; the outcome `cancelled` of the event: `abort while held: cancelled, no directory, retry works` |

| Capability | Scenarios | Test |
|---|---|---|
| `orchestrator` | Answer completed twice at once; Answer overtaken by a later redirect | `redirect.test.ts` (Task 1) |
| `orchestrator` | Redirect to reply; Thread message redirected to reply; Replayed answer redirect; Stop between the redirect and the mark; Answer redirect after a restart | `redirect.test.ts`, existing |
| `composition-root` | Failing decider is logged; Refused decision is logged; Every decider failed; No decider is enabled | `units-adapters.test.ts` (Task 2) |
| `composition-root` | Failed clean-up is reported | `compose.test.ts` (Task 4) |
| `composition-root` | Failed build closes what was opened | `compose.test.ts`, existing |
| `composition-root` | Failed disposal after a handler error | `request.test.ts` (Task 3) |
| `composition-root` | Request service resolves in a remote function; Request scope disposed after the response; Scopes are not shared between requests | `request.test.ts`, existing |
| `observability` | Forwarding failure is swallowed; Forwarding fails again after it recovered | `logger.test.ts` (Task 3) |
| `observability` | Logs go to both sinks; Log forwarding off | `logger.test.ts`, existing |
| `observability` | Capture fails; Logger fails while an error is reported | `request.test.ts` (Task 3) |
| `app-daemon` | Server cannot be stopped; Instance file cannot be read; Instance file cannot be read at shutdown | `daemon.test.ts` (Task 4) |
| `app-daemon` | Takeover lock cannot be read | `instance.test.ts` (Task 4) |
| `repo-workspace` | Throwing progress consumer; Cancelled clone cannot be removed | `git-cli.clone.test.ts`, `repo-workspace.test.ts` (Task 5) |
| `repo-workspace` | Failed progress event | `clone-events.test.ts` (Task 5) |
| `verify-runner` | Output stream breaks; Throwing output listener | `output-pump.test.ts` (Task 5) |
| `verify-runner` | Failed output event | `throttle.test.ts`, `runner.test.ts` (Task 5) |
| `verify-runner` | Dependency folder that cannot be checked | `dependency-links.test.ts`, `runner.test.ts` (Task 5) |
| `verify-runner` | Dependencies are linked, not moved | `runner.test.ts`, existing |
| `session-sandbox` | State folder that cannot be checked | `existing-paths.test.ts`, `adapter.test.ts` (Task 6) |
| `session-sandbox` | PATH folder that cannot be checked; Git file that cannot be checked; Git configuration cannot be listed | `host-paths.test.ts` (Task 6) |
| `session-sandbox` | Unexpected error in the check; Probe folder stays behind | `check.test.ts` (Task 6) |
| `session-sandbox` | Process end cannot be observed | `adapter.test.ts` (Task 6) |
| `session-pool` | Agent refuses the close; Agent does not answer the close | `adapter.test.ts` (Task 6) |
| `session-pool` | Input read fails | `effort-batch.test.ts` (Task 8) |
| `skill-library` | One unreadable folder; One unreadable skill | `agent-skill-scanner.test.ts` (Task 7) |
| `skill-library` | Place that cannot be checked; Worktree that cannot be checked | `skill-links.test.ts`, `deliver.test.ts` (Task 7) |
| `skill-library` | Missing worktree is refused; Exclude failure writes no link; Symlinked parent is not followed | `prepare-session.test.ts`, `deliver.test.ts`, `skill-links.test.ts`, existing |
| `mcp-library` | Process already gone; Kill refused | `sdk-probe-stdio.test.ts` (Task 7) |
| `ship-and-merge` | Two issues fail; One issue fails | `effect-handlers.test.ts` (Task 11); the second extends `a failed %s of one issue does not hold back the next, and the first failure is thrown` |
