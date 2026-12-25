## Design Summary

**Intent.** Reviewers and verifiers must be able to build and test without changing the code of the change, and without a copy of the checkout. The owner runs many changes at once and has projects whose build folder reaches 50 GB, so a copy per session is refused. This replaces the direction of #310 and #311: there is no copy left to cancel, to block the scheduler, or to protect across a resume.

**Design.**

1. **No working copy.** `reviewer` and `verifier` sessions work in the change's worktree, as `scout` and `shaping` already work in the real checkout.
2. **`nono` is the sandbox** of all four read-only roles, on macOS and Linux. It replaces `sandbox-exec` and `bwrap`. Writing is refused everywhere except in the folders listed below. Its snapshot and rollback feature is not used.
3. **Writable folders.**

| Folder | `scout`, `shaping` | `reviewer`, `verifier` |
|---|---|---|
| `/tmp`, and on macOS the system's temporary folders (`/var/folders`) | yes | yes |
| The session's own temporary folder (`TMPDIR`) | yes | yes |
| State folders the agent needs | yes | yes |
| Build folders of the worktree | no | yes |
| Download caches of the toolchains | no | yes |
| Folders added in the project settings | no | yes |

4. **Build folders** are found, not listed by language: a folder of the worktree that git ignores and that holds no tracked file. livespec creates the folders that `.gitignore` names plainly (such as `target/`) before the session starts, because `nono` fixes its permissions at the start.
5. **Never opened by the automatic rule:** tracked files, `.git`, git hook folders, single ignored files (`.env`, cookies, generated sources), `node_modules`, `.venv`, `vendor`, and the folders that hold agent settings or skill links.
6. **Project setting.** Each project can add folders of its worktree to open, for what the rule does not find. A path outside the worktree, `.git`, or a folder with tracked files is refused.
7. **Honest results.** A verifier whose build or test was stopped by the lock reports that it could not check the finding. It does not refute it.
8. **Moving code.** A review result whose commit is no longer the head of the change is marked as outdated and has to be repeated.
9. **No silent downgrade.** Without a working `nono`, read-only roles do not start and the session shows the reason, as today.

**Spike results (2026-12-24 and 25, `nono` 0.84.0, macOS 15.7.3 unless noted).**

| Finding | Consequence |
|---|---|
| Real `opencode`, `claude` and `pi` sessions through the livespec ACP adapter: the source write was refused, the write to `target/` succeeded, the turn completed | All three can run under `nono` |
| Warm Rust build with the source locked: 1 s, nothing recompiled | The build folder of the change is reused |
| All 268 Rust tests of this repository passed with the source locked and `target/` open, under a hand-written `sandbox-exec` profile with the `ps` rule | Locking the source does not stop a normal test run |
| Under `nono`, 260 passed and 8 failed, all because `ps` was refused. With an extra rule for `ps`, all 268 passed | The `ps` exception is needed on macOS |
| Opening only the download part of the cargo folder was enough for a warm build and the tests; `~/.cargo/bin` stayed locked | Caches are opened without the programs beside them |
| macOS: the agent could replace an opened folder with a link to another place; an extra rule refused it. Linux refused it without one | The rule is part of the design |
| Linux: file content was safe, but `chmod` and `touch` on a source file succeeded. Landlock does not cover them (nono #914, open). macOS refuses both | Accepted limit, see below |
| macOS: `mktemp` without a template writes to `/var/folders` and ignores `TMPDIR` | These folders are opened too |
| Editing a tracked file, adding a source file, committing, writing through a link and renaming the parent folder were refused | The lock holds against the known ways around it |
| An ignored folder that did not exist could not be created, even when it was listed as writable | Build folders must exist before the start |
| Linux container (kernel 6.18, ordinary user, default Docker protections): writes to source and home refused, writes to `target/` and `/tmp` allowed | Works where `bwrap` does not start; no agent or build was tested on Linux |
| `claude`, and `pi` with a `claude-code` model, needed the macOS keychain folder; without it `pi` did not offer the model | Agent permissions include credentials |
| `opencode run` wrote to the source, because a background `opencode` service outside the sandbox did the work. `opencode acp`, which livespec uses, was refused | Known limit, also with today's sandbox |
| A process survived the forced end of its agent | It still can write only to the opened folders |
| `.dockerignore` of a real project lists 29 tracked test files | `.dockerignore` is not used to find writable folders |

**Goals.**
- No session of a read-only role adds a copy of the checkout or of its build folder.
- A read-only session cannot create, change the content of, delete or move a tracked file, a new source file or git data in any project.
- A reviewer or verifier can run a build or test that writes to the build folders of the worktree.
- A process that outlives a daemon crash cannot lead the daemon to a file outside the opened folders when the session is resumed.

**Non-goals.**
- The build folders of change and unit worktrees themselves. Every worktree still has its own; limiting them is a separate issue.
- Network filtering, hiding credentials from agents and other `nono` features.
- Limiting writing roles (`main`, `implementer`).
- Starting other sessions while an agent is slow to start. The scheduler still waits for it, as today.
- Windows.

**Anti-goals.** A lock that quietly turns off. A real defect refuted because a build could not write.

**Known limits.**
- Sessions share the build folder and caches of the worktree. One can wait for another's build lock, and one can leave a wrong build result for a later run, including `Verify`.
- On Linux a read-only session can change the mode, owner and times of files its user owns. A changed mode can make the worktree dirty, which halts a build until it is reset. The owner accepts this until nono #914 is solved; running `nono` inside `bwrap` closed it in a test, but needs a second program and does not start in a default container.
- On Linux the guarantee does not cover a build folder that such a process replaces before the sandbox of a later session starts. The owner accepts this (2026-12-25).
- The temporary folders are shared and livespec does not clean them. A project below one of them cannot use these roles, because its source would be writable.
- Tools that write beside the source or into `node_modules` fail, unless the project setting opens the folder.
- A verifier cannot add a test inside the source tree. It uses its temporary folder, which does not reach private functions.
- Work done by a process outside the sandbox is not covered.

**Existing requirements altered.**
- `session-sandbox` › Working copy, Working copy is separate from the clone, Failed working copy, Working copy across a restart: **removed**.
- `session-sandbox` › locked paths, Sandbox check, Scratch folder: **altered** for `nono`, the writable folders and `/tmp`.
- `session-pool` › requirements that give reviewers and verifiers the copy as working directory: **altered**.
- `project-settings` › Project settings defaults and validation: **altered** by the new setting.
- `role-prompts`: reviewers and verifiers are no longer told that they work in a disposable copy.
- `review-findings` › verdicts: **altered**. A verdict is `confirmed` or `refuted` today; "could not check" is a third one and leaves the finding open.
- `fix-loop`: **altered**. A verifier dispatch also ends on that verdict, and outdated review results have to be repeated.

## Alternatives Considered

### Alternative A: Keep the working copy and make it cancellable
- **Approach**: the original #310 and #311: cancel a running copy, copy outside the scheduler's pass, and write nothing into a resumed copy.
- **Pros**: agents may change anything in their copy; each review has a fixed state. A 14.9 GB build folder took 17 s and about 0.9 GB to clone on APFS.
- **Cons**: rebuilds in a copy take real space, and a file system without block sharing pays the full size for every session.
- **Why not chosen**: refused by the owner; disk use grows with the number of sessions.

### Alternative B: Snapshot and restore the worktree
- **Approach**: let the agent write to the worktree and restore it afterwards (`nono` rollback).
- **Pros**: no copy; a verifier can add a test to the source.
- **Cons**: others see the changed code meanwhile, a restore can overwrite a unit merged during the review, uncommitted files halt the build, and a crash leaves the changes.
- **Why not chosen**: the worktree has several users at once; the requirement says unable, not repaired.

### Alternative C: Keep `sandbox-exec` and `bwrap`, and open the build folders
- **Approach**: same folders, today's sandbox.
- **Pros**: no new dependency; agent state and caches need no list, because everything outside the locked paths stays writable.
- **Cons**: the home folder stays writable; `bwrap` does not start in a default container; two mechanisms to maintain.
- **Why not chosen**: the owner prefers `nono`, which refuses by default.

## Agreed Approach

Reviewers and verifiers work in the change's worktree under `nono`, with the source locked and only build, cache, state and temporary folders writable (agreed 2026-12-25). It wins over A because it adds no copy, over B because the code never changes, and over C because writing is refused by default on both systems.

## Key Decisions

Agreed with the owner:
- No working copy and no snapshot.
- `nono` as a new dependency, for all four read-only roles.
- `/tmp` is writable, and on macOS `/var/folders`.
- Linux uses `nono` alone. The gap for file modes and times is accepted (2026-12-25).
- Build folders come from `.gitignore`, not from `.dockerignore`, with the exceptions above.
- A project setting adds writable folders.
- The build folders of worktrees are handled in a separate issue.

Proposed here, for the owner to confirm at this gate:
- The user installs `nono`, as `bwrap` today; livespec does not ship it. livespec accepts only versions it was tested with.
- Reading stays allowed for the projects root, so that git data, sibling worktrees and references work. Otherwise only what the agent and the toolchains need is readable.
- `claude`, and `pi` when it uses a `claude-code` model, may use the macOS keychain. Today's sandbox allows this already; without it they cannot log in.
- The project setting only adds folders. It cannot remove one the rule opened.
- "Could not check" is a verdict of its own, so that the main agent sees the finding is still undecided.

## Open Questions

To settle in design or by a test during apply; none changes the behaviour above:
- The exact state and cache folders of each agent and toolchain. Programs on `PATH`, such as `~/.cargo/bin`, stay locked.
- `pig` under `nono`, and real agents and builds on Linux.

Settled since: the new setting and the new verdict are stored in existing JSON columns, so no database migration is needed.
