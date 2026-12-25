## Context

`brainstorm.md` holds the approach and the sites the owner approved as silent. This file decides how each remaining site changes and records the outcome of every site. Line numbers are from commit 4e23d4d4.

Constraints:

- Logs carry ids, a code and an error name, never an error message, a path or a secret. Lines on stderr keep the daemon's form, which prints the error message.
- A failing logger or telemetry call never breaks a request. The file logger never throws (`composition-root`, *Local file logger*).
- Other sub-issues of #275 run in parallel. The helpers of #282 are not touched.

## Goals / Non-Goals

**Goals:**

- The compiler, not a reviewer, notices when production code forgets to pass a logger.
- A new failure never replaces the error that caused it.

**Non-Goals:**

- One shared error helper for all packages. Each package keeps its own `errorName` or `errnoCode`.
- A change of existing log entries, except an added code where D3 makes a failure reach them.

## Decisions

**D1. The advisor warns on each of its three fallbacks.** `unit-advisor.ts` gets a logger. The message is `build mode decider failed, using the rules`, with `projectId`, `changeId`, `unitId` and `code`:

| Fallback | `code` | Extra field |
|---|---|---|
| Something threw | `threw` | `error`: the error name |
| The project or the decision was refused | the code of that refusal | none |
| Every asked decider failed and the list used its rules | `no-answer` | `failedEntries`: the entry ids |

A list without enabled deciders answers with its rules and no failed entry. That is a normal setup and gives no warning.

**D2. Only the call that sets the mark submits.** When `markHandedBack` returns false, `answer` returns `deps.routing.get(...)`, so a call that lost to a later redirect answers with the current record. Rejected: an error as in `hand-back.ts`, because the user's request was already accepted.

**D3. "Missing" means `ENOENT` or `ENOTDIR`.** `scratch/paths.ts` of the session pool already uses this pair. Its test moves to `packages/session-pool/src/missing-path.ts`; `skills` and `repo-git` build theirs on their `errnoCode`. What happens to any other error depends on what the caller can do:

| Where | Other errors |
|---|---|
| Sandbox: the paths an agent may read or write, and the limits computed from them | Rethrown; the launch or the check fails. Leaving out a limit would open more than allowed |
| Sandbox: one folder of `PATH` or one configuration, ignore or attributes file of git | Logged with its code and left out. One bad entry must not stop every session. `hostPaths` resolves each of them on its own, not through the strict functions |
| Skill links: the place of a link | State `blocked`, which the delivery record shows as `link-failed` |
| Skill links: the worktree directory; materialised folders | Rethrown |
| Agent skill folders, read only for the collision warning | Logged with a code and a fixed label such as `.claude/skills`; the other folders and skills still count |
| Dependency folders of a base run | Rethrown; the runner already ends the run as `cannot-run` |
| Instance file | Rethrown; the caller reports it on stderr. Here only `ENOENT` means missing, because the file lies directly in the data directory |
| Takeover lock | Reported on stderr; a lock left behind is reaped after 5 seconds |
| Target folder of a cancelled or failed clone | Logged by `GitCli.clone`, which keeps the result of the clone. A removal that fails there rejects today and loses that result |

The adapter's log `agent process did not start` gains the error code, because its error name is only `Error` for these failures.

**D4. Adapters that can lose an error take a required logger.** This covers `GitCli`, `BunVerify`, `sdkMcpProbe`, `createAgentSandbox` and `fsAgentSkillScanner`. An optional logger would bring the silence back whenever a caller forgets it. The cost is about 40 mechanical edits in tests. `VerifyRequest` and `GitPort.clone` carry no id, so their entries have none; adding ids to these ports is not worth it for failures this rare.

**D5. Failures that can repeat are logged once.** A throwing output listener is logged once per run and a throwing progress consumer once per clone. A forwarding failure is logged when forwarding starts to fail, and again only after it worked in between. It goes to the file logger directly, so it is never forwarded itself.

**D6. Clean-up reports, then the original error goes on.** `closeAfterFailure` runs named steps one after another and prints one line per failed step.

- `compose.ts` closes the scope, telemetry and store through it, on stderr. The logger belongs to the scope that is being closed.
- `daemon.ts` does the same for the server, the container and the instance file. The release of the instance file is included, because with D3 it can reject and would replace the start error.
- `takeOver` in `instance.ts` reports a failed release of its lock through a `report` function that the daemon passes in.
- `createHandle` resolves the logger from the app scope before it runs the request, so it can log a failed disposal of the request scope.

**D7. A failed capture does not lose the log line.** `reportServerError` captures and logs in two separate steps. A failed capture is itself logged as a warning. Both log steps run through one local helper, `bestEffort`, which holds the only empty `catch` of the file.

**D8. `sendMessage` needs no handler.** In the installed SvelteKit 3.6.0, `refresh()` on the server only schedules the query and returns a resolved promise. A failure of the query itself is sent to the client. The handler goes, and `void` marks the call as in the other remote functions.

**D9. Silent sites lose their comments.** Four hooks drop the rejection at the call instead of inside the called method. `system-one-client.ts` runs the cancel through `Promise.try`, so one handler covers both of its sites. The two scripts get the same form. Sites whose `catch` is synchronous use D10.

**D10. Four lint exceptions, proposed for the owner's approval.** Each covers the line `} catch {}` with the rule `no-empty`. The brainstorm expected five; D7 saves one.

| File | Reason |
|---|---|
| `packages/logging/src/file-logger.ts` | The error callback of the logger itself failed. No channel is left to report it, and logging must never throw. |
| `apps/web/src/lib/server/composition/request.ts` | The last log line about a failed request could not be written. Kit's error response must not depend on it. |
| `packages/telemetry/src/client.ts` | Reporting a browser error failed. Throwing from the client error hook would cause another error. |
| `packages/store/src/commit-listeners.ts` | A listener's error callback failed after the commit. Throwing would report a committed unit as failed. |

`approvedBy` is written only after the owner approves this file. An entry matches by file, rule and line text, so review has to notice a second such block in the same file.

**D11. No journey.** The changes are visible in logs, on stderr or in a race of two requests. No user goal reaches them.

**D12. Issue steps of `shipping` report every failure.** `forEachOpenIssue` of #414 collects the failures of all issues and throws only the first. The outbox stores that one and runs the effect again, so the others stay unseen for as long as the first fails. The first is still thrown; each further one is logged. A failed step becomes an error class that carries its operation and code, so the log does not have to parse a message. Rejected: throwing all failures together, because the stored error would change its form. The owner approved the addition on 2026-12-25.

## Outcome of every site

Paths are shortened: `web/` is `apps/web/src/lib/`, and `<package>/` is `packages/<package>/src/`.

### Changed here (37)

| Site | Outcome |
|---|---|
| `web/server/composition/unit-advisor.ts:103` | Logged (D1) |
| `web/server/composition/compose.ts:407`, `:413`, `:414` | Reported on stderr (D6) |
| `web/server/composition/request.ts:94` | Logged (D6) |
| `web/server/daemon/daemon.ts:141`, `:142` | Reported on stderr (D6) |
| `web/server/daemon/instance.ts:119`, `:167` | Only a missing file is tolerated; anything else is reported on stderr (D3, D6) |
| `web/features/chat/remote/chat.remote.ts:89` | Handler removed; the call cannot fail (D8) |
| `telemetry/logger.ts:28` | Noted in the local file (D5) |
| `mcp-library/adapters/sdk-probe-stdio.ts:38` | `ESRCH` is tolerated; anything else is logged |
| `repo-git/git-cli/clone-reporter.ts:42` | Logged once per clone (D5) |
| `repo-git/workspace/clone-events.ts:42` | Logged with the project id; a failed publish is already logged by `publishAfterCommit` |
| `repo-git/verify/output-pump.ts:25`, `:44` | Logged, the listener once per run (D5) |
| `repo-git/verify/throttle.ts:24` | Logged with the run id; a failed publish is already logged by `publishAfterCommit` |
| `repo-git/verify/dependency-links.ts:14` | Only a missing folder is tolerated (D3) |
| `session-pool/acp/confined-spawn.ts:53` | Logged; the profile is still released |
| `session-pool/acp/session-runtime.ts:71` | Logged; the process is still stopped |
| `session-pool/sandbox/check.ts:135` | Logged; the verdict does not change |
| `session-pool/sandbox/profile-files.ts:21` | Logged |
| `session-pool/sandbox/existing-paths.ts:10`, `:14`, `:62` | Only a missing path is tolerated (D3) |
| `session-pool/sandbox/host-paths.ts:92` | A missing folder is tolerated; anything else is logged and left out (D3) |
| `session-pool/sandbox/host-paths.ts:145` | A missing path is tolerated; anything else is logged and left out (D3) |
| `session-pool/sandbox/host-paths.ts:166` | Logged; the session starts without git's files |
| `skills/adapters/agent-skill-scanner.ts:10`, `:59` | A missing entry is tolerated; anything else is logged (D3) |
| `skills/adapters/skill-links.ts:6`, `:25` | A missing path is tolerated; anything else gives `blocked` (D3) |
| `skills/adapters/skill-links.ts:69`, `skills/adapters/fs-util.ts:7`, `skills/adapters/materialiser.ts:11` | Only a missing path is tolerated (D3) |
| `fix-loop/server/build-steps.ts:57` | Logged with ids and a code |
| `inputs/server/read-tracking.ts:29` | Logged with the session id |

### Silent, approved by the owner (32)

The table in `brainstorm.md` lists the sites with their reasons. 30 belong to the 90 sites of the scan. `telemetry/client.ts:81` and `inputs/server/session-chain.ts:21` do not.

### Sites that came from `main` during the change (6)

#415 and #414 were merged after the scan, so the 90 do not count them.

| Site | Outcome |
|---|---|
| `web/features/settings/hooks/pool-mutations.ts:72`, `:74` | Silent, approved by the owner on 2026-12-25: group D, the page boundary shows a failed read and the next version tries again |
| `repo-git/git-cli/merged-work.ts` (`discard`) | Changed: a folder that stays behind is logged; the answer does not change |
| `shipping/server/effect-handlers.ts` (`forEachOpenIssue`) | Changed: every failure after the first is logged (D12) |
| `shipping/server/change-queue.ts` | Left to #282: a queue tail |
| `forge/gitea/context-glob.ts` | Kept: the constant is the answer, "not a valid range" |

### Left to #282 (20)

| Kind | Sites |
|---|---|
| Queue tails (11) | `decider-system-one/server/serial.ts:6`, `fix-loop/server/keyed-serial.ts:14`, `model-pools/server/serial.ts:6`, `model-pools/server/slot-ledger.ts:94`, `orchestrator/runtime/serial.ts:6`, `packs/server/serial.ts:6`, `repo-git/workspace/serial.ts:11`, `session-pool/server/serial.ts:19`, `session-pool/server/shaping-sessions.ts:88`, `skills/server/serial.ts:6` and `:16` |
| Atomic file write (4) | `config/file-store.ts:70` and `:76`, `model-pools/adapters/credential-file.ts:49` and `:55` |
| Process group kill (2) | `repo-git/git-cli/runner.ts:126`, `repo-git/verify/bun-verify.ts:48` |
| Agent process (3) | `model-pools/adapters/acp-probe/process.ts:64` and `:95`, `session-pool/acp/process.ts:63` |

### Scripts (3)

`scripts/measure-binary.ts:59` and `packages/forge/scripts/record-gitea.ts:53` wait for a server that is not up yet; they lose their comment (D9). `record-gitea.ts:179` awaits a launch only so that it can clean up; it stays.

### Handlers outside the 90

These return a value or do some work, so the issue does not count them. All were read.

| Site | Outcome |
|---|---|
| `session-pool/server/effort-ask.ts:28` | Changed: a failed Input read is logged; the decision goes on without the text |
| `session-pool/sandbox/check.ts:78`, `session-pool/sandbox/sandbox.ts:124` | Changed: the cause of "the sandbox did not start" is logged |
| `fix-loop/server/build-steps.ts:73` | Changed: logged like `:57` |
| `repo-git/git-cli/clone-cleanup.ts:16` | Changed: only a missing folder is tolerated; anything else is logged by `GitCli.clone` (D3) |
| `repo-git/git-cli/paths.ts:25` | Removed: nothing uses it |
| `repo-git/build-folders/candidates.ts:38` | Kept: a `.gitignore` that cannot be read creates no folder, and git still lists the ignored ones |
| `repo-git/git-cli/paths.ts:12`, `skills/adapters/fetch/folder-roots.ts:12` | Kept: they resolve the nearest existing parent; using the path afterwards reports the failure |
| `inputs/server/input-delivery.ts` (`track`) | Kept: `p.then(release, release)` cleans up on both outcomes. The promise rejects only when the logger itself throws, so no channel is left |
| `forge/adapters/tea-config.ts:21`, `:40` | Kept as it was: a tea configuration that cannot be read or parsed gives no logins, as `forge-accounts` requires. Nothing says why; whether to log it is open |
| The other `catch` blocks that return a constant | Kept: the constant is the answer, such as "not a URL", or the caller reports it, such as "git not found" |
| The other handlers | Kept: they log, return an error or set a visible failure |

## Risks / Trade-offs

- [A permission problem that was hidden now fails a launch or a base run] → The log names the code. `PATH` entries and agent skill folders are exempt, because users have broken ones without noticing.
- [The sandbox check logs again on every launch attempt while it fails] → Accepted: the check runs anew each time, and the activity row stays limited to one per session.
- [Until #282 lands, its seven `catch` blocks still rely on a comment] → The last acceptance criterion of #281 is met for the code this change owns and completed by #282.
- [#282 edits some of the same files, such as `bun-verify.ts`, and the constructor calls in `compose.ts`] → The later change rebases, as #275 asks.
- [The browser logs nothing when it loses the daemon] → Known limit of group D, accepted by the owner.
