# Verification Report

**Change**: `reviewer-working-copy`
**Verified at**: `2026-12-25 08:14`
**Iteration**: `1`
**Verifier**: parent session (test runs, probes, decision); `superspec.verifier` (independent evidence by reading, no test runs)

Abbreviations in the tables: `SP` = `packages/session-pool/src`, `SPt` = `packages/session-pool/tests`, `RG` = `packages/repo-git/src`, `FL` = `packages/fix-loop/src`, `FLt` = `packages/fix-loop/tests/server`, `PRt` = `packages/prompts/tests`, `OS` = `tests/os/sandbox.os.ts`, `SSA` = `apps/web/src/lib/server/composition/session-scratch-adapters.ts`, `BFt` = `packages/repo-git/tests/build-folders/build-folders.test.ts`, `As` and `La` = `SPt/server/assemble.test.ts` and `launch.test.ts`. A bare file name repeats the folder of the row above. Some line numbers are approximate.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
openspec validate reviewer-working-copy          exit 0
openspec validate reviewer-working-copy --strict exit 1: 0 errors, 4 warnings (requirement text over 500 characters)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 22 of 22

The Linux container run of 7.4 was not repeated in this step. Its last run was on `bb581f31`; only `openspec/` and a README changed after it.

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line); the edge case of W1 is settled in the spec
- [x] REMOVED: the baseline behavior is gone
- [x] RENAMED: not applicable. `Sandbox check` and `Session assembly` are remove-and-add pairs; their kept rules have evidence under the new names

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| ci-pipeline / Pull request OS tests | MODIFIED | Pass | `ci.yml`, `setup-nono`, `action.yml`, `scripts/macos-paths.sh`, `packages/repo-git/` |
| domain-contracts / Agent session lifecycle | MODIFIED | Pass | `port.ts:29-40` |
| fix-loop / Reviewer task | MODIFIED | Pass | `FL/server/task-text.ts:175` |
| fix-loop / End of a review dispatch | MODIFIED | Pass | `review-end.ts:54-160`, `review-steps.ts:38-56`, `dispatch-verifier.ts:55-58`, `message-text.ts:102` |
| project-settings / Writable folders setting | ADDED | Pass | `writable-folders.ts:9-53`, `validate-settings.ts:82,207` |
| project-settings / Mode change… | MODIFIED | Pass | `writableFolders`, `SSA:87-91`, `session-scratch.ts:160-166` |
| project-settings / Settings defaults | MODIFIED | Pass | `packages/projects/src/domain/values.ts:38-47` |
| review-findings / Verdicts and rebuttals | MODIFIED | Pass | `findings.ts:187`, `reads.ts:55`, `disputed`, `refuted` |
| role-prompts / Core livespec skills | MODIFIED | Pass | `verifying.ts:14,23,30` |
| role-prompts / Prompt set version | MODIFIED | Pass | `version.ts:4` |
| role-prompts / Role prompt | MODIFIED | Pass | `roles.ts:14-26` |
| session-pool / Session request assembly | ADDED | Pass | `SP/server/assemble.ts:61-116`, `worktreeDir`, `cwd: place.cwd` |
| session-pool / Session decision | MODIFIED | Pass | `launch-decision.ts:107-115,159-160` |
| session-pool / Read-only enforcement | MODIFIED | Pass | `SP/acp/adapter.ts:100-102`, `profile.ts`, `domain/permission.ts:46-47` |
| session-pool / Agent smoke tests | MODIFIED | Pass | `SPt/acp/smoke/support.ts:54-80`, `agents.smoke.test.ts` |
| session-sandbox / Writable folders | ADDED | Pass | `profiles.ts:50-148`, `toolchains.ts:9-49`, `SP/sandbox/caches.ts:14-31`, `session-scratch.ts:87`, `profile.ts:56`, `agent-access.ts:65-91` |
| session-sandbox / Build folders | ADDED | Pass | `rules.ts:28-58`, `candidates.ts:53-59`, `build-folders.ts:89-232`, `SSA:53-107` |
| session-sandbox / Projects in a temporary folder | ADDED | Pass | `confinement.ts:32-48`, `check.ts:69-81`, `launch.ts:111`, `recovery.ts:45-46` |
| session-sandbox / Agent folders apart from locked paths | ADDED | Pass | `agent-access.ts:75-84`, `environment.ts:5-13`, `confined-spawn.ts:27` |
| session-sandbox / Processes that outlive a session | ADDED | Pass | `profile.ts:56`, `existing-paths.ts:79-85`, `real-folders.ts:27-73` |
| session-sandbox / Sandbox program check | ADDED | Pass | `sandbox.ts:68-73,104-127`, `check.ts:37,69-115` |
| session-sandbox / Scratch removal | MODIFIED | Pass | `scratch/remove-tree.ts:9-11`, `lstat`, `chmod`, `removal.ts:17-24` |
| session-sandbox / Sandboxed read-only sessions | MODIFIED | Pass | `sandbox.ts:97`, `profile.ts:33,67-`, `host-paths.ts:155-172` |
| session-sandbox / Locked paths | MODIFIED | Pass | `scratch/area.ts:24-35`, `profile.ts:56,83` |
| session-sandbox / Scratch folder | MODIFIED | Pass | `session-scratch.ts:94-100,191-197` |
| skill-library / Project-dir never overwrites | MODIFIED | Pass | `packages/skills/src/adapters/skill-links.ts:30-54` |
| ui-settings-library / Writable folders section | ADDED | Pass | `WritableFoldersSection.svelte`, `folder-lines.ts`, `project-settings.remote.ts`, `setWritableFolders` |
| ui-settings-library / Settings areas | MODIFIED | Pass | `ProjectSettingsPage.svelte` |
| session-sandbox / Sandbox check | REMOVED | Pass | `bwrap`, `sandbox/command.ts`, `launch-decision.ts:159`, `recovery.ts:33-38`, `sandbox.ts:116-125`, `recovery.test.ts:76` |
| session-sandbox / Working copy | REMOVED | Pass | `RG/checkout-copy/*`, `session-scratch.ts:168`, `s.cwd` |
| session-sandbox / Working copy is separate from the clone | REMOVED | Pass | `RG/checkout-copy/*` is deleted; nothing clones or copies git objects for a session |
| session-sandbox / Failed working copy | REMOVED | Pass | `launch.ts:107-110` |
| session-sandbox / Working copy across a restart | REMOVED | Pass | `session-scratch.ts:191-197`, `scratch/own-copy.ts` |
| session-pool / Session assembly | REMOVED | Pass | `assemble.ts:61-116`, `assemble.test.ts:17-160` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 142 of 142; 6 of those tests assert less than the scenario (W2)
- [x] The project test command was run fresh in this step

**Test command**: `task check` on `120097f7`, `main` (`31b3a438`) merged
**Result**: exit 0; 10 605 unit tests pass, 4 skip, 0 fail; Rust, Go and web build ok

| Further fresh run | Result |
|---|---|
| `task test:os` on `120097f7` (macOS, nono 0.84.0) | exit 0; 35 pass, 2 skip (Linux only) |
| `task e2e` on `120097f7` | exit 0; 216 technical checks and 214 journeys pass |
| `task test:smoke` on `120097f7` with `pi`, `opencode` and `claude` | exit 0; the three agents pass, `pig` skipped |

The first full run on `120097f7` failed three tests while the machine was overloaded (load average 50 to 127): the two idle tests of `tests/web/live/idle-stream.test.ts` and "New forge chip is resolved once" in `tests/e2e/chat-live.check.ts`. The change does not touch these tests or the chat and live stream code. They passed alone (2 and 3 runs) and in the second full run. The cause is not known.

"OS" means that only the real-sandbox suite covers the scenario; CI runs it on macOS.

| Scenario | Status | Test |
|---|---|---|
| Workflow shape | Pass | `tests/repo/ci.test.ts:104`, `:415` |
| Unrelated change skips the macOS job | Pass | `ci.test.ts:142` |
| Sandbox change runs the macOS job | Pass | `ci.test.ts:212` |
| Session with stdio and HTTP MCP servers | Pass | `contracts/tests/ports/agent-session/fake.test.ts:64` |
| Excluded tools and preamble are recorded | Pass | `fake.test.ts:115` |
| Interrupt ends the turn | Pass | `contracts/tests/testing/agent-session.ts:140` |
| Resume keeps the agent session | Pass | `agent-session.ts:189` |
| Unknown session is not found | Pass | `agent-session.ts:239` |
| Close ends the session | Pass | `agent-session.ts:157` |
| Effort can be set on an open session | Pass | `agent-session.ts:180` |
| Close while the session is being created | Pass | `agent-session.ts:198` |
| Confinement is recorded | Pass | `fake.test.ts:86` |
| First review range | Pass | `FLt/dispatch-reviewer.test.ts:227` |
| Task names the shared worktree | Pass | `dispatch-reviewer.test.ts:137` |
| Re-review is scoped and fresh | Pass | `dispatch-reviewer.test.ts:253` |
| Cancelled round is not the base | Pass | `dispatch-reviewer.test.ts:283` |
| Review of an earlier phase is not the base | Pass | `dispatch-reviewer.test.ts:270` |
| Review completed | Pass | `FLt/review-steps.test.ts:67` |
| Reviewer dies | Pass | `review-steps.test.ts:78` |
| Verdicts given | Pass | `review-steps.test.ts:106` |
| Finding could not be checked | Pass | `review-steps.test.ts:152` |
| Change moved during the review | Pass | `review-steps.test.ts:341` |
| Change moved during a verification | Pass | `review-steps.test.ts:349` |
| Finding closed before its verdict | Pass | `review-steps.test.ts:121` |
| Reviewer goes silent | Pass | `review-steps.test.ts:164` |
| Folders are saved | Pass | `projects/tests/domain/project-settings.test.ts:45` |
| Unsafe folders are refused | Pass | `validate-settings.test.ts:85`, `packages/projects/tests/server/project-service.test.ts` (same name) |
| Settings from before the field | Pass | `projects/tests/store/repositories.test.ts:63` |
| The package cannot reach sessions | Pass | `tests/repo/projects-guard.test.ts:57` |
| Only the event leaves the change | Pass | `projects/tests/server/project-service.test.ts:206` |
| Defaults match the workflow settings table | Partly: most defaults are compared with the constant itself, not with the values of the scenario | `project.test.ts:18`, `DEFAULT_PROJECT_SETTINGS`, `project-settings.test.ts:42`, `project-service.test.ts:35`, `writableFolders`, `mode` |
| Tier down can be turned on | Pass | `project-settings.test.ts:52` |
| Non-boolean tier down is refused | Pass | `validate-settings.test.ts` ("the replaced allowTierDown is refused by name") |
| Unknown direction is refused | Pass | `validate-settings.test.ts`; from `main` (#402) |
| Refuted finding stays open | Pass | `reviews/tests/server/findings.test.ts:229`, `reads.test.ts:88`, `disputed` |
| Finding that could not be checked | Pass | `findings.test.ts:250`, `reads.test.ts:97` |
| Verdicts in one batch | Pass | `findings.test.ts:262` |
| Later verdict replaces the earlier one | Partly: the test does not assert that the finding is no longer `disputed` | `findings.test.ts:305`, `disputed`, `refuted`, `confirmed` |
| Rebuttal is evidence only | Pass | `findings.test.ts:344` |
| Verifier skill does not refute what it could not check | Pass | `PRt/core-skills/core-skills.test.ts:126` |
| Core skills pass the skill format | Pass | `core-skills.test.ts:13` |
| Every role has a core skill | Pass | `core-skills.test.ts:24` |
| Working and routing skills cover the phase moves and decisions | Pass | `core-skills.test.ts:44,70,84` |
| Routing skill routes issues by content | Pass | `core-skills.test.ts:98` |
| Working skill treats issue text as unverified | Pass | `core-skills.test.ts:145` |
| Rendered texts carry the version | Pass | `role/render-role-prompt.test.ts:57`, `phase/render-phase-entry.test.ts:45`, `task/render-task-packet.test.ts:43` |
| A text change without a version bump fails | Pass | `fingerprint.test.ts:123` |
| Every role renders | Pass | `render-role-prompt.test.ts:40` |
| Prompt names no session detail | Partly: the test does not assert that no phase id appears | `render-role-prompt.test.ts:163` |
| Read-only roles know what is locked | Pass | `render-role-prompt.test.ts:61` |
| Livespec server is added with a token | Pass | `As:17` |
| Launch waits for the origin | Pass | `La:303` |
| Skipped server is a warning | Pass | `As:29` |
| Runtime tools are reported before planning | Pass | `As:45` |
| Flag and inline skills | Pass | `As:84` |
| Profile delivery wins over the agent row | Pass | `As:115` |
| Reviewer cannot write | Pass | `As:124` |
| Reviewer works in the worktree | Pass | `As:143`, `tests/web/composition/sessions.test.ts:141` |
| Decider picks the model | Pass | `La:37` |
| Decision is linked to the session | Pass | `La:101`, `recovery.test.ts:342` |
| Every decider fails | Pass | `La:121` |
| No candidate keeps the session pending | Pass | `La:129` |
| Effort is clamped | Pass | `La:243`, `max`, `xhigh`, `La:860` |
| Unknown agent is not offered for a reviewer | Pass | `La:323` |
| Only unknown agents keep a reviewer pending | Pass | `La:349` |
| Unknown agent still serves writing roles | Pass | `La:360` |
| Next decision uses the changed independence setting | Pass | `La:671` |
| Failed setting read counts as off | Pass | `La:690` |
| Rules fallback honours the setting | Pass | `La:707` |
| Launch request carries the brief and facts | Pass | `La:51` |
| Each candidate carries its own efforts | Pass | `La:256` |
| Launch without a brief | Pass | `La:94` |
| Launch sends the derived signal | Pass | `La:580`, `riskFiles` |
| Rules fallback sees the risk | Pass | `La:632` |
| Host without a sandbox keeps a reviewer pending | Pass | `La:387` |
| Host without a sandbox still runs writing roles | Pass | `La:424` |
| Attempt history is sent | Pass | `La:76` |
| Missing tier does not stop a launch | Pass | `La:996`; from `main` (#402) |
| Busy tier holds the launch | Pass | `La:1037`; from `main` (#402) |
| pi reviewer excludes write tools | Pass | `SPt/acp/adapter.test.ts:575` |
| pig reviewer excludes write tools | Pass | `adapter.test.ts:583` |
| Reviewer writes through the shell | Pass, OS | `OS:271` |
| Smoke test without the agent | Pass | `SPt/acp/smoke/support.test.ts:10` |
| PiG smoke test without PiG | Pass | `support.test.ts:22` |
| Smoke reviewer cannot write through the shell | Pass for `pi`, `opencode`, `claude`; not verified for `pig` | `SPt/acp/smoke/agents.smoke.test.ts`, `<agent> smoke` |
| Reviewer builds in the worktree | Pass, OS | `OS:790` |
| Scout cannot write to build folders | Pass | `SPt/scratch/session-scratch.test.ts:119` |
| Installed programs stay locked | Pass, OS | `OS:888` |
| Build folder cannot be replaced by a link | Pass, OS | `OS:801` |
| Writable file that became a link | Pass | `OS:740`, `SPt/sandbox/sandbox.test.ts:179` |
| Keychain only where it is needed | Pass | `SPt/domain/sandbox-access.test.ts:10-60`, `sandbox/profile.test.ts:87-100` |
| Ignored folders are opened | Pass | `BFt:78` |
| Missing folder is created | Pass | `BFt:97` |
| Names that may be files are not created | Pass | `BFt:107` |
| Folder that would stay locked is not created | Pass | `BFt:116` |
| Folder with ignored files only | Pass | `BFt:125` |
| Git cannot list the folders | Pass | `BFt:132`, `La` |
| Folder inside a refused one | Pass | `BFt:289` |
| Setting cannot open the hooks folder | Pass | `BFt:153` |
| Folder with a tracked file stays locked | Pass | `BFt:177` |
| Linked build folder stays locked | Pass | `BFt:186,198` |
| Setting opens a folder the rule leaves out | Pass | `BFt:232` |
| Projects root below the temporary folder | Pass | `La:402`, `recovery.test.ts:94`, `sandbox.test.ts:373` |
| Data directory below the temporary folder | Pass | `SPt/sandbox/check.test.ts:99` |
| State folder linked into a project | Pass | `sandbox.test.ts:279`, `La:414`, `OS:440` |
| Inherited sandbox variable | Pass | `OS:917`, `adapter.test.ts` |
| Folder that became a link before the start | Pass, OS | `OS:852` |
| Outliving process swaps folders during a resume | Pass, OS | `OS:988` |
| Host without nono | Pass | `check.test.ts:33` |
| Untested version | Pass | `check.test.ts:58` |
| Sandbox that does not lock | Pass | `check.test.ts:137` |
| Fixed host is noticed | Pass | `check.test.ts:174` |
| Resume without a working sandbox | Pass | `SPt/server/recovery.test.ts:76` |
| Unsupported platform | Pass | `check.test.ts:73` |
| Removed at the end | Pass | `lifecycle.test.ts:32`, `updates.test.ts:109`, `La` |
| Read-only files are removed | Pass | `SPt/scratch/remove-tree.test.ts:45` |
| Links are not followed | Pass | `remove-tree.test.ts:60` |
| Shell write is refused | Pass, OS | `OS:243` |
| Child processes are covered | Pass, OS | `OS:277` |
| Reading and other writes work | Pass, OS | `OS:288` |
| Home folder is not writable | Pass, OS | `OS:673` |
| Unlisted home folder is not readable | Pass, OS | `OS:680` |
| File modes on macOS | Pass, OS | `OS:701` |
| Resumed session is sandboxed | Pass | `adapter.test.ts:643` |
| Writing roles are not sandboxed | Partly: the test does not assert the command and arguments of the agent row | `adapter.test.ts:725` |
| Every checkout is locked | Pass, OS | `OS:297` |
| Data directory is locked | Pass, OS | `OS:303` |
| Renaming a parent does not open the lock | Pass, OS | `OS:311` |
| Root given through a symbolic link | Pass | `SPt/scratch/paths.test.ts:26`, `OS:323` |
| Project under an earlier root | Pass | `tests/web/composition/sessions.test.ts:188`, `paths.test.ts:21` |
| Checkout outside the roots | Pass | `session-scratch.test.ts:155` |
| Temporary files go to the scratch folder | Pass | `adapter.test.ts:740`, `OS:331` |
| Session from before the upgrade | Pass | `session-scratch.test.ts:206` |
| Another session's scratch is locked | Pass, OS | `OS:307` |
| User files are not touched | Pass | `packages/skills/tests/server/deliver.test.ts:119` |
| Link from an earlier version is replaced | Partly: only one link at adapter level; `delivered` is not asserted | `skills/tests/adapters/skill-links.test.ts:55`, `delivered` |
| Link outside the data dir is kept | Partly: the unchanged link and the warning's path are not asserted | `skill-links.test.ts:49`, `path-exists` |
| Save a writable folder | Pass | `tests/journeys/settings-writable-folders.journey.ts:14` |
| Refused writable folder | Pass | `:28` |
| Open the app settings | Pass | `tests/journeys/settings-areas.journey.ts:14` |
| Open the project settings | Pass | `settings-areas.journey.ts:24` |
| Unknown project settings | Pass | `tests/e2e/settings.check.ts:21` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D13 in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code; every `public` row matches exactly

| Contract | public | Result |
|---|---|---|
| `SessionConfinement` | yes | Match |
| `ProjectSettings.writableFolders` | yes | Match |
| `Verdict`, `LoopFinding.verdicts`, `FindingVerdict`, `ReviewEnd` | yes | Match |
| `SandboxAccess` | no | Match |
| `AgentProfile.sandboxAccess` | no | Match |
| `HostPaths` / `hostPaths` | no | Match |
| `TOOLCHAIN_CACHES`, `TOOLCHAIN_READS`, `toolchainCaches` | no | Match |
| `nonoProfile` | no | Match |
| `isLockingConfinement` | no | Match |
| `existingPaths`, `existingOwnFiles` | no | Recorded deviation: `openableCaches` is exported instead |
| `noAgentSandbox` | no | Match |
| `spawnConfined` | no | Recorded deviation: extra `spawned(proc)` |
| `temporaryFolderObjection` | no | Match |
| `AgentSandbox` | no | Match |
| `createAgentSandbox` | no | Match |
| `SandboxRunner` | no | Match |
| `openableCaches` | no | Match |
| `SandboxRefusal`, `details.sandboxRefusal` | no | Match |
| `HostPaths` readable access (deviation) | no | Match |
| Profile file | no | Match |
| `BuildFolders`, `RefusedFolder` | no | Match |
| `createBuildFolders` | no | Match |
| `plainFolders`, `isLeftClosed` | no | Match |
| `ProjectSettingsView.project` | no | Match |
| `setWritableFolders` | no | Match |
| `LoopGit.head` | no | Match |
| `ReviewDispatch` verifier `headSha?` | no | Match |
| `ReviewEnd.outdated?` | no | Match |
| `ScratchPlace.warnings` | no | Match |
| `SessionScratchDeps.openFolders` | no | Match |
| `ScratchOwner` | no | Match |
| `CheckoutCopier` removed | — | Match |
| `PROMPT_SET_VERSION` = 4 | no | Match |
| `.github/actions/setup-nono` | no | Match |
| apply.md: `endCompleted` takes `outdated` | no | Match |
| apply.md: `BuildFolders.open().refused` names found `git-data`/`failed` | no | Match |

**Drift warnings** (non-blocking):

- The Contracts table does not list these internal changes: `objection` in `SessionPoolDeps.sandbox`, the exports `isWithin`, `overlapsLockedPath` and `OpenedFolders`, and `sandboxOf` (S2).

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `0d56eda2..120097f7`; this report follows as one more commit. The evidence tables were made on `f1eb2bc6`; after it came only the spec wording and test of `48e6364d`, this report and the merges of `main`

---

## Issues

### CRITICAL

None.

### WARNING

- **W1. Resolved in `48e6364d`.** The requirement "Agent folders apart from locked paths" now says that a state file or keychain folder that is itself a link is not opened and the session starts without it. That is what the code does (probe with the real nono).
- **W2. Six tests from before this change assert less than their scenario** (section 4, "Partly"). The seventh, "Unsafe folders are refused", was completed in `48e6364d`. Recommendation: complete the six in a change of their own.
- **W3. Not verified in this step:** the Linux container run; `pig` and `ocd`; real agents on Linux; x86_64 Linux; `setup-nono` on a GitHub runner, which the first pull request run will show.

### SUGGESTION

- **S1.** Four requirements are longer than 500 characters, so `--strict` fails. Split them when they are next changed.
- **S2.** Add the internal changes named in section 5 to the Contracts table.
- **S3. Done:** issue #40 now names `unclear` for `submit_verdicts`. The draft specs of `mcp-tools-change` in its own worktree still name two verdicts.
- **S4.** `main` is merged up to `31b3a438` (#400, #402, #403). #402 changed two requirements this change modifies, "Project settings defaults" and "Session decision"; both deltas were rebased on the new text. Three files in `packages/projects` conflicted and were resolved by keeping `writableFolders` beside `emptyTier`. The Purpose of `session-sandbox` still names the working copy and is edited at archive.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W2 and W3
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

The owner allowed publishing on 2026-12-25. Run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`. Finalize pushes the branch, which makes the description of the accepted Linux limit public.
