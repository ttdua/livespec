# Verification Report

**Change**: `read-only-roles-shell`
**Verified at**: `2026-12-23 18:04`
**Iteration**: `2`
**Verifier**: evidence by `superspec.verifier` (read-only), checked and completed by the parent session. Worktree at `a423b744`.

All results below come from this run. Paths under `packages/session-pool/src` are shortened.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

```text
openspec validate read-only-roles-shell            exit 0   Change 'read-only-roles-shell' is valid
openspec validate read-only-roles-shell --strict   exit 1   5 warnings: requirement text longer than 500 characters
```

The check asks for the plain command. The strict result is warning W1.

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 24 of 24, and the apply instruction reports `all_done`

The verifier found the code of each task. Task 7.3 (Linux container and smoke runs) was repeated in this run.

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | | |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence
- [x] REMOVED: the baseline statement no longer holds
- [x] RENAMED: not applicable, none

For all MODIFIED requirements I diffed the whole body, scenarios included, against the baseline. Only the intended parts differ; role-prompts also moves `v1` to `v2`.

| Requirement | Status | Evidence |
|---|---|---|
| **ci-pipeline** | | |
| Pull request OS tests | Pass (GitHub run not verified) | `ci.yml:3-53`, `scripts/macos-paths.sh:11-20` |
| OS-specific test tasks | Pass | `Taskfile.yml:215-231` |
| **domain-contracts** | | |
| Agent session lifecycle (M) | Pass | `port.ts:34-109`, `acp/adapter.ts:202`, `session-starts.ts` |
| **pi-acp** | | |
| Start time limit | Pass | `runtime.rs:31-90,125-145`; `start_limit.rs` run by the parent: 4 pass |
| **repo-workspace** | | |
| Git CLI adapter (M) | Pass (see W3) | `runner.ts:93-101`, `exec.ts:74-75` |
| Hooks of the project only | Pass on 2.56.1 (see W3) | `runner.ts:32-65`, `project-hooks.ts:14-31` |
| **role-prompts** | | |
| Prompt set version (M) | Pass | `version.ts:4`, `fingerprint.test.ts:21` |
| Role prompt (M) | Pass | `role/roles.ts:11-26` |
| **session-pool** | | |
| ACP client initialization (M) | Pass | `adapter.ts:138-151` |
| Session decision (M) | Pass | `launch-decision.ts:121-124`, `launch.ts:66-77` |
| Session assembly (M) | Pass | `assemble.ts`, `read-only.ts:17-22` |
| Read-only enforcement per agent (M) | Pass (macOS) | `adapter.ts:95-103`, `command.ts` |
| Agent smoke tests (M) | Pass for `pi`, `opencode`, `claude`; **Not verified** for `pig` (no working provider) | `agents.smoke.test.ts:146-211`, run by the parent |
| Interrupt and stop (M) | Pass | `lifecycle.ts:12-23`, `opening.ts`, `pool.ts:96` |
| **session-sandbox** | | |
| Sandboxed read-only sessions | Pass (macOS, and Linux in a container) | `command.ts:44-99` |
| No unconfined read-only session | Pass | `adapter.ts:97-103` |
| Locked paths | Pass, with W2 | `area.ts:23-39`, `command.ts:53-68` |
| Sandbox check | Pass | `check.ts:37-64`, `sandbox.ts:53-73`, `recovery.ts:25-30` |
| Scratch folder | Pass | `area.ts:41`, `session-scratch.ts:91-113,176` |
| Scratch removal | Pass, with W2 | `ending.ts:27`, `removal.ts:32-44`, `pool.ts:99` |
| Scratch sweep at start | Pass | `recovery.ts:95,106-118`, `session-scratch.ts`, `sweepUnder` |
| Working copy | Pass | `copier.ts:118-159`, `session-scratch.ts:68,155` |
| Working copy is separate from the clone | Pass (see S1) | `copier.ts:42-48` |
| Failed working copy | Pass | `copier.ts:187-214`, `launch.ts:97-101` |
| Working copy across a restart | Pass | `own-copy.ts:44-60`, `session-scratch.ts:163-169` |

REMOVED in `ci-pipeline`:

| Removed | Why the baseline no longer holds | Replaced by |
|---|---|---|
| *OS-specific tests* (`openspec/specs/ci-pipeline/spec.md:86-95`) | It says no macOS test exists; `tests/os/sandbox.os.ts` exists and `test:macos` runs it | *OS-specific test tasks* |
| *Pull request workflow* (`:116-121`) | Its scenario says nothing triggers on `pull_request`; `ci.yml` does | *Pull request OS tests* |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 117 of 117
- [x] The project test command was run fresh in this step

**Test command**: `task check` (lint, all tests, web build)
**Result**: exit 0. TypeScript 8363 pass, 4 skip, 0 fail (870 files); Rust all pass; Go pass (cached result).

| Other command | Result |
|---|---|
| `task test:os` (macOS 15.7.3, real sandbox) | exit 0; 16 pass, 1 skip (Linux-only test) |
| `bun test ./tests/os/sandbox.os.ts` in a Linux container with relaxed security options, as root and as an ordinary user | 15 pass, 2 skip, 0 fail each |
| `cargo test -p pi-acp --test start_limit` | 4 pass |
| `task test:smoke` with real agents | `pi`, `opencode`, `claude` pass; `pig` skipped |

"Same" means the test title equals the scenario name. `sp/` is `packages/session-pool/tests/`, `rg/` is `packages/repo-git/tests/`.

**session-sandbox (41)**

| Scenario | Test and title | Note |
|---|---|---|
| Shell write is refused; Child processes are covered; Reading and other writes work | `tests/os/sandbox.os.ts:169,203,214`, same | macOS only here |
| Resumed session is sandboxed | `sp/acp/adapter.test.ts:638`, same | fake sandbox |
| Writing roles are not sandboxed | `adapter.test.ts:646`, same | partial (S5) |
| Missing confinement is refused | `adapter.test.ts:617`, same | |
| Every checkout is locked; Data directory is locked; Renaming a parent does not open the lock; Another session's scratch is locked | `sandbox.os.ts:223,229,237,233`, same | |
| Root given through a symbolic link | `sp/scratch/paths.test.ts:26`; `sandbox.os.ts:249`, same | OS test resolves the path itself |
| Project under an earlier root | `tests/web/composition/sessions.test.ts:121`, same | `paths.test.ts:21` is weak (S4) |
| Checkout outside the roots | `sp/scratch/session-scratch.test.ts:129`, same | failed launch only through `Copy error` |
| Linux without bwrap; Sandbox that does not lock; Fixed host is noticed; Unsupported platform | `sp/sandbox/check.test.ts:25,66,111,32`, same | fake runner |
| Resume without a working sandbox | `sp/server/recovery.test.ts:69`, same | |
| Temporary files go to the scratch folder | `adapter.test.ts:655`; `sandbox.os.ts:257`, same | |
| Session from before the upgrade | `session-scratch.test.ts:195`, same | folder only, not the pool resume |
| Removed at the end | `sp/server/lifecycle.test.ts:29` `Removed at the end of a stopped session`; `updates.test.ts:42` `Agent exits`; `launch.test.ts:444` `Removed when the launch fails after the folder was made` | real folder in `sessions.test.ts:107` |
| Read-only files are removed; Links are not followed | `sp/scratch/remove-tree.test.ts:45,60`, same | first skips as root |
| Leftover of a crash | `session-scratch.test.ts:312`, same | state rule in `recovery.test.ts:210` `The sweep keeps the folders of sessions that are not over` |
| Launch during the start | `recovery.test.ts:173`, same | |
| Two daemons share a projects root | `session-scratch.test.ts:319`, same | |
| Copy shows the same state; Push from the copy; Main clone with worktrees; Detached checkout | `rg/checkout-copy.test.ts:90,141,154,160`, same | |
| Scout reads the real checkout | `sp/server/assemble.test.ts:152`; `session-scratch.test.ts:104`, same | |
| Copy is writable and separate | `checkout-copy.test.ts:190`; `sandbox.os.ts:262`, same | |
| Later commits do not reach the copy; Change removed during a review; Checkout moves during the copy | `checkout-copy.test.ts:209,217,382`, same | |
| Checkout never settles | `checkout-copy.test.ts:414`, same | session failure only through `launch.test.ts:378` |
| Copy error | `checkout-copy.test.ts:423`; `launch.test.ts:378`, same | |
| Stopped during the copy | `launch.test.ts:393`, same | |
| Same copy after a restart | `recovery.test.ts:112`; `session-scratch.test.ts:186`, same | commit part in `tests/web/composition/scratch-copy.test.ts:83` `a reviewer's copy takes commits and excludes, and keeps them across a reopen` |
| Missing copy | `recovery.test.ts:96`; `session-scratch.test.ts:202`, same | |
| Copy replaced by a link | `session-scratch.test.ts:220-251` `Copy replaced by a link: %s`; `scratch-copy.test.ts:101` `a copy whose work/%s became a link is refused` | only the latter asserts the checkout is unchanged |

**session-pool (43)**

| Scenario | Test and title | Note |
|---|---|---|
| Client advertises nothing interactive; Daemon variables do not reach the agent; Profile variables override the daemon's | `adapter.test.ts:33,41,551`, same | |
| Reported name does not match the profile | `adapter.test.ts:83` `an agent reporting another name than its profile adds a warning` | |
| Decider picks the model; Decision is linked to the session; Every decider fails; No candidate keeps the session pending; Effort is clamped | `launch.test.ts:24,70,90,98,212`, same | |
| Unknown agent is not offered for a reviewer; Only unknown agents keep a reviewer pending; Unknown agent still serves writing roles | `launch.test.ts:286,312,323`, same | |
| Next decision uses the changed independence setting; Failed setting read counts as off; Rules fallback honours the setting | `launch.test.ts:602,621,638`, same | |
| Launch request carries the brief and facts; Each candidate carries its own efforts; Launch without a brief; Launch sends the derived signal; Rules fallback sees the risk; Launch waits for the origin | `launch.test.ts:38,225,63,511,563,266`, same | |
| Host without a sandbox keeps a reviewer pending; Host without a sandbox still runs writing roles | `launch.test.ts:349,364`, same | |
| Livespec server is added with a token; Skipped server is a warning; Runtime tools are reported before planning; Flag and inline skills; Profile delivery wins over the agent row; Reviewer cannot write; Reviewer works in its copy | `assemble.test.ts:17,29,45,83,114,123,135`, same | |
| pi reviewer excludes write tools; pig reviewer excludes write tools | `adapter.test.ts:573,581`, same | |
| Reviewer writes through the shell | `sandbox.os.ts:197`, same | wraps a shell, no pool session |
| Smoke test without the agent | `sp/acp/smoke/support.test.ts:10`, same | |
| PiG smoke test without PiG | `support.test.ts:22` `PiG smoke test without the agent` | |
| Smoke reviewer cannot write through the shell | `agents.smoke.test.ts:149` `<agent> smoke` | opt-in; run by the parent: `pi`, `opencode`, `claude` pass, `pig` skipped |
| Interrupt stops subagents; Token is refused after close; Stopping a pending session; Stopped session refuses Inputs | `lifecycle.test.ts:83,107,128,117`, same | token also in `tests/web/mcp-route.test.ts:205` |
| Held Input survives an interrupt | `sp/acp/turns.test.ts:290`, same | |
| Stop while the agent is starting | `sp/server/silent-start.test.ts:82` `Stop ends the session as closed`; `adapter.test.ts:376` `close ends the process and the start fails` | process death only in the second |
| Dispose while the agent is starting | `silent-start.test.ts:141` `Dispose settles and keeps the session starting`; `adapter.test.ts:385` `disposeAll ends the process and the start fails` | |

**Other capabilities (33)**

| Scenario | Test and title | Note |
|---|---|---|
| Workflow shape; Unrelated change skips the macOS job; Sandbox change runs the macOS job | `tests/repo/ci.test.ts:101,138,205`, same | GitHub job skipping not exercised |
| Other OS has no OS-specific task | `tests/repo/scripts.test.ts:354` `test:os succeeds on other OSes` | |
| macOS tests run the real sandbox | `scripts.test.ts:337`, same | partial: asserts the command, not that a failure fails it |
| Unit tests leave macOS tests out | `scripts.test.ts:345`, same | static name check |
| Session with stdio and HTTP MCP servers; Excluded tools and preamble are recorded; Confinement is recorded | `packages/contracts/tests/ports/agent-session/fake.test.ts:63,112,85`, same | |
| Interrupt ends the turn; Resume keeps the agent session; Unknown session is not found; Close ends the session; Effort can be set on an open session | `packages/contracts/tests/testing/agent-session.ts:140` `interrupt ends the turn and the session is idle`; `:189` `resume after close reopens the session with the same agent session id`; `:239` `an unknown session is not found`; `:157` `close ends the session and emits exited`; `:180` `setEffort succeeds on an idle session and fails with closed after close` | |
| Close while the session is being created | `agent-session.ts:198` `closing a session that is still being created ends its start` | resume case at `:211` |
| Slow start; Slow later command; Start that never answers | `crates/pi-acp/tests/start_limit.rs:27` `slow_start_within_the_start_limit_opens_the_session`; `:72` `slow_later_command_keeps_the_later_limit`; `:84` `start_that_never_answers_fails_and_terminates_the_process` | run by the parent |
| Adapter passes the contract suite | `rg/git-cli.contract.test.ts:8` `describeGitContract("GitCli")` | |
| Token is not in the process arguments | `rg/git-cli.test.ts:21` `token is not in the process arguments` | |
| Planted hook does not see the token | `git-cli.test.ts:278` `planted hooks and fsmonitor do not run with a token` | two guards; removing one would not fail it |
| No prompt without credentials | `rg/git-cli.http.test.ts:67` `no prompt without credentials` | |
| Fsmonitor of the user configuration does not run | `rg/git-cli/exec.test.ts:41` `status does not run the program named in the home git config` | |
| Lefthook hooks run | `rg/project-hooks.test.ts:129`, same | skips without lefthook; ran here |
| Failing project hook stops the commit; Hook of the user configuration does not run; Template hooks do not reach a clone | `project-hooks.test.ts:135,144,173`, same | |
| Hook defined in a configuration file does not run | `project-hooks.test.ts:278` `…: %s` | skips on older git; ran here |
| Rendered texts carry the version | `render-role-prompt.test.ts:57` `main starts with the version marker`; `render-phase-entry.test.ts:43` `first entry into build`; `render-task-packet.test.ts:41` `marker, wrapper, determinism` | |
| A text change without a version bump fails | `packages/prompts/tests/fingerprint.test.ts:121` `shipped texts and fixed renders match the recorded fingerprint` | |
| Every role renders; Prompt names no session detail; Read-only roles know what is locked | `render-role-prompt.test.ts:40` `every role renders with the marker, its role section, the protocol and its core skill`; `:161` `the output holds no session detail`; `:61` `read-only roles know what is locked` | |

**`plan.md` mapping:** *Project under an earlier root* is mapped to the weak test (S4). The web tests for *Same copy after a restart* and *Copy replaced by a link* are missing. I found no other wrong mapping.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

**Drift warnings** (non-blocking): none in the code. Gaps between the specs are W2 to W4.

| Decision | Result |
|---|---|
| D1 | Matches: `port.ts:55`, `adapter.ts:97-103` |
| D2 | Matches: `command.ts:44-70` |
| D3 | Matches: `command.ts:73-99`; container run by the parent passes |
| D4 | Matches: `sandbox.ts:36-73`, `check.ts` |
| D5 | Matches: `copier.ts`, `copy-files.ts:19-20` |
| D6 | Matches: `area.ts:7,41`, `paths.ts:32` |
| D7 | Matches: `area.ts`, `real-location.ts`, `session-scratch-adapters.ts:12-19`; spec gap W2 |
| D8 | Matches: `launch.ts:97-98,175`, `lifecycle.ts:13`, `recovery.ts:95` |
| D9 | Matches: `removal.ts`, `ending.ts:27`, `recovery.ts:89,118` |
| D10 | Matches: `Taskfile.yml`; container run by the parent passes |
| D11 | Matches: `ci.yml` |
| D12 | Matches: `runner.ts`, `project-hooks.ts`, `git-cli.ts:321` (`--no-verify`) |
| D13 | Matches: `runtime.rs:86-92`, `lifecycle.ts:15-18`; every command before the first answer gets 60 s |

**Risks:** the documented limits are in the README.
- The exclude file is opened with `O_NOFOLLOW` (`exclude-file.ts`).
- The copy duration is logged (`session-scratch.ts:144`).
- "Nothing opens reviewers" agrees with a grep of `src` for `role: "reviewer"`, which found nothing.
- The two "issue to be opened" notes are stale (S2).

| `## Contracts` row | Result |
|---|---|
| `SessionConfinement`, `CreateSessionRequest` | Matches: `port.ts:34-55` |
| `AgentSandbox`, `createAgentSandbox` | Matches: `sandbox.ts:14-76`, `acp/index.ts` |
| `isLockingConfinement` | Matches, stricter (paths must be normalised): `confinement.ts:12-20` |
| `AcpAgentSessionsDeps` | Matches: `adapter.ts:41` |
| `CheckoutCopier`, `createCheckoutCopier` | Matches: `copier.ts:18-30`, `copy-files.ts:4-15` |
| `SessionScratch`, `createSessionScratch` | Matches: `session-scratch.ts:38-65` |
| `SessionPoolDeps`, `AppAdapters` | Matches: `server/deps.ts`, `wire.ts` |
| `sandboxCommand` and scratch helpers | Matches; `lockedPaths` is gone as stated |
| `Launch`, `LaunchDecisions`, `assemble`, `PoolCore` | Matches: `launch-decision.ts`, `launch-decisions.ts`, `assemble.ts`, `context.ts` |
| Fakes, `ci:macos-paths`, script | Matches |
| Scratch layout, `PROMPT_SET_VERSION` | Matches |
| `SessionStarts`, `openAgent`, `opening` | Matches: `session-starts.ts`, `opening.ts`, `context.ts` |
| `RunOptions.hooksPath`, test variable, `ci.yml` | Matches: `runner.ts:20`, `runtime.rs:36` |

The deviations listed in `apply.md` agree with the code.

| Document claim | Result |
|---|---|
| Session-pool README: locks, scratch folder, working copy, warning | Matches the code |
| README: git limits (`insteadOf`, filters, 2.54.0) | Consistent with `runner.ts`; `insteadOf` and 2.54.0 not reproduced |
| README: default container, Ubuntu, Linux command | Not verified |
| `README.md`: `bwrap` and user namespaces | Matches `command.ts:9` |
| `AGENTS.md`: `test:os`, `tests/os`, pull request workflow | Matches `Taskfile.yml` and `ci.yml` |

---

## 6. Clean Tree and Commit Range

- [x] No tracked file is changed

`git status --porcelain` lists only `?? .pi/`, a local settings file of the agent harness (`jev-mode.json`, 40 bytes). It was there before the change and belongs to no commit of it.

**Commit range**: `687a0b40..a423b744`, 57 commits (56 up to `0f6c7489` as apply.md says, plus the receipt)

---

## Issues

### CRITICAL

None.

### WARNING

- **W1. Strict validation fails.** Five requirements are longer than 500 characters: *Hooks of the project only* (`repo-workspace`), *Sandboxed read-only sessions*, *Sandbox check*, *Scratch sweep at start* and *Working copy* (`session-sandbox`). Split them, or accept the plain validation.
- **W2. A rule of the code is missing in the spec.** A projects root or data directory that was there and then leads elsewhere, or is gone, stops read-only sessions until a restart, and its scratch folders are not removed (`scratch/real-location.ts:18`). *Locked paths* only says that a missing path is left out. Add the rule and a scenario there, and the exception to *Scratch removal*.
- **W3. The spec contradicts itself on git 2.54.0.** *Hooks of the project only* says hooks defined in configuration files are not stopped on such a git, and then that commands with credentials run no hooks at all. The README says they do run there, with the token in their environment. Limit the sentence, or refuse such a git for commands with credentials.
- **W4. A living requirement would contradict the change after archive.** *Resume after restart* (`openspec/specs/session-pool/spec.md:492`) fails every `starting` session. The code spares sessions launched in the current run (`server/recovery.ts:95`), as *Scratch sweep at start* asks. Add a MODIFIED delta.
- **W5. The token risk has no issue.** `url.<base>.insteadOf` in `~/.gitconfig` can send the forge token to another host (apply.md, open point 1; not repeated in this run). A search of the open issues found none for it. The owner has to approve one.
- **W6. Not verified:** `ci.yml` on GitHub, default Ubuntu 24.04 or later, `ocd`, and `pig` with the real sandbox. Look at the first pull request run for `ci.yml`.

### SUGGESTION

- **S1.** `repo-git/src/checkout-copy/copier.ts:42`: a source that itself borrows objects gives a copy that borrows them too. Clones made by the application do not. Add `--dissociate` with a test.
- **S2.** `design.md:80` and `:88` say "issue to be opened"; they are #311 and #310.
- **S3.** `pi-acp` is still `0.1.0`, and the tag `pi-acp-v0.1.0` exists. Raise the version before a release, or the 60 s limit does not reach users.
- **S4.** `plan.md` maps *Project under an earlier root* to a weak test; the real one is `tests/web/composition/sessions.test.ts:121`. It also leaves out `tests/web/composition/scratch-copy.test.ts`.
- **S5.** `acp/adapter.test.ts:646`: also assert the command and arguments that were started.

---

## Addendum (2026-12-23 18:09, merge with `main` at `f87e2fea`)

Sections 1 to 6 describe `a423b744`. After them only spec text, design.md and plan.md were changed, and `origin/main` (`add3d556`) was merged without a conflict. Checked again on `f87e2fea`:

- `openspec validate read-only-roles-shell`: valid.
- `task check`: exit 0; 8475 pass, 4 skip, 0 fail. `task test:os`: exit 0.
- The Linux container and the real agents were not run again after the merge.

| Warning | State |
|---|---|
| W2 | Resolved: new requirement *Moved roots*. Its scenarios are covered by `scratch/session-scratch.test.ts`: `prepare refuses a redirected root`, `a root that is gone counts as moved`, `a root added later is locked too` |
| W3 | Resolved in the text of *Hooks of the project only* |
| W4 | Resolved: *Resume after restart* is now a MODIFIED requirement; `server/recovery.test.ts`, `Launch during the start` |
| W5 | Tracked in #320 |
| W1, W6 | Open |
| S2, S4 | Resolved. S1, S3 and S5 are open |

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting W1 and W6 (W2 to W5 are resolved or tracked, see the addendum)
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**: `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
