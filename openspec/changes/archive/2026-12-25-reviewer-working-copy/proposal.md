## Why

Reviewers and verifiers work in a copy of the checkout. With build folders of up to 50 GB and many changes open at once, a copy per session does not fit on the disk where files are rebuilt or blocks cannot be shared. The copy also blocks the scheduler, cannot be cancelled, and gives a process that outlived a crash a way to lead the daemon outside it (#310, #311). Both have to be solved before the app opens these sessions (#40). Working in the change's worktree, with the source locked and only build folders writable, removes the copy and these problems with it.

## What Changes

**Working directory of reviewers and verifiers**
- From: a disposable copy of the checkout, made at launch.
- To: the change's worktree itself. The copy and its code are removed.
- Reason: no disk space or launch time per session.
- Impact: breaking for the roles: they can no longer edit source files to try something. The app does not open these roles yet.

**Sandbox program**
- From: `sandbox-exec` on macOS and `bwrap` on Linux; only the projects roots and the data directory are locked.
- To: `nono` on both. Writing is refused everywhere except in listed folders, and reading the home folder is limited.
- Reason: one mechanism that refuses by default.
- Impact: **breaking**: every host needs a supported `nono` version, macOS included. Without it read-only roles do not start and the session says why.

**Writable folders**
- New: temporary folders and the agent's state folders for all four roles; build folders that git ignores and the download caches of common toolchains for reviewers and verifiers.
- New: the project setting `writableFolders`, with a section on the project settings page.

**Review results**
- New verdict `unclear`: a verifier that could not check a finding says so instead of refuting it.
- A review or verification during which the change moved on is reported as outdated.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `session-sandbox`: `nono`, the writable folders, build folder search, projects in temporary folders; the four working copy requirements are removed.
- `session-pool`: *Session decision* (reason text only), *Session request assembly* (working directory; replaces *Session assembly*), *Read-only enforcement per agent* and *Agent smoke tests* (opened folders).
- `domain-contracts`: *Agent session lifecycle* (the confinement names writable folders).
- `project-settings`: *Project settings defaults* (new setting `writableFolders`), *Mode change does not touch running sessions* (when it is read); new: *Writable folders setting*.
- `ui-settings-library`: *Settings areas* (new section); new: *Writable folders section*.
- `review-findings`: *Verifier verdicts and rebuttals* (verdict `unclear`).
- `fix-loop`: *Reviewer task* (where the reviewer works), *End of a review dispatch* (outdated results).
- `role-prompts`: *Prompt set version* (version 4), *Role prompt* and *Core livespec skills* (what reviewers and verifiers are told).
- `skill-library`: the reason why links are shared per worktree, now that several sessions use one.
- `ci-pipeline`: *Pull request OS tests* (the macOS job installs `nono`; no checkout copy any more).

Two requirements get a new name because one of their scenarios no longer applies: `session-sandbox` *Sandbox check* becomes *Sandbox program check*, and `session-pool` *Session assembly* becomes *Session request assembly*.

## Impact

- `packages/session-pool`: sandbox, scratch folders, adapter, launch and resume, agent profiles; README.
- `packages/repo-git`: the checkout copy is removed; the build folder search is added.
- `packages/contracts`: `SessionConfinement` gets `writablePaths`.
- `packages/projects`, `packages/reviews`, `packages/fix-loop`, `packages/prompts`: new setting, verdict, messages and texts.
- `apps/web`: composition root and project settings page, with one journey per new user scenario.
- `.github/`, `tests/os/`, `README.md`: a pinned `nono` for the macOS tests.
- New system requirement on macOS and Linux: `nono` 0.84. No new package dependency and no database migration.
- Accepted limits on Linux: file modes, owners and times can still be changed (nono #914), and a process that outlives its session can weaken the lock of a later one.
- Not included: the build folders of the change and unit worktrees themselves, which need an issue of their own; the scheduler still waits for an agent that is slow to start.
- #310 and #311 on GitHub describe the earlier direction; #310 is updated when the owner approves this change.
